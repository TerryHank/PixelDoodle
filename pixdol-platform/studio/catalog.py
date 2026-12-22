"""Read-only edition of the PixelDoodle public pattern catalog."""

import json
import mimetypes
import sqlite3
import zlib
from contextlib import closing
from pathlib import Path

from fastapi import APIRouter, HTTPException, Response


def gallery(database):
    router = APIRouter()
    uri = Path(database).resolve().as_uri() + "?mode=ro&immutable=1"

    @router.get("/api/gallery/list")
    def browse(
        page: int = 1,
        per_page: int = 20,
        q: str = "",
        source: str = "",
        category: str = "",
        id: int | None = None,
        min_width: int = 0,
        max_width: int = 0,
        min_height: int = 0,
        max_height: int = 0,
    ):
        with closing(sqlite3.connect(uri, uri=True)) as db:
            if id is not None:
                match = db.execute(
                    "select content from pattern where id=?", (id,)
                ).fetchone()
                if not match:
                    raise HTTPException(404, "图纸不存在")
                return {"work": json.loads(zlib.decompress(match[0]))}
            filters = []
            values = []
            for sql, param in [
                ("source=?", source),
                ("category=?", category),
                ("width>=?", min_width),
                ("width<=?", max_width),
                ("height>=?", min_height),
                ("height<=?", max_height),
            ]:
                if param:
                    filters.append(sql)
                    values.append(param)
            for word in q.casefold().split():
                filters.append("instr(search,?)>0")
                values.append(word)
            clause = " where " + " and ".join(filters) if filters else ""
            size = db.execute(
                "select count(*) from pattern" + clause, values
            ).fetchone()[0]
            per_page = min(100, max(1, per_page))
            page = max(1, page)
            result = db.execute(
                "select content from pattern"
                + clause
                + " order by id limit ? offset ?",
                (*values, per_page, (page - 1) * per_page),
            )
            return {
                "works": [json.loads(zlib.decompress(row[0])) for row in result],
                "hasMore": page * per_page < size,
                "page": page,
                "perPage": per_page,
                "total": size,
            }

    @router.get("/gallery-assets/{path:path}")
    def asset(path: str):
        with closing(sqlite3.connect(uri, uri=True)) as db:
            row = db.execute(
                "select data from image where url=?", ("/gallery-assets/" + path,)
            ).fetchone()
        if not row:
            raise HTTPException(404, "素材不存在")
        return Response(
            row[0],
            media_type=mimetypes.guess_type(path)[0] or "application/octet-stream",
            headers={"Cache-Control": "private, max-age=86400"},
        )

    return router
