import json, sqlite3, zlib, hashlib, sys
from pathlib import Path
from urllib.parse import urlparse, unquote

base = Path("perler-beads/data/gallery").resolve()
target = Path(sys.argv[1]).resolve()
catalog = json.loads((base / "catalog.json").read_text(encoding="utf8"))
db = sqlite3.connect(target)
db.execute(
    "create table if not exists pattern(id integer primary key, title text, category text, source text, width integer, height integer, search text, content blob)"
)
db.execute("create table if not exists image(url text primary key, data blob)")
seen = {r[0] for r in db.execute("select id from pattern")}
failed = []
for n, r in enumerate(catalog):
    if r["access"] != "public" or r["id"] in seen:
        continue
    try:
        p = (base / r["workPath"]).resolve()
        assert p.is_relative_to(base)
        w = json.loads(p.read_text(encoding="utf8"))
        w.update(
            {
                key: r[key]
                for key in ("id", "createdAt", "source", "category", "tags", "access")
            }
        )
        w["title"] = w.get("title") or r["title"]
        assert w["width"] == r["width"] and w["height"] == r["height"]
        if w.get("imageUrl"):
            key = unquote(urlparse(w["imageUrl"]).path)
            assert key.startswith("/gallery-assets/")
            asset = (base / "assets" / key.removeprefix("/gallery-assets/")).resolve()
            assert asset.is_relative_to(base / "assets")
            db.execute(
                "insert or ignore into image values (?,?)", (key, asset.read_bytes())
            )
            w["imageUrl"] = key
        else:
            raw = bytes.fromhex(w["grid"])
            assert len(raw) == r["width"] * r["height"]
            assert len(w["palette"]) == len(w["keys"]) > 0
        search = " ".join([w["title"], r["category"], *r["tags"]]).casefold()
        compressed = zlib.compress(
            json.dumps(w, ensure_ascii=False, separators=(",", ":")).encode("utf8"), 4
        )
        db.execute(
            "insert into pattern values(?,?,?,?,?,?,?,?)",
            (
                r["id"],
                w["title"],
                r["category"],
                r["source"],
                r["width"],
                r["height"],
                search,
                compressed,
            ),
        )
    except Exception as ex:
        failed.append([r["id"], type(ex).__name__, str(ex)[:180]])
    if n % 500 == 0:
        db.commit()
        if n % 5000 == 0:
            print(n, len(failed), flush=True)
db.execute("create index if not exists idx_size on pattern(width,height)")
db.execute("create index if not exists idx_category on pattern(category,id)")
db.commit()
print(
    "counts",
    db.execute("select count(*) from pattern").fetchone(),
    db.execute("select count(*) from image").fetchone(),
    len(failed),
    failed[:3],
    flush=True,
)
db.close()
target.with_suffix(".errors.json").write_text(json.dumps(failed), encoding="utf8")
print(
    target.stat().st_size,
    hashlib.file_digest(target.open("rb"), "sha256").hexdigest(),
    flush=True,
)
