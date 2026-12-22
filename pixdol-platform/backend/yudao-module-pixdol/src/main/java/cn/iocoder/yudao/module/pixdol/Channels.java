package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pay.enums.PayChannelEnum.*;
import static cn.iocoder.yudao.module.pixdol.Db.*;
import static java.nio.charset.StandardCharsets.UTF_8;

import java.math.BigDecimal;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.*;
import java.security.spec.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Service;

@Service
class Channels {
  record Payment(String id, String trade, long total, String merchant, long paid) {}

  final Db db;
  final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  @Value("${PAY_CONFIG:./deploy/secrets/pay.json}")
  String configFile;

  static final DateTimeFormatter CHINA = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

  Channels(Db db) {
    this.db = db;
  }

  Map<String, Object> config() {
    try {
      return db.read(Files.readString(Path.of(configFile)));
    } catch (Exception e) {
      throw new IllegalArgumentException("请配置渠道商户和密钥文件");
    }
  }

  @SuppressWarnings("unchecked")
  static Map<String, Object> map(Object o) {
    return (Map<String, Object>) o;
  }

  String account(String channel) {
    return db.demo ? "DEMO-HQ" : req(config(), channel.equals("WX") ? "hqWx" : "hqAli");
  }

  boolean partner(Map<String, Object> o) {
    return "STORE".equals(o.get("collector"));
  }

  Map<String, Object> cfg(String channel, boolean partner) {
    var c = map(config().get(channel + (partner ? "_STORE" : "_HQ")));
    check(c != null, "缺少渠道配置 " + channel);
    return c;
  }

  static byte[] key(String file) throws Exception {
    var text =
        Files.readString(Path.of(file)).replaceAll("-----[^-]+-----", "").replaceAll("\\s+", "");
    return Base64.getDecoder().decode(text);
  }

  static String sign(Map<String, Object> c, String text) throws Exception {
    var rsa = Signature.getInstance("SHA256withRSA");
    rsa.initSign(
        KeyFactory.getInstance("RSA")
            .generatePrivate(new PKCS8EncodedKeySpec(key(req(c, "privateKey")))));
    rsa.update(text.getBytes(UTF_8));
    return Base64.getEncoder().encodeToString(rsa.sign());
  }

  static boolean verify(Map<String, Object> c, String text, String sig) throws Exception {
    var rsa = Signature.getInstance("SHA256withRSA");
    rsa.initVerify(
        KeyFactory.getInstance("RSA")
            .generatePublic(new X509EncodedKeySpec(key(req(c, "publicKey")))));
    rsa.update(text.getBytes(UTF_8));
    return rsa.verify(Base64.getDecoder().decode(sig));
  }

  static String enc(String s) {
    return URLEncoder.encode(s, UTF_8);
  }

  static String canonical(Map<String, String> p, boolean url) {
    return new TreeMap<>(p)
        .entrySet().stream()
            .filter(e -> e.getValue() != null && !e.getValue().isEmpty())
            .map(e -> e.getKey() + "=" + (url ? enc(e.getValue()) : e.getValue()))
            .collect(Collectors.joining("&"));
  }

  void verifyWxSign(Map<String, Object> c, HttpHeaders h, String body) throws Exception {
    String time = h.getFirst("Wechatpay-Timestamp"), nonce = h.getFirst("Wechatpay-Nonce");
    check(
        req(c, "platformSerial").equals(h.getFirst("Wechatpay-Serial"))
            && Math.abs(db.now() / 1000 - Long.parseLong(time)) <= 300,
        "微信签名信息无效");
    check(
        verify(c, time + "\n" + nonce + "\n" + body + "\n", h.getFirst("Wechatpay-Signature")),
        "微信验签失败");
  }

  Map<String, Object> wx(Map<String, Object> o, String path, Object data) throws Exception {
    var c = cfg("WX", partner(o));
    String method = data == null ? "GET" : "POST",
        body = data == null ? "" : db.write(data),
        ts = "" + db.now() / 1000,
        nonce = id();
    String sig = sign(c, method + "\n" + path + "\n" + ts + "\n" + nonce + "\n" + body + "\n");
    String auth =
        "WECHATPAY2-SHA256-RSA2048 mchid=\""
            + req(c, "mchId")
            + "\",nonce_str=\""
            + nonce
            + "\",timestamp=\""
            + ts
            + "\",serial_no=\""
            + req(c, "serial")
            + "\",signature=\""
            + sig
            + "\"";
    var request =
        HttpRequest.newBuilder(URI.create("https://api.mch.weixin.qq.com" + path))
            .header("Authorization", auth)
            .header("Accept", "application/json")
            .header("Content-Type", "application/json")
            .timeout(Duration.ofSeconds(14))
            .method(method, HttpRequest.BodyPublishers.ofString(body))
            .build();
    var response = client.send(request, HttpResponse.BodyHandlers.ofString(UTF_8));
    HttpHeaders headers = new HttpHeaders();
    response.headers().map().forEach(headers::put);
    verifyWxSign(c, headers, response.body());
    var result = db.read(response.body());
    check(
        response.statusCode() / 100 == 2,
        "微信 " + str(result, "code") + " " + str(result, "message"));
    return result;
  }

