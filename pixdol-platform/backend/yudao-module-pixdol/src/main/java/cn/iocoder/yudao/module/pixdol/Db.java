package cn.iocoder.yudao.module.pixdol;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Clock;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

@Component
class Db {
  final JdbcTemplate sql;
  final Clock clock;
  final AtomicLong reportRevision = new AtomicLong();
  final AtomicLong deviceRevision = new AtomicLong();
  final TransactionTemplate tx;
  final ObjectMapper json;
  final BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder();

  @Value("${pixdol.demo}")
  boolean demo;

  @Value("${pixdol.base}")
  String base;

  @Value("${pixdol.start-window}")
  int window;

  @Value("${pixdol.heartbeat}")
  int heartbeat;

  Db(JdbcTemplate sql, Clock clock, TransactionTemplate tx, ObjectMapper json) {
    this.sql = sql;
    this.clock = clock;
    this.tx = tx;
    this.json = json;
  }

  long now() {
    return clock.millis();
  }

  static String id() {
    return UUID.randomUUID().toString().replace("-", "");
  }

  static String hash(String s) {
    return hash(s.getBytes(StandardCharsets.UTF_8));
  }

  static String hash(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  static String str(Map<String, ?> m, String k) {
    return Objects.toString(m.get(k), "");
  }

  static long num(Map<String, ?> m, String k) {
    return m.get(k) == null ? 0 : Long.parseLong(str(m, k));
  }

  static String req(Map<String, ?> m, String k) {
    String s = str(m, k).trim();
    check(!s.isEmpty(), "缺少字段 " + k);
    return s;
  }

  static String choice(Map<String, ?> m, String k, String... choices) {
    var s = req(m, k);
    check(Arrays.asList(choices).contains(s), "无效选项 " + k);
    return s;
  }

  static void check(boolean valid, String reason) {
    if (!valid) throw new IllegalArgumentException(reason);
  }

  static void allow(boolean valid) {
    if (!valid) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "无权访问该资源");
  }

  static String shortMsg(Throwable e) {
    var s = Objects.toString(e.getMessage(), "操作失败");
    return s.substring(0, Math.min(240, s.length()));
  }

  <T> T atomic(Supplier<T> f) {
    return tx.execute(status -> f.get());
  }

  int run(String s, Object... p) {
    return sql.update(s, p);
  }

  List<Map<String, Object>> list(String s, Object... p) {
    return sql.queryForList(s, p);
  }

  Map<String, Object> maybe(String s, Object... p) {
    var rows = list(s, p);
    return rows.isEmpty() ? null : rows.get(0);
  }

  Map<String, Object> one(String s, Object... p) {
    var v = maybe(s, p);
    check(v != null, "记录不存在");
    return v;
  }

  String write(Object v) {
    try {
      return json.writeValueAsString(v);
    } catch (Exception e) {
      throw new IllegalArgumentException("JSON 编码失败", e);
    }
  }

  @SuppressWarnings("unchecked")
  Map<String, Object> read(String s) {
    try {
      return json.readValue(s, Map.class);
    } catch (Exception e) {
      throw new IllegalArgumentException("JSON 格式错误", e);
    }
  }

  void audit(String store, String obj, String kind, String info, String actor) {
    run(
        "insert into pd_event(store_id,object_id,kind,info,actor,at_ms) values(?,?,?,?,?,?)",
        store,
        obj,
        kind,
        info,
        actor,
        now());
    // Authentication and device acknowledgments still go to the event stream.
    // They cannot change the report's ledger or device usage.
    if (!kind.equals("LOGIN") && !kind.equals("ACK")) reportChanged();
  }

  // Publish the version only when the transaction becomes visible to other readers.
  void reportChanged() {
    afterCommit(reportRevision);
  }

  void devicesChanged() {
    afterCommit(deviceRevision);
  }

  private void afterCommit(AtomicLong revision) {
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      revision.incrementAndGet();
      return;
    }
    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
      @Override
      public void afterCommit() {
        revision.incrementAndGet();
      }
    });
  }

  void alert(String store, String obj, String kind, String note) {
    String key = store + ":" + obj + ":" + kind;
    if (maybe("select id from pd_alert where dedup=?", key) == null) {
      try {
        run(
            "insert into pd_alert(id,store_id,object_id,kind,note,created,dedup)"
                + " values(?,?,?,?,?,?,?)",
            id(),
            store,
            obj,
            kind,
            note,
            now(),
            key);
        if ("OFFLINE".equals(kind) || "FAULT".equals(kind)) devicesChanged();
      } catch (org.springframework.dao.DuplicateKeyException ignored) {
      }
    }
  }

  void clear(String store, String obj, String kind) {
    run(
        "update pd_alert set resolved=?,resolution='已恢复',dedup=null where dedup=?",
        now(),
        store + ":" + obj + ":" + kind);
  }

  Map<String, Object> rule(String store) {
    var r =
        maybe(
            "select * from pd_rule where store_id=? and effective<=? order by effective desc limit"
                + " 1",
            store,
            now());
    check(r != null, "该门店尚无生效的分润方案");
    return r;
  }
}
