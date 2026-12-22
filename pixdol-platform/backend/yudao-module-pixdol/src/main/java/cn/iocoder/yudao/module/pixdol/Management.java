package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/admin-api/pixdol")
class Management {
  final Db db;
  final Access access;
  final Devices devices;
  final Statistics stats;

  Management(Db db, Access access, Devices devices, Statistics stats) {
    this.db = db;
    this.access = access;
    this.devices = devices;
    this.stats = stats;
  }

  static final String STORE =
      "select"
          + " id,name,login,state,price,opened,minutes_day,metric,threshold_bp,period_days,periods,assess_from,wx,ali"
          + " from pd_store where id<>'HQ'";

  @GetMapping("/stores")
  Object stores(HttpServletRequest r) {
    var p = access.auth(r);
    return p.hq() ? db.list(STORE + " order by opened") : db.list(STORE + " and id=?", p.id());
  }

  @PostMapping("/stores")
  @Transactional
  Object create(HttpServletRequest r, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    p.requireHq();
    var s = id();
    long price = num(b, "price");
    check(price > 0, "售价必须大于零");
    db.run(
        "insert into"
            + " pd_store(id,name,login,pwd,state,price,opened,minutes_day,metric,assess_from,wx,ali)"
            + " values(?,?,?,?,'ACTIVE',?,?,720,'COUNT',?,?,?)",
        s,
        req(b, "name"),
        req(b, "login"),
        db.bcrypt.encode(req(b, "password")),
        price,
        db.now(),
        db.now(),
        str(b, "wx"),
        str(b, "ali"));
    db.audit(s, s, "STORE_CREATED", "开通门店", p.name());
    return Map.of("id", s);
  }

  @PatchMapping("/stores/{s}")
  @Transactional
  void edit(HttpServletRequest r, @PathVariable String s, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    p.scope(s);
    check(!s.equals("HQ"), "请选择门店");
    var old = db.one("select * from pd_store where id=? for update", s);
    if (b.containsKey("price")) {
      long price = num(b, "price");
      check(price > 0, "售价必须大于零");
      db.run("update pd_store set price=? where id=?", price, s);
      db.audit(s, s, "PRICE", price + " 分", p.name());
    }
    if (b.containsKey("state")) {
      p.requireHq();
      String state = choice(b, "state", "ACTIVE", "SUSPENDED", "CLOSED");
      check(!"CLOSED".equals(old.get("state")), "账号已注销");
      db.run("update pd_store set state=? where id=?", state, s);
      db.run("delete from pd_session where store_id=?", s);
      db.audit(s, s, "ACCOUNT", state, p.name());
    }
    if (b.containsKey("password")) {
      p.requireHq();
      db.run("update pd_store set pwd=? where id=?", db.bcrypt.encode(req(b, "password")), s);
      db.run("delete from pd_session where store_id=?", s);
      db.audit(s, s, "PASSWORD", "重置密码", p.name());
    }
    if (b.containsKey("wx") || b.containsKey("ali") || b.containsKey("name")) {
      p.requireHq();
      db.run(
          "update pd_store set name=?,wx=?,ali=? where id=?",
          b.getOrDefault("name", old.get("name")),
          b.getOrDefault("wx", old.get("wx")),
          b.getOrDefault("ali", old.get("ali")),
          s);
      db.audit(s, s, "STORE_EDIT", "更新名称或收款账户", p.name());
    }
    if (b.containsKey("metric")) {
      p.requireHq();
      String metric = choice(b, "metric", "COUNT", "TIME");
      long bp = num(b, "threshold_bp"),
          days = num(b, "period_days"),
          periods = num(b, "periods"),
          minutes = num(b, "minutes_day");
      check(
          bp >= 0 && bp <= 10000 && days > 0 && periods > 0 && minutes > 0 && minutes <= 1440,
          "请检查考核周期、营业分钟和使用率");
      db.run(
          "update pd_store set"
              + " metric=?,threshold_bp=?,period_days=?,periods=?,minutes_day=?,assess_from=?,policy_version=policy_version+1"
              + " where id=?",
          metric,
          bp,
          days,
          periods,
          minutes,
          db.now(),
          s);
      db.audit(s, s, "POLICY", metric + " " + bp + "bp / " + days + "天 × " + periods, p.name());
    }
  }

  @GetMapping("/agents")
  Object agents(HttpServletRequest r) {
    access.auth(r).requireHq();
    return db.list("select * from pd_agent order by name");
  }

  @PostMapping("/agents")
  @Transactional
  Object agent(HttpServletRequest r, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    p.requireHq();
    String a = str(b, "id");
    if (a.isEmpty()) {
      a = id();
      db.run(
          "insert into pd_agent values(?,?,?,?)", a, req(b, "name"), str(b, "wx"), str(b, "ali"));
    } else
      check(
          db.run(
                  "update pd_agent set name=?,wx=?,ali=? where id=?",
                  req(b, "name"),
                  str(b, "wx"),
                  str(b, "ali"),
                  a)
              == 1,
          "代理不存在");
    db.audit("HQ", a, "AGENT", str(b, "name"), p.name());
    return Map.of("id", a);
  }

  @GetMapping("/profit-rules")
  Object rules(HttpServletRequest r, @RequestParam(defaultValue = "") String store) {
    var s = access.auth(r).scope(store);
    return db.list(
        "select a.*,b.name agent_name from pd_rule a left join pd_agent b on a.agent_id=b.id where"
            + " (?='' or a.store_id=?) order by effective desc",
        s,
        s);
  }

