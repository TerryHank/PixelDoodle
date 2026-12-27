package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;

@Configuration
@EnableWebSocket
class Live extends TextWebSocketHandler implements WebSocketConfigurer {
  final Db db;

  Live(Db db) {
    this.db = db;
  }

  final Map<WebSocketSession, String> clients = new ConcurrentHashMap<>();

  public void registerWebSocketHandlers(WebSocketHandlerRegistry r) {
    r.addHandler(this, "/ws/pixdol");
  }

  protected void handleTextMessage(WebSocketSession s, TextMessage m) {
    clients.put(s, hash(m.getPayload()));
  }

  public void afterConnectionClosed(WebSocketSession s, CloseStatus c) {
    clients.remove(s);
  }

  @Scheduled(fixedDelay = 2000)
  void push() {
    var updates = new HashMap<String, TextMessage>();
    clients.forEach(
        (s, t) -> {
          try {
            var session =
                db.maybe(
                    "select store_id from pd_session where token=? and expires>?", t, db.now());
            if (session == null) {
              s.close();
              clients.remove(s);
              return;
            }
            String store = str(session, "store_id");
            s.sendMessage(updates.computeIfAbsent(store, this::snapshot));
          } catch (Exception e) {
            clients.remove(s);
          }
        });
  }

  private TextMessage snapshot(String store) {
    var data =
                db.one(
                    """
select (select max(id) from pd_event where (?='HQ' or store_id=?)) latest,
(select count(*) from pd_alert where resolved is null and (?='HQ' or store_id=?)) warnings,
(select count(*) from pd_device where last_seen>=? and (?='HQ' or store_id=?)) online
""",
                    store,
                    store,
                    store,
                    store,
                    db.now() - db.heartbeat * 1000L,
                    store,
                    store);
    return new TextMessage(db.write(data));
  }
}
