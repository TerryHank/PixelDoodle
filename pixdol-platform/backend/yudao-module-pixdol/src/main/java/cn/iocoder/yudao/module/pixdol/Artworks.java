package cn.iocoder.yudao.module.pixdol;

import static cn.iocoder.yudao.module.pixdol.Db.*;

import io.minio.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/app-api/pixdol/artworks")
class Artworks {
  final Db db;
  final Path root;
  final String bucket;
  final MinioClient cloud;

  Artworks(
      Db db,
      @Value("${pixdol.assets}") String directory,
      @Value("${S3_ENDPOINT:}") String endpoint,
      @Value("${S3_BUCKET:pixdol}") String bucket,
      @Value("${S3_KEY:}") String key,
      @Value("${S3_SECRET:}") String secret) {
    this.db = db;
    this.root = Path.of(directory);
    this.bucket = bucket;
    cloud =
        endpoint.isBlank()
            ? null
            : MinioClient.builder().endpoint(endpoint).credentials(key, secret).build();
  }

  @PostMapping("/workspace/new")
  Map<String,String> workspace() {
    String id = "w-" + id(), key = id() + id();
    db.run("insert into pd_art_workspace(id,access_hash,created) values(?,?,?)",id,hash("access:" + key),db.now());
    return Map.of("order",id,"key",key);
  }

  String owner(String order, String key) {
    if (order.startsWith("w-")) {
      var workspace = db.one("select access_hash from pd_art_workspace where id=?", order);
      allow(!key.isBlank() && hash("access:" + key).equals(workspace.get("access_hash")));
      return "studio";
    }
    var o = db.one("select store_id,access_hash from pd_order where id=?", order);
    allow(!key.isBlank() && hash("access:" + key).equals(o.get("access_hash")));
    return str(o, "store_id");
  }

  String path(Map<String, Object> a) {
    return a.get("store_id") + "/" + a.get("id") + ".bin";
  }

  void store(Path dest, byte[] bytes) throws IOException {
    Files.createDirectories(dest.getParent());
    Path temp = Files.createTempFile(dest.getParent(), "save", ".part");
    Files.write(temp, bytes);
    Files.move(temp, dest, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
  }

  void sync(Map<String, Object> a) {
    String file = path(a);
    try {
      Path local = root.resolve(file);
      check(hash(Files.readAllBytes(local)).equals(a.get("checksum")), "本地文件校验失败");
      if (cloud != null)
        cloud.uploadObject(
            UploadObjectArgs.builder()
                .bucket(bucket)
                .object(file)
                .filename(local.toString())
                .build());
      else if (db.demo) store(root.resolve("demo-cloud").resolve(file), Files.readAllBytes(local));
      else throw new IOException("S3 未配置");
      db.run("update pd_art set synced=? where id=?", db.now(), a.get("id"));
      db.clear(str(a, "store_id"), str(a, "id"), "CLOUD");
    } catch (Exception e) {
      db.alert(str(a, "store_id"), str(a, "id"), "CLOUD", "云端副本未就绪，已保留本地文件，将自动重试");
    }
  }

  @PostMapping("/{work}")
  Object save(
      @PathVariable String work,
      @RequestHeader("X-Order-Key") String key,
      @RequestParam String order,
      @RequestParam String title,
      @RequestParam int progress,
      @RequestParam int baseVersion,
      @RequestParam MultipartFile file)
      throws IOException {
    String s = owner(order, key), uid = hash(order + ":" + key), id = id();
    check(progress >= 0 && progress <= 100 && work.matches("[a-zA-Z0-9_-]+"), "进度或作品编号无效");
    byte[] data = file.getBytes();
    Path dest = root.resolve(s + "/" + id + ".bin");
    store(dest, data);
    try {
      db.atomic(
          () -> {
            db.one(order.startsWith("w-")
                ? "select id from pd_art_workspace where id=? for update"
                : "select id from pd_order where id=? for update", order);
            var current =
                db.one(
                    "select coalesce(max(version_no),0) ver from pd_art where owner_hash=? and"
                        + " work_id=?",
                    uid,
                    work);
            check(num(current, "ver") == baseVersion, "版本冲突，请先读取云端版本");
            db.run(
                "insert into pd_art values(?,?,?,?,?,?,?,?,?,null)",
                id,
                s,
                uid,
                work,
                baseVersion + 1,
                hash(data),
                progress,
                title,
                db.now());
            return true;
          });
    } catch (RuntimeException e) {
      Files.deleteIfExists(dest);
      throw e;
    }
    sync(db.one("select * from pd_art where id=?", id));
    return Map.of("id", id, "version", baseVersion + 1, "checksum", hash(data));
  }

  @GetMapping
  Object list(@RequestHeader("X-Order-Key") String key, @RequestParam String order) {
    owner(order, key);
    return db.list(
        "select id,work_id,version_no,progress,title,checksum,created,synced from pd_art where"
            + " owner_hash=? order by created desc",
        hash(order + ":" + key));
  }

  @GetMapping("/{id}")
  ResponseEntity<byte[]> read(
      @PathVariable String id, @RequestHeader("X-Order-Key") String key, @RequestParam String order)
      throws Exception {
    owner(order, key);
    var a = db.one("select * from pd_art where id=? and owner_hash=?", id, hash(order + ":" + key));
    String file = path(a);
    var local = root.resolve(file);
    byte[] bytes = Files.exists(local) ? Files.readAllBytes(local) : null;
    if (bytes == null || !hash(bytes).equals(a.get("checksum"))) {
      if (cloud != null)
        try (var stream =
            cloud.getObject(GetObjectArgs.builder().bucket(bucket).object(file).build())) {
          bytes = stream.readAllBytes();
        }
      else if (db.demo) bytes = Files.readAllBytes(root.resolve("demo-cloud").resolve(file));
      check(bytes != null && hash(bytes).equals(a.get("checksum")), "云端校验失败");
      store(local, bytes);
    }
    return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM).body(bytes);
  }

  @Scheduled(fixedDelay = 60000)
  void retry() {
    for (var a : db.list("select * from pd_art where synced is null order by created")) sync(a);
  }
}