  @PostMapping("/profit-rules")
  @Transactional
  Object rule(HttpServletRequest r, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    p.requireHq();
    String s = req(b, "store_id"), a = str(b, "agent_id");
    db.one(STORE + " and id=?", s);
    long h = num(b, "hq_bp"),
        t = num(b, "shop_bp"),
        g = num(b, "agent_bp"),
        at = num(b, "effective");
    check(
        h >= 0 && g >= 0 && t >= 0 && h <= 10000 && g <= 10000 && t <= 10000 && h + t + g == 10000,
        "三方分润比例合计应为 100%");
    if (g > 0 || !a.isEmpty()) db.one("select id from pd_agent where id=?", a);
    String v = id();
    db.run(
        "insert into pd_rule values(?,?,?,?,?,?,?,?,?)",
        v,
        s,
        at == 0 ? db.now() : at,
        h,
        t,
        g,
        a,
        choice(b, "collector", "HQ", "STORE"),
        db.now());
    db.audit(s, v, "PROFIT_RULE", h + "/" + t + "/" + g + " bp", p.name());
    return Map.of("id", v);
  }

  @GetMapping("/devices")
  Object devices(HttpServletRequest r, @RequestParam(defaultValue = "") String store) {
    var s = access.auth(r).scope(store);
    var rows =
        db.list(
            "select d.*,o.stage,o.deadline from pd_device d left join pd_order o on"
                + " d.active_order=o.id where (?='' or d.store_id=?) order by d.id",
            s,
            s);
    for (var d : rows) {
      d.remove("secret_hash");
      d.put("url", db.base + "/scan/" + d.remove("code"));
      d.put("online", num(d, "last_seen") >= db.now() - db.heartbeat * 1000L);
    }
    return rows;
  }

  @PostMapping("/devices/bind")
  @Transactional
  Object bind(HttpServletRequest r, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    String s = p.scope(req(b, "store_id"));
    db.one(STORE + " and id=? and state='ACTIVE'", s);
    long deposit = num(b, "deposit");
    check(deposit >= 0, "押金金额不能为负");
    if (!p.hq()) check(deposit == 0, "押金由总部登记");
    List<Map<String, String>> result = new ArrayList<>();
    for (String serial : req(b, "serials").split("[,，\\s]+")) {
      check(serial.matches("[A-Za-z0-9_-]{1,64}"), "设备编号格式错误");
      String secret = id() + id(), code = id();
      db.run(
          "insert into"
              + " pd_device(id,store_id,label,code,secret_hash,bound_at,authority,deposit,deposit_state)"
              + " values(?,?,?,?,?,?,'ENABLED',?,'HELD')",
          serial,
          s,
          serial,
          code,
          hash(secret),
          db.now(),
          deposit);
      db.audit(s, serial, "BIND", "绑定设备，押金 " + deposit + " 分", p.name());
      result.add(Map.of("id", serial, "secret", secret, "url", db.base + "/scan/" + code));
    }
    return result;
  }

  @PostMapping("/devices/{serial}/permission")
  @Transactional
  void permission(
      HttpServletRequest r, @PathVariable String serial, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    p.requireHq();
    var d = devices.lock(serial);
    check(!"REVOKED".equals(d.get("authority")), "已撤回设备不能通过普通解锁恢复");
    devices.authority(d, choice(b, "authority", "LOCKED", "ENABLED"), p.name());
  }

  @GetMapping("/alerts")
  Object alerts(HttpServletRequest r, @RequestParam(defaultValue = "") String store) {
    String s = access.auth(r).scope(store);
    return db.list("select * from pd_alert where (?='' or store_id=?) order by created desc", s, s);
  }

  @PostMapping("/alerts/{a}/resolve")
  @Transactional
  void resolve(HttpServletRequest r, @PathVariable String a, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    var row = db.one("select * from pd_alert where id=?", a);
    p.owns(row);
    db.run(
        "update pd_alert set resolved=?,resolution=?,dedup=null where id=?",
        db.now(),
        req(b, "resolution"),
        a);
    db.audit(str(row, "store_id"), a, "RESOLVED", req(b, "resolution"), p.name());
  }

  @GetMapping("/devices/reclaims")
  Object history(HttpServletRequest r, @RequestParam(defaultValue = "") String store) {
    var s = access.auth(r).scope(store);
    return db.list("select * from pd_reclaim where (?='' or store_id=?) order by at_ms desc", s, s);
  }

  @GetMapping("/stores/{s}/assessment")
  Object assessment(HttpServletRequest r, @PathVariable String s) {
    access.auth(r).scope(s);
    return stats.assess(db.one(STORE + " and id=?", s));
  }

  @PostMapping("/stores/{s}/reclaim")
  @Transactional
  Object reclaim(HttpServletRequest r, @PathVariable String s, @RequestBody Map<String, Object> b) {
    var p = access.auth(r);
    p.requireHq();
    var store = db.one("select * from pd_store where id=? for update", s);
    var preview = stats.assess(store);
    check(
        Boolean.TRUE.equals(preview.get("eligible"))
            && req(b, "preview").equals(preview.get("preview")),
        "考核结果已变更，请刷新预览");
    var targets = (List<?>) preview.get("devices");
    String batch = id();
    for (var target : targets) {
      var d = devices.lock(target.toString());
      check("ENABLED".equals(d.get("authority")), "设备权限已变更");
      devices.authority(d, "REVOKED", p.name());
      db.run(
          "update pd_device set deposit_state='FORFEITED',revoked_at=? where id=?",
          db.now(),
          target);
    }
    db.run(
        "insert into pd_reclaim values(?,?,?,?,?,?)",
        batch,
        s,
        preview.get("assessment"),
        db.write(targets),
        preview.get("deposit"),
        db.now());
    db.run("update pd_store set assess_from=? where id=?", db.now(), s);
    db.audit(s, batch, "RECLAIM", db.write(preview), p.name());
    db.clear(s, s, "LOW_USAGE");
    return preview;
  }
}
