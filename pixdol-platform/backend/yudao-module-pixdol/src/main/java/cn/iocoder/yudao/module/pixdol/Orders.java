package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;

import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
class Orders {
  final Db db;
  final Devices devices;
  final Access access;
  final Channels channels;

  @Value("${CONSUMER_URL:}")
  String consumer;

  Orders(Db db, Devices devices, Access access, Channels channels) {
    this.db = db;
    this.devices = devices;
    this.access = access;
    this.channels = channels;
  }

  @GetMapping("/app-api/pixdol/stations/{code}")
  Map<String, Object> station(@PathVariable String code) {
    return db.one(
            "select d.id,d.authority,s.name,s.price,s.state from pd_device d join pd_store s on"
                + " s.id=d.store_id where d.code=?",
            code);
  }

  @GetMapping("/scan/{code}")
  Object scan(
      @PathVariable String code,
      @RequestHeader(value = "User-Agent", defaultValue = "") String ua) {
    var row = station(code);
    String channel =
        ua.contains("MicroMessenger") ? "WX" : ua.contains("AlipayClient") ? "ALI" : "";
    if (!consumer.isBlank())
      return ResponseEntity.status(302)
          .location(URI.create(consumer + "?code=" + code + "&channel=" + channel))
          .build();
    row.put("channel", channel);
    row.put("code", code);
    return row;
  }

  static long[] amounts(long price, long h, long s, long a, String collector) {
    long hq = price * h / 10000, shop = price * s / 10000, agent = price * a / 10000;
    if (collector.equals("HQ")) hq = price - shop - agent;
    else shop = price - hq - agent;
    return new long[] {hq, shop, agent};
  }

  @PostMapping("/app-api/pixdol/orders")
  Object create(@RequestBody Map<String, Object> b) {
    String channel = choice(b, "channel", "WX", "ALI"),
        scene = choice(b, "scene", "FIXED", "DYNAMIC"),
        key = req(b, "key");
    String code = req(b, "code"),
        serial = str(db.one("select id from pd_device where code=?", code), "id");
    String oid =
        db.atomic(
            () -> {
              var d = devices.lock(serial);
              var store = str(d, "store_id");
              var existing =
                  db.maybe(
                      "select id from pd_order where device_id=? and request_key=?",
                      serial,
                      hash(key));
              if (existing != null) return str(existing, "id");
              var merchant = db.one("select * from pd_store where id=?", store);
              check(
                  "ENABLED".equals(d.get("authority"))
                      && d.get("active_order") == null
                      && "ACTIVE".equals(merchant.get("state")),
                  "设备暂不可用");
              var rule = db.rule(store);
              String collector = str(rule, "collector"), acc = channel.equals("WX") ? "wx" : "ali";
              var agent = db.maybe("select * from pd_agent where id=?", rule.get("agent_id"));
              String hq = channels.account(channel),
                  shop = str(merchant, acc),
                  a = agent == null ? "" : str(agent, acc);
              long price = num(merchant, "price"),
                  h = num(rule, "hq_bp"),
                  t = num(rule, "shop_bp"),
                  g = num(rule, "agent_bp");
              var split = amounts(price, h, t, g, collector);
              String order = id(), mch = collector.equals("HQ") ? hq : shop;
              db.run(
                  """
insert into pd_order(id,store_id,device_id,request_key,access_hash,channel,scene,amount,rule_id,collector,merchant,
 hq_bp,shop_bp,agent_bp,agent_id,hq_acc,shop_acc,agent_acc,hq_amt,shop_amt,agent_amt,stage,settlement,created)
 values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'PENDING','NONE',?)
""",
                  order,
                  store,
                  serial,
                  hash(key),
                  hash("access:" + key),
                  channel,
                  scene,
                  price,
                  rule.get("id"),
                  collector,
                  mch,
                  h,
                  t,
                  g,
                  rule.get("agent_id"),
                  hq,
                  shop,
                  a,
                  split[0],
                  split[1],
                  split[2],
                  db.now());
              db.audit(store, order, "CREATED", scene + " " + channel + " " + price, "customer");
              return order;
            });
    var order = db.one("select * from pd_order where id=?", oid);
    if (order.get("pay_data") == null && "PENDING".equals(order.get("stage"))) {
      var payload = channels.create(order, str(b, "payer"));
      db.run(
          "update pd_order set pay_data=? where id=? and pay_data is null", db.write(payload), oid);
    }
    return status(oid, key);
  }