  Map<String, Object> ali(Map<String, Object> o, String method, Map<String, Object> data)
      throws Exception {
    var c = cfg("ALI", partner(o));
    Map<String, String> p = new TreeMap<>();
    p.put("app_id", req(c, "appId"));
    p.put("method", method);
    p.put("version", "1.0");
    p.put("format", "JSON");
    p.put("charset", "utf-8");
    p.put("sign_type", "RSA2");
    p.put("timestamp", LocalDateTime.now(db.clock).format(CHINA));
    if (method.endsWith(".create") || method.endsWith(".precreate"))
      p.put("notify_url", db.base + "/payments/ali/notify");
    if (partner(o)) p.put("app_auth_token", req(map(c.get("tokens")), str(o, "merchant")));
    p.put("biz_content", db.write(data));
    p.put("sign", sign(c, canonical(p, false)));
    var request =
        HttpRequest.newBuilder(URI.create("https://openapi.alipay.com/gateway.do"))
            .timeout(Duration.ofSeconds(14))
            .header("Content-Type", "application/x-www-form-urlencoded;charset=utf-8")
            .POST(HttpRequest.BodyPublishers.ofString(canonical(p, true)))
            .build();
    String raw = client.send(request, HttpResponse.BodyHandlers.ofString(UTF_8)).body();
    var outer = db.read(raw);
    String name = method.replace('.', '_') + "_response";
    int begin = raw.indexOf('{', raw.indexOf('"' + name + '"') + name.length() + 2),
        end = raw.lastIndexOf(",\"sign\"");
    check(
        outer.containsKey(name)
            && begin > 0
            && end > begin
            && verify(c, raw.substring(begin, end), req(outer, "sign")),
        "支付宝响应验签失败");
    var res = map(outer.get(name));
    check(
        "10000".equals(res.get("code")), "支付宝 " + str(res, "sub_code") + " " + str(res, "sub_msg"));
    return res;
  }

  static String yuan(long fen) {
    return BigDecimal.valueOf(fen, 2).toPlainString();
  }

  static long fen(String yuan) {
    return new BigDecimal(yuan).movePointRight(2).longValueExact();
  }

  Map<String, Object> create(Map<String, Object> o, String payer) {
    String order = str(o, "id");
    boolean fixed = "FIXED".equals(o.get("scene")), wx = "WX".equals(o.get("channel"));
    var type = wx ? (fixed ? WX_PUB : WX_NATIVE) : (fixed ? ALIPAY_LITE : ALIPAY_QR);
    if (db.demo)
      return Map.of("code", type.getCode(), "qr", "pixdol-demo://pay/" + order, "simulation", true);
    try {
      var c = cfg(str(o, "channel"), partner(o));
      String app = req(c, "appId");
      if (fixed) check(!payer.isBlank(), "固定码需要付款用户标识");
      Map<String, Object> b = new LinkedHashMap<>();
      b.put("out_trade_no", order);
      if (wx) {
        String prefix = partner(o) ? "sp_" : "";
        b.put(prefix + "appid", app);
        b.put(prefix + "mchid", req(c, "mchId"));
        if (partner(o)) b.put("sub_mchid", req(o, "merchant"));
        b.put("description", "PixDol 拼豆板单次使用");
        b.put("notify_url", db.base + "/payments/wx/notify");
        b.put("amount", Map.of("total", o.get("amount"), "currency", "CNY"));
        b.put("settle_info", Map.of("profit_sharing", true));
        if (fixed) b.put("payer", Map.of(prefix + "openid", payer));
        var res =
            wx(
                o,
                "/v3/pay/"
                    + (partner(o) ? "partner/" : "")
                    + "transactions/"
                    + (fixed ? "jsapi" : "native"),
                b);
        if (!fixed) return Map.of("qr", req(res, "code_url"));
        String ts = "" + db.now() / 1000, nonce = id(), pkg = "prepay_id=" + req(res, "prepay_id");
        return Map.of(
            "appId",
            app,
            "timeStamp",
            ts,
            "nonceStr",
            nonce,
            "package",
            pkg,
            "signType",
            "RSA",
            "paySign",
            sign(c, app + "\n" + ts + "\n" + nonce + "\n" + pkg + "\n"));
      }
      b.put("subject", "PixDol 拼豆板单次使用");
      b.put("total_amount", yuan(num(o, "amount")));
      b.put("seller_id", req(o, "merchant"));
      b.put("extend_params", Map.of("royalty_freeze", "true"));
      if (fixed) b.put("buyer_open_id", payer);
      var res = ali(o, fixed ? "alipay.trade.create" : "alipay.trade.precreate", b);
      return fixed ? Map.of("tradeNO", req(res, "trade_no")) : Map.of("qr", req(res, "qr_code"));
    } catch (Exception e) {
      throw new IllegalArgumentException("渠道下单失败 " + shortMsg(e));
    }
  }

