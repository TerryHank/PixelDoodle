"""Read-only edition of the PixelDoodle public pattern catalog."""

import json
import mimetypes
import sqlite3
import zlib
from contextlib import closing
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import JSONResponse


def gallery(database):
    router = APIRouter()
    uri = Path(database).resolve().as_uri() + "?mode=ro&immutable=1"

    # The database is immutable for this router's lifetime. Share encoded pages
    # rather than mutable dictionaries, and bound the number of retained pages.
    @lru_cache(maxsize=64)
    def page_bytes(query):
        return JSONResponse(read_page(*query)).body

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
        query = (
            max(1, page), min(100, max(1, per_page)), tuple(q.casefold().split()),
            source, category, id, min_width, max_width, min_height, max_height,
        )
        if id is not None:
            query = (1, 1, (), "", "", id, 0, 0, 0, 0)
        return Response(page_bytes(query), media_type="application/json")

    def read_page(page, per_page, words, source, category, id,
                  min_width, max_width, min_height, max_height):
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
            for word in words:
                filters.append("instr(search,?)>0")
                values.append(word)
            clause = " where " + " and ".join(filters) if filters else ""
            size = db.execute(
                "select count(*) from pattern" + clause, values
            ).fetchone()[0]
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