  @GetMapping("/app-api/pixdol/orders/{order}")
  Object status(@PathVariable String order, @RequestHeader("X-Order-Key") String key) {
    var o =
        db.one(
            "select id,device_id,amount,channel,scene,stage,deadline,settlement,pay_data from pd_order where"
                + " id=? and access_hash=?",
            order,
            hash("access:" + key));
    if (o.get("pay_data") != null) o.put("pay_data", db.read(str(o, "pay_data")));
    return o;
  }

  @PostMapping("/admin-api/pixdol/orders/{order}/simulate-payment")
  Object simulate(HttpServletRequest r, @PathVariable String order) {
    allow(db.demo);
    access.auth(r).requireHq();
    var o = db.one("select * from pd_order where id=?", order);
    paid(
        order,
        "SIM" + order,
        num(o, "amount"),
        str(o, "merchant"),
        db.now(),
        Math.round(num(o, "amount") * .006));
    return Map.of("ok", true);
  }

  @PostMapping("/payments/wx/notify")
  Object wx(@RequestHeader HttpHeaders headers, @RequestBody String body) {
    allow(!db.demo);
    var notice = channels.verifyWx(headers, body);
    processNotice("WX", notice);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/payments/ali/notify")
  String ali(@RequestParam Map<String, String> params) {
    allow(!db.demo);
    processNotice("ALI", channels.verifyAli(params));
    return "success";
  }

  void processNotice(String channel, Channels.Payment p) {
    if (p == null) return;
    var o = db.one("select * from pd_order where id=? and channel=?", p.id(), channel);
    paid(str(o, "id"), p.trade(), p.total(), p.merchant(), p.paid(), null);
  }

  void paid(String order, String trade, long amount, String merchant, long paidAt, Long fee) {
    db.atomic(
        () -> {
          String serial =
              str(db.one("select device_id from pd_order where id=?", order), "device_id");
          var d = devices.lock(serial);
          var o = db.one("select * from pd_order where id=? for update", order);
          String s = str(o, "store_id");
          check(
              !trade.isBlank() && amount == num(o, "amount") && merchant.equals(o.get("merchant")),
              "交易金额或收款商户不一致");
          if (o.get("paid_at") != null) {
            check(trade.equals(o.get("trade_no")), "交易号冲突");
            return true;
          }
          boolean closed = "CLOSED".equals(o.get("stage"));
          long expiry = paidAt + db.window * 1000L;
          db.run(
              "update pd_order set"
                  + " paid_at=?,deadline=?,trade_no=?,fee=?,stage='READY',settlement='WAITING'"
                  + " where id=?",
              paidAt,
              expiry,
              trade,
              fee,
              order);
          db.audit(s, order, "PAID", trade, "channel");
          o.put("stage", "READY");
          o.put("fee", fee);
          ledger(o, "PAY", 1);
          if (closed
              || expiry <= db.now()
              || !"ENABLED".equals(d.get("authority"))
              || d.get("active_order") != null
              || !"ACTIVE"
                  .equals(db.one("select state from pd_store where id=?", s).get("state"))) {
            devices.refund(o, "迟到付款或设备不可用");
            return true;
          }
          db.run("update pd_device set active_order=? where id=?", order, serial);
          devices.command(serial, order, "UNLOCK", expiry);
          return true;
        });
  }

  void ledger(Map<String, Object> o, String kind, int sign) {
    db.run(
        "insert into pd_ledger(store_id,order_id,kind,total,hq,shop,agent,fee,at_ms)"
            + " values(?,?,?,?,?,?,?,?,?)",
        o.get("store_id"),
        o.get("id"),
        kind,
        num(o, "amount") * sign,
        num(o, "hq_amt") * sign,
        num(o, "shop_amt") * sign,
        num(o, "agent_amt") * sign,
        num(o, "fee") * sign,
        db.now());
  }

  @PostMapping("/admin-api/pixdol/finance/{order}/refund")
  @Transactional
  void refund(
      HttpServletRequest r, @PathVariable String order, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    p.requireHq();
    devices.lock(str(db.one("select device_id from pd_order where id=?", order), "device_id"));
    var o = db.one("select * from pd_order where id=? for update", order);
    devices.refund(o, req(b, "reason"));
    db.audit(str(o, "store_id"), order, "REFUND_REQUEST", req(b, "reason"), p.name());
  }

  @PostMapping("/admin-api/pixdol/finance/{order}/retry")
  void retry(HttpServletRequest r, @PathVariable String order) {
    access.auth(r).requireHq();
    db.run("update pd_job set due=? where order_id=? and done is null", db.now(), order);
  }

  @PostMapping("/admin-api/pixdol/finance/{order}/reconcile")
  void reconcile(
      HttpServletRequest r, @PathVariable String order, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    p.requireHq();
    db.atomic(
        () -> {
          var o =
              db.one("select * from pd_order where id=? and paid_at is not null for update", order);
          long fee = num(b, "fee");
          check(
              num(o, "amount") == num(b, "amount")
                  && req(b, "trade_no").equals(o.get("trade_no"))
                  && fee >= 0
                  && fee <= num(o, "amount"),
              "渠道流水或金额不一致");
          db.run("update pd_order set fee=? where id=?", fee, order);
          db.run(
              "update pd_ledger set fee=case when kind='PAY' then ? else ? end where order_id=?",
              fee,
              -fee,
              order);
          db.audit(str(o, "store_id"), order, "RECONCILED", "手续费 " + fee + " 分", p.name());
          return true;
        });
  }

  @Scheduled(fixedDelay = 15000)
  void poll() {
    if (db.demo) return;
    for (var row :
        db.list(
            "select * from pd_order where stage='PENDING' and created<? order by created desc",
            db.now() - 10000)) {
      try {
        var notice = channels.query(row);
        if (notice != null) processNotice(str(row, "channel"), notice);
        db.clear(str(row, "store_id"), str(row, "id"), "QUERY");
      } catch (Exception e) {
        db.alert(str(row, "store_id"), str(row, "id"), "QUERY", "渠道查单异常，请核对");
      }
    }
  }

  @Scheduled(fixedDelay = 1000)
  void jobs() {
    for (var j :
        db.list(
            "select * from pd_job where done is null and due<=? order by due limit 50", db.now())) {
      String key = str(j, "id"), order = str(j, "order_id"), kind = str(j, "kind");
      if (db.run(
              "update pd_job set due=?,attempts=attempts+1 where id=? and done is null and due<=?",
              db.now() + 120000,
              key,
              db.now())
          == 0) continue;
      try {
        var o =
            db.atomic(
                () -> {
                  var row = db.one("select * from pd_order where id=? for update", order);
                  if (kind.equals("SPLIT")) {
                    if (!"FINISHED".equals(row.get("stage"))) return null;
                    db.run("update pd_order set settlement='PROCESSING' where id=?", order);
                    db.reportChanged();
                  }
                  return row;
                });
        if (o == null) {
          db.run("update pd_job set done=? where id=?", db.now(), key);
          continue;
        }
        String ref = channels.execute(o, kind, num(j, "attempts"));
        db.atomic(
            () -> {
              var locked = db.one("select * from pd_order where id=? for update", order);
              if (kind.equals("REFUND") && locked.get("refunded") == null) {
                db.run(
                    "update pd_order set stage='REFUNDED',refunded=?,settlement='REVERSED' where"
                        + " id=?",
                    db.now(),
                    order);
                ledger(locked, "REFUND", -1);
              } else if (kind.equals("SPLIT")) {
                db.run(
                    "update pd_order set settlement='SETTLED',settle_ref=? where id=?", ref, order);
              }
              db.run("update pd_job set done=?,last_error=null where id=?", db.now(), key);
              db.clear(str(o, "store_id"), order, kind);
              db.audit(str(o, "store_id"), order, kind, ref, "channel");
              return true;
            });
      } catch (Exception e) {
        db.run(
            "update pd_job set due=?,last_error=? where id=?",
            db.now() + Math.min(3600, 5L << Math.min(10, num(j, "attempts"))) * 1000,
            shortMsg(e),
            key);
        var o = db.one("select store_id from pd_order where id=?", order);
        db.alert(str(o, "store_id"), order, kind, shortMsg(e));
      }
    }
  }
}