  Payment wxPayment(Map<String, Object> t, Map<String, Object> c) {
    if (!"SUCCESS".equals(t.get("trade_state"))) return null;
    boolean sub = t.containsKey("sub_mchid");
    check(
        req(c, "appId").equals(t.get(sub ? "sp_appid" : "appid"))
            && req(c, "mchId").equals(t.get(sub ? "sp_mchid" : "mchid")),
        "微信商户信息不符");
    var amount = map(t.get("amount"));
    check("CNY".equals(amount.get("currency")), "币种错误");
    return new Payment(
        req(t, "out_trade_no"),
        req(t, "transaction_id"),
        num(amount, "total"),
        req(t, sub ? "sub_mchid" : "mchid"),
        OffsetDateTime.parse(req(t, "success_time")).toInstant().toEpochMilli());
  }

  Payment verifyWx(HttpHeaders headers, String body) {
    for (boolean sub : new boolean[] {false, true})
      try {
        var c = cfg("WX", sub);
        verifyWxSign(c, headers, body);
        var res = map(db.read(body).get("resource"));
        var cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(
            Cipher.DECRYPT_MODE,
            new SecretKeySpec(req(c, "apiV3Key").getBytes(UTF_8), "AES"),
            new GCMParameterSpec(128, req(res, "nonce").getBytes(UTF_8)));
        cipher.updateAAD(str(res, "associated_data").getBytes(UTF_8));
        var t =
            db.read(
                new String(
                    cipher.doFinal(Base64.getDecoder().decode(req(res, "ciphertext"))), UTF_8));
        if (sub == t.containsKey("sub_mchid")) return wxPayment(t, c);
      } catch (Exception ignored) {
      }
    throw new IllegalArgumentException("微信支付通知验签或解密失败");
  }

  Payment aliPayment(Map<String, ?> t, String merchant, String time) {
    if (!Set.of("TRADE_SUCCESS", "TRADE_FINISHED").contains(str(t, "trade_status"))) return null;
    return new Payment(
        req(t, "out_trade_no"),
        req(t, "trade_no"),
        fen(req(t, "total_amount")),
        merchant,
        LocalDateTime.parse(req(t, time), CHINA)
            .atZone(db.clock.getZone())
            .toInstant()
            .toEpochMilli());
  }

  Payment verifyAli(Map<String, String> params) {
    var p = new TreeMap<>(params);
    String signature = p.remove("sign");
    p.remove("sign_type");
    var o = db.one("select * from pd_order where id=? and channel='ALI'", req(p, "out_trade_no"));
    var c = cfg("ALI", partner(o));
    try {
      check(
          req(c, "appId").equals(p.get("app_id")) && verify(c, canonical(p, false), signature),
          "签名错误");
    } catch (Exception e) {
      throw new IllegalArgumentException("支付宝通知验签失败");
    }
    return aliPayment(p, req(p, "seller_id"), "gmt_payment");
  }

  Payment query(Map<String, Object> o) throws Exception {
    if ("ALI".equals(o.get("channel"))) {
      var t = ali(o, "alipay.trade.query", Map.of("out_trade_no", o.get("id")));
      return aliPayment(t, str(o, "merchant"), "send_pay_date");
    }
    var c = cfg("WX", partner(o));
    String path =
        "/v3/pay/"
            + (partner(o) ? "partner/" : "")
            + "transactions/out-trade-no/"
            + o.get("id")
            + "?"
            + (partner(o)
                ? "sp_mchid=" + req(c, "mchId") + "&sub_mchid=" + o.get("merchant")
                : "mchid=" + req(c, "mchId"));
    return wxPayment(wx(o, path, null), c);
  }

  Map<String, Long> receivers(Map<String, Object> o) {
    var result = new LinkedHashMap<String, Long>();
    for (String side : List.of(partner(o) ? "hq" : "shop", "agent")) {
      long amt = num(o, side + "_amt");
      if (amt > 0) result.merge(req(o, side + "_acc"), amt, Long::sum);
    }
    return result;
  }

