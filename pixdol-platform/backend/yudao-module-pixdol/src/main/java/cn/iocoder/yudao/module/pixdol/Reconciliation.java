package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;

import com.baomidou.mybatisplus.annotation.*;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import org.apache.ibatis.annotations.Mapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@TableName("pd_order")
class PayRecord {
  @TableId public String id;
  public String storeId;
  public String tradeNo;
  public String channel;
  public Integer amount;
  public Integer fee;
  public Long paidAt;
}

@Mapper
interface PayRecords extends BaseMapper<PayRecord> {}

/**
 * Normalized channel statement. Only signed/verified upstream statements belong in this directory.
 */
@Service
class Reconciliation {
  final Db db;
  final PayRecords records;
  final StringRedisTemplate redis;

  @Value("${BILL_INBOX:}")
  String directory;

  @Value("${REDIS_ENABLED:false}")
  boolean enabled;

  Reconciliation(Db db, PayRecords records, StringRedisTemplate redis) {
    this.db = db;
    this.records = records;
    this.redis = redis;
  }

  @Scheduled(fixedDelay = 60000)
  void reconcile() throws Exception {
    if (directory.isBlank() || !Files.isDirectory(Path.of(directory))) return;
    try (var files = Files.newDirectoryStream(Path.of(directory), "*.csv")) {
      for (Path file : files) {
        List<String> lines = Files.readAllLines(file);
        if (lines.isEmpty()
            || !lines.get(0).replace("\ufeff", "").equals("channel,order_id,trade_no,amount,fee")) {
          db.alert("HQ", "statement", "RECONCILE", "渠道对账文件表头有误");
          continue;
        }
        boolean done = true;
        for (String line : lines.subList(1, lines.size())) {
          if (line.isBlank()) continue;
          try {
            apply(line);
          } catch (RuntimeException ex) {
            done = false;
            db.alert("HQ", hash(line).substring(0, 16), "RECONCILE", "对账差异 " + shortMsg(ex));
          }
        }
        if (done) Files.move(file, file.resolveSibling(file.getFileName() + ".done." + db.now()));
      }
    }
  }

  void apply(String line) {
    String[] v = line.split(",", -1);
    check(v.length == 5, "渠道账单字段错误");
    db.atomic(
        () -> {
          db.one("select id from pd_order where id=? for update", v[1]);
          PayRecord order = records.selectById(v[1]);
          int fee = Integer.parseInt(v[4]);
          check(
              order.paidAt != null
                  && order.channel.equals(v[0])
                  && order.tradeNo.equals(v[2])
                  && order.amount == Integer.parseInt(v[3])
                  && fee >= 0
                  && fee <= order.amount,
              "账单不匹配 " + v[1]);
          if (!Objects.equals(order.fee, fee)) {
            db.run("update pd_order set fee=? where id=?", fee, v[1]);
            db.run(
                "update pd_ledger set fee=case when kind='PAY' then ? else ? end where order_id=?",
                fee,
                -fee,
                v[1]);
            db.audit(order.storeId, v[1], "RECONCILED", "手续费 " + fee + " 分", "statement");
          }
          db.clear("HQ", hash(line).substring(0, 16), "RECONCILE");
          return true;
        });
  }

  @Scheduled(fixedDelay = 5000)
  void publish() {
    if (!enabled) return;
    try {
      for (var d :
          db.list(
              "select store_id,id,authority,reported,last_seen,revision from pd_device where"
                  + " last_seen>?",
              db.now() - db.heartbeat * 1000L)) {
        String key = "pixdol:" + d.get("store_id") + ":device:" + d.get("id");
        String value = db.write(d);
        if (!value.equals(redis.opsForValue().get(key))) {
          redis.opsForValue().set(key, value, Duration.ofSeconds(db.heartbeat));
          redis.convertAndSend("pixdol:" + d.get("store_id") + ":status", value);
        }
      }
      db.clear("HQ", "cache", "REDIS");
    } catch (Exception e) {
      db.alert("HQ", "cache", "REDIS", "状态缓存不可用，已保留数据库记录");
    }
  }
}
