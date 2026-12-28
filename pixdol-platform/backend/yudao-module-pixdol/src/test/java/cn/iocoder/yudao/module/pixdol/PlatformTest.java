package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;
import static cn.iocoder.yudao.module.pixdol.Statistics.*;
import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.*;
import java.security.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(
    properties = {
      "pixdol.demo=true",
      "spring.datasource.url=jdbc:h2:mem:platform;DATABASE_TO_LOWER=TRUE;MODE=MySQL;DB_CLOSE_DELAY=-1"
    })
class PlatformTest {
  @Autowired Db db;
  @Autowired Statistics stats;
  @Autowired Access access;
  @Autowired Management management;
  @Autowired Orders orders;
  @Autowired Devices devices;
  @Autowired Reconciliation bills;
  @Autowired Reports reports;

  private static class TimedDb extends Db {
    long time;

    TimedDb(Db source) {
      super(source.sql, source.clock, source.tx, source.json);
      heartbeat = source.heartbeat;
    }

    @Override
    long now() {
      return time;
    }
  }

  private MockHttpServletRequest admin() {
    var r = new MockHttpServletRequest();
    r.addHeader(
        "Authorization",
        "Bearer " + access.login(Map.of("login", "admin", "password", "PixDol-demo")).get("token"));
    return r;
  }

  @Test
  void dashboardRechecksDevicesAndHonorsHeartbeatExpiry() {
    var request = admin();
    var shop = (Map<?, ?>) management.create(request, Map.of(
        "name", "状态刷新", "login", "monitor-test", "password", "test", "price", 1000));
    var store = shop.get("id").toString();
    var bound = (List<?>) management.bind(request,
        Map.of("store_id", store, "serials", "REPORT-A", "deposit", 1000));
    String secret = ((Map<?, ?>) bound.get(0)).get("secret").toString();
    var q = Map.of("store", store, "dashboard", "1");
    var initial = reports.summary(request, q);
    assertSame(initial, reports.summary(request, q));
    devices.event("REPORT-A", secret, Map.of("event", "FAULT", "fault", "test"));
    var fault = (org.springframework.http.ResponseEntity<?>) reports.summary(request, q);
    var data = db.read(new String((byte[]) fault.getBody(), java.nio.charset.StandardCharsets.UTF_8));
    var health = (Map<?, ?>) data.get("health");
    assertEquals(1, health.get("online"));
    assertEquals(1, health.get("faults"));
    assertFalse(health.containsKey("oldest"));
    assertEquals(1, ((List<?>) data.get("faults")).size());
    devices.event("REPORT-A", secret, Map.of("event", "RECOVER"));
    var recovered = reports.summary(request, q);
    assertNotSame(fault, recovered);
    var clock = new TimedDb(db);
    long seen = num(db.one("select last_seen from pd_device where id=?", "REPORT-A"), "last_seen");
    long expiry = seen + db.heartbeat * 1000L;
    clock.time = expiry;
    var atTime = new Reports(clock, access, new Statistics(clock));
    var online = atTime.summary(request, q);
    assertSame(online, atTime.summary(request, q));
    clock.time = expiry + 1;
    assertNotSame(online, atTime.summary(request, q));
  }

  @Test
  void runningSessionsMatchFullAggregationAcrossMidnight() {
    var request = admin();
    var shop = (Map<?, ?>) management.create(request, Map.of(
        "name", "跨日", "login", "running-test", "password", "test", "price", 1000));
    var store = shop.get("id").toString();
    management.bind(request, Map.of("store_id", store, "serials", "RUN-A RUN-B", "deposit", 1000));
    management.rule(request, Map.of("store_id", store, "collector", "STORE", "shop_bp", 10000));
    long today = day(db.now());
    for (var serial : List.of("RUN-A", "RUN-B")) {
      var code = db.one("select code from pd_device where id=?", serial).get("code");
      var order = (Map<?, ?>) orders.create(Map.of(
          "channel", "WX", "scene", "DYNAMIC", "code", code, "key", id()));
      db.run("update pd_order set started=?,paid_at=?,stage='RUNNING' where id=?",
          today - 4000, today - 4000, order.get("id"));
    }
    var clock = new TimedDb(db);
    var timed = new Statistics(clock);
    long start = today - 90 * DAY, end = today + 2 * DAY;
    clock.time = today + 1000;
    var usage = timed.usage(store, start, end);
    for (long delta : new long[] {1001, 75000, DAY, DAY + 1, DAY + 97000, -5000}) {
      clock.time = today + delta;
      assertEquals(timed.usage(store, start, end).daily(), usage.refresh().get());
    }
  }

