"""Serve the store build's precompressed JS and CSS, preserving range requests."""
import re
import stat

import anyio
from starlette.datastructures import Headers
from starlette.responses import FileResponse
from starlette.staticfiles import StaticFiles

HASHED = re.compile(r"\.[a-f0-9]{8,}\.(js|css)$")


def encodings(header: str):
    weights = {}
    for item in header.lower().split(","):
        name, _, params = item.strip().partition(";")
        try:
            weights[name.strip()] = float(params.split("=", 1)[1]) if params else 1.0
        except (IndexError, ValueError):
            continue
    supported = {"br": ".br", "gzip": ".gz"}
    priorities = {k: weights.get(k, weights.get("*", 0)) for k in supported}
    for name in sorted(supported, key=priorities.get, reverse=True):
        if 0 < priorities[name] <= 1:
            yield name, supported[name]


class StoreAssets(StaticFiles):
    def variant(self, path, accepted):
        _, original = self.lookup_path(path)
        if original and stat.S_ISREG(original.st_mode):
            for name, suffix in encodings(accepted):
                filename, info = self.lookup_path(path + suffix)
                if info and stat.S_ISREG(info.st_mode) and info.st_mtime_ns >= original.st_mtime_ns:
                    return name, filename, info
        return None

    async def get_response(self, path, scope):
        match = HASHED.search(path)
        if not match or scope["method"] not in ("GET", "HEAD"):
            return await super().get_response(path, scope)

        headers = Headers(scope=scope)
        accepted = headers.get("accept-encoding")
        variant = None
        if accepted and "range" not in headers:
            variant = await anyio.to_thread.run_sync(self.variant, path, accepted)
        if variant:
            name, filename, info = variant
            response = self.file_response(filename, info, scope)
            if isinstance(response, FileResponse):
                mime = "text/javascript" if match[1] == "js" else "text/css"
                response.headers["Content-Type"] = mime + "; charset=utf-8"
                response.headers["Content-Encoding"] = name
        else:
            response = await super().get_response(path, scope)
        response.headers["Vary"] = "Accept-Encoding"
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response