  String execute(Map<String, Object> o, String kind, long tries) throws Exception {
    String order = str(o, "id"), trade = str(o, "trade_no");
    if (db.demo) return "SIM-" + kind + "-" + order;
    boolean split = kind.equals("SPLIT"), settled = "SETTLED".equals(o.get("settlement"));
    var targets = split || settled ? receivers(o) : Map.<String, Long>of();
    if ("ALI".equals(o.get("channel"))) {
      Map<String, Object> b = new LinkedHashMap<>();
      b.put("trade_no", trade);
      b.put("out_request_no", order);
      if (split) {
        b.put(
            "royalty_parameters",
            targets.entrySet().stream()
                .map(
                    e ->
                        Map.of(
                            "trans_in_type",
                            "userId",
                            "trans_in",
                            e.getKey(),
                            "amount",
                            yuan(e.getValue()),
                            "royalty_type",
                            "transfer"))
                .toList());
        b.put("extend_params", Map.of("royalty_finish", "true"));
        b.put("royalty_mode", "sync");
        var res = ali(o, "alipay.trade.order.settle", b);
        return req(res, "settle_no");
      }
      b.put("refund_amount", yuan(num(o, "amount")));
      if (settled)
        b.put(
            "refund_royalty_parameters",
            targets.entrySet().stream()
                .map(
                    e ->
                        Map.of(
                            "trans_out_type",
                            "userId",
                            "trans_out",
                            e.getKey(),
                            "amount",
                            yuan(e.getValue()),
                            "royalty_type",
                            "transfer"))
                .toList());
      var res = ali(o, "alipay.trade.refund", b);
      check(fen(req(res, "refund_fee")) == num(o, "amount"), "退款金额待核对");
      return req(res, "trade_no");
    }
    var c = cfg("WX", partner(o));
    String sub = partner(o) ? "sub_mchid=" + o.get("merchant") : "";
    var b = new LinkedHashMap<String, Object>();
    if (partner(o)) b.put("sub_mchid", o.get("merchant"));
    if (split) {
      b.put("out_order_no", order);
      b.put("transaction_id", trade);
      if (targets.isEmpty()) {
        b.put("description", "本单无外部分账");
        return req(wx(o, "/v3/profitsharing/orders/unfreeze", b), "order_id");
      }
      b.put("appid", req(c, "appId"));
      b.put("unfreeze_unsplit", true);
      b.put(
          "receivers",
          targets.entrySet().stream()
              .map(
                  e ->
                      Map.of(
                          "type",
                          "MERCHANT_ID",
                          "account",
                          e.getKey(),
                          "amount",
                          e.getValue(),
                          "description",
                          "拼豆板分润"))
              .toList());
      if (tries == 0) wx(o, "/v3/profitsharing/orders", b);
      Map<String, Object> res;
      try {
        res =
            wx(
                o,
                "/v3/profitsharing/orders/"
                    + order
                    + "?transaction_id="
                    + trade
                    + (sub.isEmpty() ? "" : "&" + sub),
                null);
      } catch (IllegalArgumentException e) {
        if (tries > 0 && e.getMessage().contains("ORDER_NOT_EXIST"))
          wx(o, "/v3/profitsharing/orders", b);
        throw e;
      }
      check("FINISHED".equals(res.get("state")), "微信分账确认中");
      var confirmed = new HashMap<String, Long>();
      for (var item : (List<?>) res.get("receivers")) {
        var v = map(item);
        check("SUCCESS".equals(v.get("result")), "接收方分账异常，请核对");
        confirmed.put(req(v, "account"), num(v, "amount"));
      }
      check(confirmed.equals(targets), "分账接收金额不一致");
      return req(res, "order_id");
    }
    int index = 0;
    for (var t : targets.entrySet()) {
      String ref = order + (++index);
      var r = new LinkedHashMap<>(b);
      r.put("out_order_no", order);
      r.put("out_return_no", ref);
      r.put("return_mchid", t.getKey());
      r.put("amount", t.getValue());
      r.put("description", "原单退款");
      var result = wx(o, "/v3/profitsharing/return-orders", r);
      check("SUCCESS".equals(result.get("result")), "分账回退待确认");
    }
    b.put("out_refund_no", order);
    b.put("transaction_id", trade);
    b.put("amount", Map.of("refund", o.get("amount"), "total", o.get("amount"), "currency", "CNY"));
    Map<String, Object> res;
    if (tries == 0) res = wx(o, "/v3/refund/domestic/refunds", b);
    else
      try {
        res =
            wx(o, "/v3/refund/domestic/refunds/" + order + (sub.isEmpty() ? "" : "?" + sub), null);
      } catch (IllegalArgumentException e) {
        if (!e.getMessage().contains("RESOURCE_NOT_EXISTS")) throw e;
        res = wx(o, "/v3/refund/domestic/refunds", b);
      }
    check("SUCCESS".equals(res.get("status")), "退款状态 " + str(res, "status"));
    return req(res, "refund_id");
  }
}