  @Test
  void countRankingCountsDistinctDaysEvenForRepeatedVisits() {
    var request = admin();
    var shop = (Map<?, ?>) management.create(request, Map.of(
        "name", "日均考核", "login", "day-rank", "password", "test", "price", 1000));
    var store = shop.get("id").toString();
    management.bind(request, Map.of("store_id", store, "serials", "DAY-A DAY-B", "deposit", 1000));
    management.rule(request, Map.of("store_id", store, "collector", "STORE", "shop_bp", 10000));
    management.edit(request, store, Map.of("metric", "COUNT", "threshold_bp", 7500,
        "period_days", 3, "periods", 1, "minutes_day", 600));
    long from = day(db.now()) - 3 * DAY;
    db.run("update pd_store set assess_from=? where id=?", from, store);
    db.run("update pd_device set bound_at=? where store_id=?", from, store);
    for (int i = 0; i < 6; i++) {
      var device = i < 4 ? "DAY-A" : "DAY-B";
      var code = db.one("select code from pd_device where id=?",device).get("code");
      var order = (Map<?, ?>) orders.create(Map.of(
          "channel", "WX", "scene", "DYNAMIC", "code", code, "key", id()));
      long start = from + (i < 4 ? 0 : i - 3) * DAY + 1000L * i;
      db.run("update pd_order set started=?,ended=?,paid_at=?,stage='FINISHED' where id=?",
          start, start+100, start, order.get("id"));
    }
    var result = stats.assess(db.one("select * from pd_store where id=?",store));
    assertEquals(List.of(50.0),result.get("rates"));
    assertEquals(List.of("DAY-A"),result.get("devices"));
  }

  @Test
  void roundingAndFees() {
    for (long price = 1; price < 100000; price += 37)
      for (String who : List.of("HQ", "STORE")) {
        var a = Orders.amounts(price, 3333, 3334, 3333, who);
        assertEquals(price, a[0] + a[1] + a[2]);
        assertEquals(price * 3333 / 10000, a[2]);
        assertEquals(price, Channels.fen(Channels.yuan(price)));
      }
  }

