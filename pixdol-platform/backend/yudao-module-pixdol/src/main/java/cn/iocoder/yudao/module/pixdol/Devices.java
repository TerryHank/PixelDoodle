package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;

import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/device-api/pixdol")
class Devices {
  final Db db;

  Devices(Db db) {
    this.db = db;
  }

  Map<String, Object> lock(String serial) {
    return db.one("select * from pd_device where id=? for update", serial);
  }

  void command(String serial, String order, String action, Long expiry) {
    db.run("update pd_device set revision=revision+1 where id=?", serial);
    var d = lock(serial);
    String c = id();
    db.run(
        "insert into"
            + " pd_command(id,store_id,device_id,order_id,action_name,expires,revision,created)"
            + " values(?,?,?,?,?,?,?,?)",
        c,
        d.get("store_id"),
        serial,
        order,
        action,
        expiry,
        d.get("revision"),
        db.now());
    db.audit(
        str(d, "store_id"),
        order == null ? serial : order,
        "COMMAND",
        serial + " " + action + " " + c,
        "system");
  }

  void release(Map<String, Object> o) {
    String serial = str(o, "device_id"), order = str(o, "id");
    if (db.run(
            "update pd_device set active_order=null where id=? and active_order=?", serial, order)
        == 1) command(serial, order, "LOCK", null);
  }

  void job(String order, String kind) {
    String key = kind + order;
    if (db.maybe("select id from pd_job where id=?", key) == null)
      db.run(
          "insert into pd_job(id,order_id,kind,due,attempts) values(?,?,?,?,0)",
          key,
          order,
          kind,
          db.now());
  }

  void refund(Map<String, Object> o, String why) {
    String order = str(o, "id");
    if (Set.of("REFUNDING", "REFUNDED").contains(o.get("stage"))) return;
    check(Set.of("READY", "FINISHED", "PAID").contains(o.get("stage")), "当前状态不能退款");
    check(!"PROCESSING".equals(o.get("settlement")), "正在确认渠道分账结果");
    db.run("update pd_order set stage='REFUNDING',reason=? where id=?", why, order);
    release(o);
    job(order, "REFUND");
    db.audit(str(o, "store_id"), order, "REFUNDING", why, "system");
  }

  void authority(Map<String, Object> d, String auth, String actor) {
    String serial = str(d, "id");
    db.run("update pd_device set authority=? where id=?", auth, serial);
    db.audit(str(d, "store_id"), serial, "AUTHORITY", auth, actor);
    if ("ENABLED".equals(auth)) return;
    if (d.get("active_order") != null) {
      var o = db.one("select * from pd_order where id=? for update", d.get("active_order"));
      if ("RUNNING".equals(o.get("stage"))) return;
      if ("READY".equals(o.get("stage"))) {
        refund(o, "设备权限已收回");
        return;
      }
      if ("PENDING".equals(o.get("stage"))) {
        db.run("update pd_order set stage='CLOSED' where id=?", o.get("id"));
        release(o);
        return;
      }
    }
    command(serial, null, "LOCK", null);
  }

