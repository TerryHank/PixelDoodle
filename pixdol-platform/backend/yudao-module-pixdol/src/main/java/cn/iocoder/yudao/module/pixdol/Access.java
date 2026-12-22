package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;

import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.dao.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

record Principal(String id, String name) {
  boolean hq() {
    return "HQ".equals(id);
  }

  void requireHq() {
    allow(hq());
  }

  String scope(String store) {
    if (hq()) return Objects.toString(store, "");
    allow(store == null || store.isEmpty() || id.equals(store));
    return id;
  }

  void owns(Map<String, Object> record) {
    scope(str(record, "store_id"));
  }
}

@RestController
@RequestMapping("/admin-api/pixdol")
class Access implements ApplicationRunner {
  final Db db;

  @Value("${ADMIN_PASSWORD:}")
  String initial;

  Access(Db db) {
    this.db = db;
  }

  public void run(ApplicationArguments args) {
    if (db.maybe("select id from pd_store where id='HQ'") == null) {
      check(db.demo || !initial.isBlank(), "首次启动请设置 ADMIN_PASSWORD");
      db.run(
          "insert into"
              + " pd_store(id,name,login,pwd,state,price,opened,minutes_day,metric,assess_from)"
              + " values('HQ','PixDol 总部','admin',?,'ACTIVE',0,?,720,'COUNT',?)",
          db.bcrypt.encode(initial.isEmpty() ? "PixDol-demo" : initial),
          db.now(),
          db.now());
    }
  }

  Principal auth(HttpServletRequest req) {
    String token = req.getHeader("Authorization");
    if (token != null && token.startsWith("Bearer ")) {
      var row =
          db.maybe(
              "select s.id,s.name from pd_store s join pd_session u on s.id=u.store_id where"
                  + " u.token=? and u.expires>? and s.state='ACTIVE'",
              hash(token.substring(7)),
              db.now());
      if (row != null) return new Principal(str(row, "id"), str(row, "name"));
    }
    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请登录");
  }

  @PostMapping("/login")
  Map<String, Object> login(@RequestBody Map<String, Object> b) {
    var row = db.maybe("select * from pd_store where login=? and state='ACTIVE'", req(b, "login"));
    if (row == null || !db.bcrypt.matches(str(b, "password"), str(row, "pwd")))
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "账号或密码错误，或账号已停用");
    String token = id() + id();
    db.run("delete from pd_session where expires<=?", db.now());
    db.run("insert into pd_session values(?,?,?)", hash(token), row.get("id"), db.now() + 86400000);
    db.audit(str(row, "id"), str(row, "id"), "LOGIN", "后台登录", str(row, "login"));
    return Map.of("token", token, "id", row.get("id"), "name", row.get("name"), "demo", db.demo);
  }

  @PostMapping("/logout")
  void logout(HttpServletRequest r) {
    auth(r);
    db.run("delete from pd_session where token=?", hash(r.getHeader("Authorization").substring(7)));
  }

  @GetMapping("/info")
  Map<String, Object> info() {
    return Map.of("demo", db.demo, "name", "PixDol", "version", "2.1");
  }
}

@RestControllerAdvice
class Errors {
  @ExceptionHandler({
    IllegalArgumentException.class,
    DataIntegrityViolationException.class,
    ResponseStatusException.class
  })
  ResponseEntity<?> handle(Exception e) {
    int status = e instanceof ResponseStatusException r ? r.getStatusCode().value() : 400;
    String message =
        e instanceof ResponseStatusException r
            ? r.getReason()
            : e instanceof DataIntegrityViolationException ? "记录重复或字段格式不正确" : e.getMessage();
    return ResponseEntity.status(status)
        .body(cn.iocoder.yudao.framework.common.pojo.CommonResult.error(status, message));
  }
}
