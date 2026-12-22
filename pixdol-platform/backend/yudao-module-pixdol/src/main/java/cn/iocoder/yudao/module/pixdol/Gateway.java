package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.iot.core.enums.IotDeviceMessageMethodEnum.*;
import static cn.iocoder.yudao.module.pixdol.Db.*;
import static java.nio.charset.StandardCharsets.UTF_8;

import java.net.*;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.eclipse.paho.client.mqttv3.*;
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class Gateway {
  final Db db;
  final Devices devices;

  @Value("${MQTT_URL:}")
  String broker;

  @Value("${MQTT_USER:}")
  String user;

  @Value("${MQTT_PASSWORD:}")
  String password;

  @Value("${TD_URL:}")
  String td;

  @Value("${TD_AUTH:}")
  String tdAuth;

  final HttpClient http = HttpClient.newHttpClient();
  MqttClient client;

  Gateway(Db db, Devices devices) {
    this.db = db;
    this.devices = devices;
  }

  String topic(String serial, String method) {
    return "/sys/pixdol/" + serial + "/" + method.replace('.', '/');
  }

  void send(String topic, Object data) throws MqttException {
    client.publish(topic, db.write(data).getBytes(UTF_8), 1, false);
  }

  void receive(String topic, MqttMessage msg) {
    String serial = topic.split("/")[3];
    try {
      var b = db.read(new String(msg.getPayload(), UTF_8));
      String secret = req(b, "secret");
      b.remove("secret");
      var result = devices.event(serial, secret, b);
      result = new HashMap<>(result);
      result.put("requestId", str(b, "requestId"));
      send(topic + "_reply", result);
    } catch (Exception ex) {
      org.slf4j.LoggerFactory.getLogger(Gateway.class).warn("Device event rejected: {}", serial);
    }
  }

  @Scheduled(fixedDelay = 1500)
  void connect() {
    if (broker.isBlank()) return;
    try {
      if (client == null)
        client = new MqttClient(broker, "pixdol-" + id().substring(0, 12), new MemoryPersistence());
      if (!client.isConnected()) {
        MqttConnectOptions opt = new MqttConnectOptions();
        opt.setConnectionTimeout(5);
        if (!user.isBlank()) {
          opt.setUserName(user);
          opt.setPassword(password.toCharArray());
        }
        client.connect(opt);
        client.subscribe(topic("+", EVENT_POST.getMethod()), 1, this::receive);
        client.subscribe(topic("+", PROPERTY_POST.getMethod()), 1, this::receive);
        db.clear("HQ", "gateway", "MQTT");
      }
      for (var c :
          db.list(
              """
select c.* from pd_command c join pd_device d on d.id=c.device_id and d.revision=c.revision
 where c.ack_at is null and (c.expires is null or c.expires>?) and (sent_at is null or sent_at<?)
""",
              db.now(),
              db.now() - 5000)) {
        send(
            topic(str(c, "device_id"), SERVICE_INVOKE.getMethod()),
            Map.of("requestId", c.get("id"), "method", SERVICE_INVOKE.getMethod(), "params", c));
        db.run(
            "update pd_command set attempts=attempts+1,sent_at=? where id=?",
            db.now(),
            c.get("id"));
      }
    } catch (Exception e) {
      db.alert("HQ", "gateway", "MQTT", "MQTT 网关连接或投递异常");
    }
  }

  void sql(String statement) throws Exception {
    var r =
        http.send(
            HttpRequest.newBuilder(URI.create(td + "/rest/sql"))
                .timeout(Duration.ofSeconds(8))
                .header(
                    "Authorization",
                    "Basic " + Base64.getEncoder().encodeToString(tdAuth.getBytes(UTF_8)))
                .POST(HttpRequest.BodyPublishers.ofString(statement))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    check(r.statusCode() == 200 && "0".equals(str(db.read(r.body()), "code")), "时序库拒绝写入");
  }

  @Scheduled(fixedDelay = 10000)
  void archive() {
    if (td.isBlank()) return;
    try {
      sql("create database if not exists pixdol");
      sql(
          "create table if not exists pixdol.samples (ts timestamp, serial varchar(64), payload"
              + " varchar(16000))");
      var data = db.list("select * from pd_telemetry where archived is null order by id limit 200");
      for (var row : data) {
        String encoded = Base64.getEncoder().encodeToString(str(row, "payload").getBytes(UTF_8));
        String serial = str(row, "device_id");
        check(serial.matches("[A-Za-z0-9_-]+"), "设备编号错误");
        sql(
            "insert into pixdol.samples values("
                + row.get("at_ms")
                + ",'"
                + serial
                + "','"
                + encoded
                + "')");
        db.run("update pd_telemetry set archived=? where id=?", db.now(), row.get("id"));
      }
      db.clear("HQ", "gateway", "TDENGINE");
    } catch (Exception e) {
      db.alert("HQ", "gateway", "TDENGINE", "时序归档失败，原始心跳仍保留在业务库");
    }
  }
}