  @PostMapping("/{serial}/events")
  @Transactional
  public Map<String, Object> event(
      @PathVariable String serial,
      @RequestHeader("X-Device-Key") String secret,
      @RequestBody Map<String, Object> b) {
    var d = lock(serial);
    allow(hash(secret).equals(d.get("secret_hash")));
    String s = str(d, "store_id"),
        kind = choice(b, "event", "HEARTBEAT", "ACK", "START", "END", "FAULT", "RECOVER"),
        order = str(b, "order");
    db.run("update pd_device set last_seen=? where id=?", db.now(), serial);
    db.devicesChanged();
    db.clear(s, serial, "OFFLINE");
    switch (kind) {
      case "HEARTBEAT" -> {
        db.run("update pd_device set reported=? where id=?", str(b, "state"), serial);
        db.run(
            "insert into pd_telemetry(device_id,store_id,at_ms,payload) values(?,?,?,?)",
            serial,
            s,
            db.now(),
            db.write(b));
      }
      case "FAULT" -> {
        String fault = req(b, "fault");
        db.run("update pd_device set fault=? where id=?", fault, serial);
        db.alert(s, serial, "FAULT", fault);
      }
      case "RECOVER" -> {
        db.run("update pd_device set fault=null where id=?", serial);
        db.clear(s, serial, "FAULT");
      }
      case "ACK" -> {
        var c =
            db.one(
                "select * from pd_command where id=? and device_id=?", req(b, "command"), serial);
        if (c.get("ack_at") == null) {
          db.run("update pd_command set ack_at=? where id=?", db.now(), c.get("id"));
          db.audit(
              s,
              c.get("order_id") == null ? serial : str(c, "order_id"),
              "ACK",
              str(c, "id"),
              serial);
          if (num(c, "revision") == num(d, "revision")) db.clear(s, serial, "NO_ACK");
        }
      }
      case "START", "END" -> {
        var o =
            db.one("select * from pd_order where device_id=? and id=? for update", serial, order);
        String stage = str(o, "stage");
        if (kind.equals("START") && !stage.equals("RUNNING")) {
          check(
              order.equals(d.get("active_order"))
                  && "ENABLED".equals(d.get("authority"))
                  && stage.equals("READY")
                  && num(o, "deadline") > db.now(),
              "授权无效或已过期");
          db.run("update pd_order set stage='RUNNING',started=? where id=?", db.now(), order);
          db.run(
              "update pd_command set ack_at=coalesce(ack_at,?) where device_id=? and revision=?",
              db.now(),
              serial,
              d.get("revision"));
          db.clear(s, serial, "NO_ACK");
          db.audit(s, order, "START", "开始使用", serial);
        } else if (kind.equals("END") && o.get("ended") == null) {
          check(order.equals(d.get("active_order")) && stage.equals("RUNNING"), "没有进行中的使用记录");
          db.run("update pd_order set stage='FINISHED',ended=? where id=?", db.now(), order);
          release(o);
          job(order, "SPLIT");
          db.audit(s, order, "END", "使用完成", serial);
        }
      }
    }
    var current = lock(serial);
    var cmd =
        db.maybe(
            "select id,order_id,action_name,expires,revision from pd_command where device_id=? and"
                + " revision=? and ack_at is null and (expires is null or expires>?)",
            serial,
            current.get("revision"),
            db.now());
    var active =
        db.maybe("select id,stage,deadline from pd_order where id=?", current.get("active_order"));
    String desired = "LOCK";
    if (active != null) {
      if ("RUNNING".equals(active.get("stage"))) desired = "RUNNING";
      if ("READY".equals(active.get("stage")) && num(active, "deadline") > db.now())
        desired = "UNLOCK";
    }
    return Map.of(
        "desired",
        desired,
        "active",
        active == null ? Map.of() : active,
        "revision",
        current.get("revision"),
        "command",
        cmd == null ? Map.of() : cmd,
        "serverTime",
        db.now());
  }

  @Scheduled(fixedDelay = 1000)
  void expire() {
    for (var row :
        db.list(
            "select id,device_id from pd_order where stage='READY' and deadline<=?", db.now())) {
      db.atomic(
          () -> {
            lock(str(row, "device_id"));
            var o = db.one("select * from pd_order where id=? for update", row.get("id"));
            if ("READY".equals(o.get("stage")) && num(o, "deadline") <= db.now())
              refund(o, "支付后超时未使用");
            return true;
          });
    }
  }

  @Scheduled(fixedDelay = 15000)
  void alarms() {
    for (var d :
        db.list(
            "select id,store_id from pd_device where authority='ENABLED' and"
                + " coalesce(last_seen,bound_at)<?",
            db.now() - db.heartbeat * 1000L))
      db.alert(str(d, "store_id"), str(d, "id"), "OFFLINE", "设备心跳超时");
    for (var d :
        db.list(
            "select c.* from pd_command c join pd_device d on d.id=c.device_id and"
                + " d.revision=c.revision where ack_at is null and created<?",
            db.now() - 30000))
      db.alert(str(d, "store_id"), str(d, "device_id"), "NO_ACK", "指令未确认 " + d.get("action_name"));
  }
}
