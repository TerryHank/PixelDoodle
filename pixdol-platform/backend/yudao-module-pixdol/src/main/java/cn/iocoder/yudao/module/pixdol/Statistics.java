package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;

import java.time.*;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
class Statistics {
  static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
  static final long DAY = 86400000L;
  final Db db;

  Statistics(Db db) {
    this.db = db;
  }

  static long day(long t) {
    return Instant.ofEpochMilli(t)
        .atZone(ZONE)
        .toLocalDate()
        .atStartOfDay(ZONE)
        .toInstant()
        .toEpochMilli();
  }

  static long day(String iso) {
    return LocalDate.parse(iso).atStartOfDay(ZONE).toInstant().toEpochMilli();
  }

  static String date(long t) {
    return Instant.ofEpochMilli(t).atZone(ZONE).toLocalDate().toString();
  }

  static double round(double n) {
    return Math.round(n * 100.0) / 100.0;
  }

  record Usage(
      List<Map<String, Object>> daily, Map<String, Long> minutes, Map<String, Integer> counts,
      Supplier<List<Map<String, Object>>> refresh) {}

  private record DeviceWindow(String id, long bound, Long revoked, long capacity) {}

  private record Visit(String device, long start, Long end) {}

  Usage usage(String store, long start, long end) {
    return usage(store, start, end, false);
  }

  private Usage usage(String store, long start, long end, boolean rankByActiveDays) {
    var devices =
        db.sql.query(
            "select d.id,d.bound_at,d.revoked_at,s.minutes_day from pd_device d"
                + " join pd_store s on d.store_id=s.id where (?='' or d.store_id=?)"
                + " and bound_at<? and (revoked_at is null or revoked_at>?)",
            (rs, row) ->
                new DeviceWindow(
                    rs.getString(1),
                    rs.getLong(2),
                    rs.getObject(3, Long.class),
                    rs.getLong(4) * 60_000L),
            store,
            store,
            end,
            start);
    var orders =
        db.sql.query(
            "select device_id,started,ended from pd_order where (?='' or store_id=?) and started<?"
                + " and (ended is null or ended>?) and refunded is null",
            (rs, row) -> new Visit(rs.getString(1), rs.getLong(2), rs.getObject(3, Long.class)),
            store,
            store,
            end,
            start);

    // A running session can outlive a revoked device. Preserve its utilisation even
    // if the device no longer contributes to the available count in this window.
    Map<String, Integer> slots = new LinkedHashMap<>();
    for (var device : devices) slots.put(device.id(), slots.size());
    long snapshot = db.now();
    List<Integer> openEnds = new ArrayList<>();
    long[] visits = new long[orders.size() * 3];
    int cursor = 0;
    for (var order : orders) {
      if (order.end() == null) openEnds.add(cursor + 2);
      visits[cursor++] = slots.computeIfAbsent(order.device(), ignored -> slots.size());
      visits[cursor++] = order.start();
      visits[cursor++] = order.end() == null ? snapshot : order.end();
    }
    long[] availability = new long[slots.size() * 3];
    cursor = 0;
    for (var device : devices) {
      availability[cursor++] = device.bound();
      availability[cursor++] = device.revoked() == null ? Long.MAX_VALUE : device.revoked();
      availability[cursor++] = device.capacity();
    }
    for (; cursor < availability.length; cursor += 3) availability[cursor] = Long.MAX_VALUE;

    long[] days = new long[Math.toIntExact(Math.max(0, (end - start + DAY - 1) / DAY))];
    for (int i = 0; i < days.length; i++) days[i] = start + i * DAY;
    long[] values = UsageEngine.aggregate(days, availability, visits);
    var daily = dailyRows(days, values);
    // Only today's elapsed milliseconds change until the next day or order event.
    Supplier<List<Map<String, Object>>> refresh = null;
    if (!openEnds.isEmpty() && snapshot < end) {
      int today = (int) Math.floorDiv(snapshot - start, DAY);
      boolean sameDay = today >= 0 && snapshot > days[today]
          && openEnds.stream().allMatch(offset -> visits[offset - 1] <= snapshot);
      refresh = () -> {
        long now = db.now();
        if (sameDay && now >= snapshot && now < days[today] + DAY) {
          long elapsed = (now - snapshot) * openEnds.size();
          var row = dailyRow(days[today], values, today * 4, elapsed);
          if (row.equals(daily.get(today))) return daily;
          var current = new ArrayList<>(daily);
          current.set(today, row);
          return current;
        }
        // Crossing midnight can change distinct-device counts. Reuse the full kernel.
        long[] current = visits.clone();
        for (int offset : openEnds) current[offset] = now;
        return dailyRows(days, UsageEngine.aggregate(days, availability, current));
      };
    }
    Map<String, Long> duration = new HashMap<>();
    Map<String, Integer> counts = new HashMap<>();
    for (var slot : slots.entrySet()) {
      int index = days.length * 4 + slot.getValue() * 2;
      if (values[index + 1] == 0) continue;
      duration.put(slot.getKey(), values[index]);
      counts.put(slot.getKey(), (int) values[index + 1]);
    }
    if (rankByActiveDays) {
      // Rank by distinct operating dates, even for several sessions on the same board.
      Map<String, BitSet> activeDays = new HashMap<>();
      for (var order : orders) {
        long until = order.end() == null ? snapshot : order.end();
        if (until < order.start() || order.start() >= end || until <= start && order.start() < start) continue;
        long last = until == order.start() ? until : until - 1;
        int firstDay = (int) ((Math.max(start, order.start()) - start) / DAY);
        int lastDay = (int) ((Math.min(end - 1, last) - start) / DAY);
        activeDays.computeIfAbsent(order.device(), ignored -> new BitSet()).set(firstDay, lastDay + 1);
      }
      counts.clear();
      activeDays.forEach((device, dates) -> counts.put(device, dates.cardinality()));
    }
    return new Usage(daily, duration, counts, refresh);
  }