  @Test
  void signatures(@TempDir Path temp) throws Exception {
    var gen = KeyPairGenerator.getInstance("RSA");
    gen.initialize(2048);
    var pair = gen.generateKeyPair();
    var privateFile = temp.resolve("key");
    var publicFile = temp.resolve("pub");
    Files.writeString(
        privateFile, Base64.getEncoder().encodeToString(pair.getPrivate().getEncoded()));
    Files.writeString(
        publicFile, Base64.getEncoder().encodeToString(pair.getPublic().getEncoded()));
    Map<String, Object> cfg =
        Map.of("privateKey", privateFile.toString(), "publicKey", publicFile.toString());
    var sig = Channels.sign(cfg, "test-payment");
    assertTrue(Channels.verify(cfg, "test-payment", sig));
    assertFalse(Channels.verify(cfg, "tampered-payment", sig));
    var channel = new Channels(db);
    Map<String, Object> merchant = new HashMap<>(cfg);
    String apiKey = "0123456789abcdef0123456789abcdef";
    merchant.putAll(
        Map.of(
            "appId", "demoApp", "platformSerial", "platform", "mchId", "M1", "apiV3Key", apiKey));
    Path config = temp.resolve("pay.json");
    Files.writeString(config, db.write(Map.of("WX_HQ", merchant, "ALI_HQ", merchant)));
    channel.configFile = config.toString();
    var trade =
        Map.of(
            "appid",
            "demoApp",
            "mchid",
            "M1",
            "trade_state",
            "SUCCESS",
            "out_trade_no",
            "WXTEST",
            "transaction_id",
            "wx-1234",
            "amount",
            Map.of("currency", "CNY", "total", 1990),
            "success_time",
            "2026-12-11T10:00:00+08:00");
    var cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
    String nonce = "123456781234";
    cipher.init(
        javax.crypto.Cipher.ENCRYPT_MODE,
        new javax.crypto.spec.SecretKeySpec(apiKey.getBytes(), "AES"),
        new javax.crypto.spec.GCMParameterSpec(128, nonce.getBytes()));
    String encrypted =
        Base64.getEncoder()
            .encodeToString(
                cipher.doFinal(db.write(trade).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    var body = db.write(Map.of("resource", Map.of("nonce", nonce, "ciphertext", encrypted)));
    var headers = new org.springframework.http.HttpHeaders();
    String time = String.valueOf(db.now() / 1000);
    headers.set("Wechatpay-Timestamp", time);
    headers.set("Wechatpay-Nonce", nonce);
    headers.set("Wechatpay-Serial", "platform");
    headers.set(
        "Wechatpay-Signature", Channels.sign(cfg, time + "\n" + nonce + "\n" + body + "\n"));
    var payment = channel.verifyWx(headers, body);
    assertEquals(1990, payment.total());
    assertEquals("M1", payment.merchant());
    assertThrows(IllegalArgumentException.class, () -> channel.verifyWx(headers, body + " "));
    String store =
        (String)
            ((Map<?, ?>)
                    management.create(
                        admin(),
                        Map.of(
                            "login",
                            "signed",
                            "name",
                            "签名店",
                            "password",
                            "test",
                            "price",
                            1001,
                            "ali",
                            "P2")))
                .get("id");
    management.rule(
        admin(), Map.of("store_id", store, "collector", "HQ", "hq_bp", 7500, "shop_bp", 2500));
    Map<?, ?> board =
        (Map<?, ?>)
            ((List<?>) management.bind(admin(), Map.of("store_id", store, "serials", "SIG")))
                .get(0);
    Map<?, ?> order =
        (Map<?, ?>)
            orders.create(
                Map.of(
                    "channel",
                    "ALI",
                    "scene",
                    "DYNAMIC",
                    "key",
                    id(),
                    "code",
                    board.get("url").toString().split("/scan/")[1]));
    var params =
        new HashMap<>(
            Map.of(
                "trade_status",
                "TRADE_SUCCESS",
                "trade_no",
                "ALI123",
                "out_trade_no",
                order.get("id").toString(),
                "total_amount",
                "10.01",
                "seller_id",
                "DEMO-HQ",
                "app_id",
                "demoApp",
                "gmt_payment",
                "2026-12-12 10:00:00"));
    params.put("sign", Channels.sign(cfg, Channels.canonical(params, false)));
    params.put("sign_type", "RSA2");
    assertEquals(1001, channel.verifyAli(params).total());
    params.put("total_amount", "10.00");
    assertThrows(IllegalArgumentException.class, () -> channel.verifyAli(params));
  }

  @Test
  void multiPeriodAndDeferredLock() {
    var req = admin();
    String store =
        (String)
            ((Map<?, ?>)
                    management.create(
                        req,
                        Map.of("login", "shop1", "name", "测试店", "password", "test", "price", 1234)))
                .get("id");
    management.rule(
        req, Map.of("store_id", store, "collector", "STORE", "shop_bp", 8000, "hq_bp", 2000));
    management.rule(
        req,
        Map.of(
            "store_id",
            store,
            "collector",
            "HQ",
            "shop_bp",
            5000,
            "hq_bp",
            5000,
            "effective",
            db.now() + DAY));
    assertEquals("STORE", db.rule(store).get("collector"));
    List<?> batch =
        (List<?>)
            management.bind(
                req, Map.of("store_id", store, "serials", "A B C D E", "deposit", 20000));
    Map<?, ?> first = (Map<?, ?>) batch.get(0);
    var order =
        (Map<?, ?>)
            orders.create(
                Map.of(
                    "channel",
                    "WX",
                    "scene",
                    "FIXED",
                    "key",
                    id(),
                    "code",
                    first.get("url").toString().split("/scan/")[1]));
    String oid = order.get("id").toString(), secret = first.get("secret").toString();
    orders.simulate(req, oid);
    bills.apply("WX," + oid + ",SIM" + oid + ",1234,9");
    assertEquals(9, num(db.one("select fee from pd_ledger where order_id=?", oid), "fee"));
    assertThrows(
        IllegalArgumentException.class, () -> bills.apply("WX," + oid + ",SIM" + oid + ",1235,9"));
    devices.event("A", secret, Map.of("event", "START", "order", oid));
    for (String metric : List.of("COUNT", "TIME")) {
      management.edit(
          req,
          store,
          Map.of(
              "metric",
              metric,
              "threshold_bp",
              2500,
              "period_days",
              3,
              "periods",
              2,
              "minutes_day",
              600));
      long old = day(db.now()) - 6 * DAY;
      db.run("update pd_device set bound_at=? where store_id=?", old, store);
      db.run("update pd_store set assess_from=? where id=?", old, store);
      var preview = stats.assess(db.one("select * from pd_store where id=?", store));
      assertTrue((Boolean) preview.get("eligible"));
      assertEquals(List.of("A", "B"), preview.get("devices"));
      assertEquals(40000L, preview.get("deposit"));
    }
    var result = stats.assess(db.one("select * from pd_store where id=?", store));
    management.reclaim(req, store, result);
    assertThrows(IllegalArgumentException.class, () -> management.reclaim(req, store, result));
    assertEquals(
        2L, num(db.one("select count(*) n from pd_device where deposit_state='FORFEITED'"), "n"));
    assertEquals(
        "RUNNING", devices.event("A", secret, Map.of("event", "HEARTBEAT")).get("desired"));
    assertEquals(
        "LOCK", devices.event("A", secret, Map.of("event", "END", "order", oid)).get("desired"));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            orders.create(
                Map.of(
                    "channel",
                    "WX",
                    "scene",
                    "FIXED",
                    "key",
                    id(),
                    "code",
                    first.get("url").toString().split("/scan/")[1])));
    assertThrows(
        ResponseStatusException.class,
        () -> devices.event("A", "wrong", Map.of("event", "HEARTBEAT")));
  }
}
