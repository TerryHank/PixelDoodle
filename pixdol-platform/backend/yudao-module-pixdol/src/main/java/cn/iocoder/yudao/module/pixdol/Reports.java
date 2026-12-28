package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;
import static cn.iocoder.yudao.module.pixdol.Statistics.*;

import jakarta.servlet.http.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import java.util.function.Supplier;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/admin-api/pixdol")
class Reports {
  final Db db;
  final Access access;
  final Statistics stats;
  private final Map<ReportKey, Snapshot> snapshots =
      Collections.synchronizedMap(new LinkedHashMap<>(32, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<ReportKey, Snapshot> entry) {
          return size() > 32;
        }
      });

  private record ReportKey(long revision, Map<String, String> filters) {}

  private record Snapshot(Map<String, Object> data,
                          Supplier<List<Map<String, Object>>> refresh,
                          Monitoring monitoring,
                          String ledgerTag,
                          ResponseEntity<byte[]> response) {}

  Reports(Db db, Access access, Statistics stats) {
    this.db = db;
    this.access = access;
    this.stats = stats;
  }

  static final String COLUMNS =
      "o.id,o.store_id,s.name"
          + " store_name,o.device_id,o.channel,o.scene,o.stage,o.amount,o.fee,o.collector,o.hq_amt,o.shop_amt,o.agent_amt,o.agent_id,o.rule_id,o.hq_bp,o.shop_bp,o.agent_bp,o.created,o.paid_at,o.started,o.ended,o.deadline,o.refunded,o.trade_no,o.settlement,o.settle_ref,o.reason";
  static final String JOIN = " from pd_order o join pd_store s on o.store_id=s.id ";

  private record Query(String sql, Object[] arguments) {}

  private Query select(Principal p, Map<String, String> q, String mode) {
    String s = p.scope(q.get("store"));
    StringBuilder where = new StringBuilder(" where (?='' or o.store_id=?)");
    List<Object> args = new ArrayList<>(List.of(s, s));
    Map.of(
            "device",
            "device_id",
            "agent",
            "agent_id",
            "channel",
            "channel",
            "stage",
            "stage",
            "order",
            "id",
            "settlement",
            "settlement")
        .forEach(
            (k, v) -> {
              if (!str(q, k).isBlank()) {
                where.append(" and o.").append(v).append("=?");
                args.add(q.get(k));
              }
            });
    String time = mode.equals("orders") ? "o.created" : "l.at_ms";
    if (q.containsKey("from")) {
      where.append(" and ").append(time).append(">=?");
      args.add(day(q.get("from")));
    }
    if (q.containsKey("to")) {
      where.append(" and ").append(time).append("<?");
      args.add(day(q.get("to")) + DAY);
    }
    String fields =
        switch (mode) {
          case "ledger" ->
              "l.*,s.name"
                  + " store_name,o.device_id,o.channel,o.collector,o.agent_id,o.trade_no,o.settlement";
          case "summary" ->
              "l.id,l.order_id,l.store_id,l.kind,l.total,l.hq,l.shop,l.agent,l.fee,l.at_ms,"
                  + "s.name store_name,o.device_id,o.channel,o.collector,o.settlement";
          default -> COLUMNS;
        };
    String join = JOIN + (mode.equals("orders") ? "" : " join pd_ledger l on o.id=l.order_id ");
    return new Query(
        "select " + fields + join + where + " order by " + time + " desc", args.toArray());
  }

  List<Map<String, Object>> rows(Principal p, Map<String, String> q, String mode) {
    Query query = select(p, q, mode);
    var out = db.list(query.sql(), query.arguments());
    if (!p.hq())
      for (var row : out) {
        row.remove("agent_id");
        row.remove("settle_ref");
      }
    return out;
  }

  @GetMapping("/orders")
  Object orders(HttpServletRequest r, @RequestParam Map<String, String> q) {
    return rows(access.auth(r), q, "orders");
  }

  @GetMapping("/finance")
  Object finance(HttpServletRequest r, @RequestParam Map<String, String> q) {
    return rows(access.auth(r), q, "ledger");
  }

  @GetMapping("/orders/{id}")
  Object detail(HttpServletRequest r, @PathVariable String id) {
    var p = access.auth(r);
    var rows = rows(p, Map.of("order", id), "orders");
    check(!rows.isEmpty(), "订单不存在");
    var o = rows.get(0);
    return Map.of(
        "order",
        o,
        "events",
        db.list(
            "select kind,info,actor,at_ms from pd_event where store_id=? and object_id=? order by"
                + " id",
            o.get("store_id"),
            id),
        "jobs",
        db.list("select kind,attempts,due,done,last_error from pd_job where order_id=?", id));
  }

  @GetMapping("/reports")
  Object summary(HttpServletRequest r, @RequestParam Map<String, String> q) {
    var p = access.auth(r);
    String s = p.scope(q.get("store"));
    long start = day(q.getOrDefault("from", date(db.now() - 6 * DAY))),
        end = day(q.getOrDefault("to", date(db.now()))) + DAY;
    check(end > start, "日期区间错误");
    var scoped = new HashMap<>(q);
    scoped.put("from", date(start));
    scoped.put("to", date(end - DAY));
    scoped.put("store", s);
    var key = new ReportKey(db.reportRevision.get(), Map.copyOf(scoped));
    var snapshot = snapshots.get(key);
    long revision = db.deviceRevision.get();
    long now = db.now();
    var monitoring = snapshot == null ? null : snapshot.monitoring();
    if (monitoring == null || !monitoring.valid(revision, now)) {
      monitoring = monitor(s, start, end, revision, now);
    }

    Map<String, Object> result;
    Supplier<List<Map<String, Object>>> refresh;
    if (snapshot == null) {
      var usage = stats.usage(s, start, end);
      result = summarize(p, scoped, usage);
      refresh = usage.refresh();
    } else {
      refresh = snapshot.refresh();
      var daily = refresh == null ? null : refresh.get();
      var previous = snapshot.data();
      if ((daily == null || daily.equals(previous.get("usage")))
          && monitoring.health().equals(previous.get("health"))
          && monitoring.faults().equals(previous.get("faults"))) {
        if (monitoring != snapshot.monitoring()) {
          snapshots.put(key, new Snapshot(previous, refresh, monitoring,
              snapshot.ledgerTag(), snapshot.response()));
        }
        return snapshot.response();
      }
      result = new LinkedHashMap<>(previous);
      if (daily != null) result.put("usage", daily);
    }
    result.put("health", monitoring.health());
    result.put("faults", monitoring.faults());
    byte[] json = db.write(result).getBytes(StandardCharsets.UTF_8);
    String etag = hash(json);
    // Keep financial charts stable when only device state or elapsed time changed.
    String ledgerTag = snapshot == null ? etag : snapshot.ledgerTag();
    var response = ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
        .header("Cache-Control", "private, no-cache")
        .header("X-PixDol-Ledger", ledgerTag).eTag(etag).body(json);
    if (db.reportRevision.get() == key.revision()) {
      snapshots.put(key, new Snapshot(result, refresh, monitoring, ledgerTag, response));
    }
    return response;
  }

  private record Monitoring(long revision, long checked, long expires,
                            Map<String, Object> health, List<Map<String, Object>> faults) {
    boolean valid(long current, long now) {
      return current == revision && now >= checked && now <= expires;
    }
  }

  private Monitoring monitor(String store, long start, long end, long revision, long now) {
    long timeout = db.heartbeat * 1000L;
    long cutoff = now - timeout;
    var health = db.one(
        "select count(*) devices,coalesce(sum(case when last_seen>=? then 1 else 0 end),0)"
            + " online,coalesce(sum(case when fault is not null then 1 else 0 end),0) faults,"
            + " min(case when last_seen>=? then last_seen end) oldest"
            + " from pd_device where (?='' or store_id=?)",
        cutoff, cutoff, store, store);
    Number oldest = (Number) health.remove("oldest");
    long expires = oldest == null ? Long.MAX_VALUE : oldest.longValue() + timeout;
    var faults = db.list(
        "select object_id,count(*) incidents from pd_alert where (?='' or store_id=?) and kind"
            + " in ('FAULT','OFFLINE') and created>=? and created<? group by object_id order by"
            + " incidents desc",
        store, store, start, end);
    return new Monitoring(revision, now, expires, health, faults);
  }

  private Map<String, Object> summarize(Principal p, Map<String, String> filters, Usage usage) {
    boolean dashboard = "1".equals(filters.get("dashboard"));
    LedgerSummary ledger = new LedgerSummary(usage.daily(), dashboard);
    Query query = select(p, filters, "summary");
    db.sql.query(query.sql(), ledger, query.arguments());
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("total", ledger.total);
    result.put("usage", usage.daily());
    result.put("trend", ledger.trend);
    result.put("stores", ledger.stores);
    result.put("devices", ledger.devices);
    if (dashboard) {
      result.put("recent", ledger.recent);
      result.put("channels", ledger.channels);
      result.put("entries", ledger.entries);
    }
    return result;
  }

  private record Entry(long id, long at_ms, long total, String kind) {}

  /**
   * One result-set pass, scoped identically to the ledger. Only a single active day needs
   * individual points for the V2 per-transaction chart.
   */
  private static final class LedgerSummary implements RowCallbackHandler {
    private final Map<String, Long> total = new LinkedHashMap<>();
    private final Map<String, Long> stores = new LinkedHashMap<>();
    private final Map<String, Long> devices = new LinkedHashMap<>();
    private final Map<String, Map<String, Long>> trend = new TreeMap<>();
    private final List<Map<String, Object>> recent = new ArrayList<>(5);
    private final Map<String, Long> channels = new HashMap<>();
    private final boolean dashboard;
    private List<Entry> entries = new ArrayList<>();
    private String firstDay;
    private String currentDay;
    private long dayStart;

    LedgerSummary(List<Map<String, Object>> usage, boolean dashboard) {
      this.dashboard = dashboard;
      for (var u : usage) trend.put(str(u, "day"), new HashMap<>());
    }

    @Override
    public void processRow(ResultSet row) throws SQLException {
      long amount = row.getLong("total");
      long at = row.getLong("at_ms");
      // The query is ordered by time. Convert to a Shanghai date once per day.
      if (currentDay == null || at < dayStart) {
        dayStart = day(at);
        currentDay = date(at);
      }
      String day = currentDay;
      String collector = row.getString("collector");
      long fee = row.getLong("fee");
      total.merge(amount > 0 ? "paid" : "refund", Math.abs(amount), Long::sum);
      total.merge("orders", amount > 0 ? 1L : 0L, Long::sum);
      total.merge("net", amount, Long::sum);
      var daily = trend.get(day);
      daily.merge("amount", amount, Long::sum);
      daily.merge("orders", amount > 0 ? 1L : 0L, Long::sum);
      total.merge("shop", row.getLong("shop") - ("STORE".equals(collector) ? fee : 0), Long::sum);
      total.merge("hq", row.getLong("hq") - ("HQ".equals(collector) ? fee : 0), Long::sum);
      total.merge("fee", fee, Long::sum);
      total.merge("agent", row.getLong("agent"), Long::sum);
      String name = row.getString("store_name");
      String device = row.getString("device_id");
      String settlement = row.getString("settlement");
      stores.merge(name + " · " + row.getString("store_id").substring(0, 6), amount, Long::sum);
      devices.merge(device, amount, Long::sum);
      total.merge(settlement, amount, Long::sum);
      if (!dashboard) return;

      String channel = row.getString("channel");
      String kind = row.getString("kind");
      if ("PAY".equals(kind)) channels.merge(channel, 1L, Long::sum);
      if (recent.size() < 5) {
        recent.add(
            Map.of(
                "id",
                row.getLong("id"),
                "order_id",
                row.getString("order_id"),
                "store_name",
                name,
                "device_id",
                device,
                "channel",
                channel,
                "at_ms",
                at,
                "total",
                amount,
                "settlement",
                settlement));
      }
      if (firstDay == null) firstDay = day;
      if (day.equals(firstDay)) {
        entries.add(new Entry(row.getLong("id"), at, amount, kind));
      } else if (!entries.isEmpty()) {
        // Rows arrive in descending time order. Release the first day's samples.
        entries = List.of();
      }
    }
  }

  static String safe(Object v) {
    String text = Objects.toString(v, "");
    return v instanceof String && text.matches("(?s)^[=+@\\-\\t\\r].*") ? "'" + text : text;
  }

  @GetMapping("/reports/export")
  void export(
      HttpServletRequest r, HttpServletResponse response, @RequestParam Map<String, String> q)
      throws IOException {
    var p = access.auth(r);
    var lines = rows(p, q, "orders".equals(q.get("type")) ? "orders" : "ledger");
    boolean excel = "xlsx".equals(q.get("format"));
    response.setHeader(
        "Content-Disposition",
        "attachment; filename=pixdol-" + date(db.now()) + (excel ? ".xlsx" : ".csv"));
    List<String> headers =
        lines.isEmpty() ? List.of("暂无记录") : new ArrayList<>(lines.get(0).keySet());
    List<List<Object>> cells = new ArrayList<>();
    cells.add(new ArrayList<>(headers));
    for (var row : lines) cells.add(headers.stream().map(row::get).toList());
    if (excel) {
      response.setContentType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      try (var book = new XSSFWorkbook()) {
        var sheet = book.createSheet("PixDol 金额单位分");
        sheet.createFreezePane(0, 1);
        sheet.setDefaultColumnWidth(22);
        for (var values : cells) {
          var row = sheet.createRow(sheet.getPhysicalNumberOfRows());
          int j = 0;
          for (var v : values) {
            var cell = row.createCell(j++);
            if (v instanceof Number n) cell.setCellValue(n.doubleValue());
            else cell.setCellValue(Objects.toString(v, ""));
          }
        }
        book.write(response.getOutputStream());
      }
    } else {
      response.setContentType("text/csv;charset=UTF-8");
      var w =
          new PrintWriter(
              new OutputStreamWriter(response.getOutputStream(), StandardCharsets.UTF_8));
      w.print('\ufeff');
      for (var values : cells)
        w.println(
            values.stream()
                .map(v -> "\"" + safe(v).replace("\"", "\"\"") + "\"")
                .collect(java.util.stream.Collectors.joining(",")));
      w.flush();
    }
  }
}