  private static List<Map<String, Object>> dailyRows(long[] days, long[] values) {
    List<Map<String, Object>> daily = new ArrayList<>(days.length);
    for (int i = 0; i < days.length; i++) {
      daily.add(dailyRow(days[i], values, i * 4, 0));
    }
    return daily;
  }

  private static Map<String, Object> dailyRow(long day, long[] values, int index, long elapsed) {
    int total = (int) values[index];
    long operating = values[index + 1];
    int usedDevices = (int) values[index + 2];
    long used = values[index + 3] + elapsed;
    return Map.of(
        "day", date(day), "devices", total, "used", usedDevices,
        "minutes", round(used / 60000.0),
        "countRate", total == 0 ? 0 : round(100.0 * usedDevices / total),
        "timeRate", operating == 0 ? 0 : round(100.0 * used / operating));
  }

  Map<String, Object> assess(Map<String, Object> store) {
    String s = str(store, "id");
    long days = num(store, "period_days"), periods = num(store, "periods"), end = day(db.now());
    if (days == 0 || periods == 0) return Map.of("eligible", false, "reason", "总部尚未设置考核规则");
    long from = day(num(store, "assess_from"));
    if ((end - from) / DAY / days < periods) return Map.of("eligible", false, "reason", "完整考核周期不足");
    long start = end - days * periods * DAY;
    boolean count = "COUNT".equals(store.get("metric"));
    Usage data = usage(s, start, end, count);
    List<Double> rates = new ArrayList<>();
    boolean low = true;
    for (int i = 0; i < periods; i++) {
      var avg =
          data.daily.subList((int) (i * days), (int) ((i + 1) * days)).stream()
              .filter(d -> num(d, "devices") > 0)
              .mapToDouble(d -> ((Number) d.get(count ? "countRate" : "timeRate")).doubleValue())
              .average();
      if (avg.isEmpty() || avg.getAsDouble() * 100 >= num(store, "threshold_bp")) low = false;
      rates.add(round(avg.orElse(0)));
    }
    var eligible =
        db.list(
            "select id,deposit from pd_device where store_id=? and authority='ENABLED' order by id",
            s);
    eligible.sort(
        Comparator.comparingLong(
            d ->
                count
                    ? data.counts.getOrDefault(str(d, "id"), 0).longValue()
                    : data.minutes.getOrDefault(str(d, "id"), 0L)));
    var selection = eligible.subList(0, eligible.size() / 2);
    List<String> ids = selection.stream().map(d -> str(d, "id")).toList();
    long deposit = selection.stream().mapToLong(d -> num(d, "deposit")).sum();
    String key = start + "-" + end + "-" + store.get("policy_version");
    return Map.of(
        "eligible",
        low && !ids.isEmpty(),
        "reason",
        !low ? "考核达标或无有效营业数据" : ids.isEmpty() ? "向下取整后为 0 台" : "连续周期未达标",
        "rates",
        rates,
        "devices",
        ids,
        "deposit",
        deposit,
        "assessment",
        key,
        "preview",
        hash(s + key + ids + deposit));
  }

  @Scheduled(fixedDelay = 300000)
  void checkStores() {
    for (var s :
        db.list("select * from pd_store where state='ACTIVE' and period_days is not null")) {
      String id = str(s, "id");
      if (Boolean.TRUE.equals(assess(s).get("eligible")))
        db.alert(id, id, "LOW_USAGE", "门店连续考核周期未达标，请查看撤回预览");
      else db.clear(id, id, "LOW_USAGE");
    }
  }
}
