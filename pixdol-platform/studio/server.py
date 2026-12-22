"""Serve the Taro studio and mediate authorized, order-bound BLE operations."""

import asyncio
import base64
import io
import json
import logging
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import qrcode
from fastapi import FastAPI, Header, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from board import Station, project
from catalog import gallery
from checkout import Checkout

ROOT = Path(__file__).resolve().parent.parent
RUNTIME = Path(os.environ.get("STUDIO_RUNTIME", ROOT / ".local/pixel")).resolve()
SOURCE = Path(os.environ.get("PIXELDOODLE_ROOT", ROOT / "PixelDoodle")).resolve()
config = json.loads(
    Path(os.environ.get("PIXDOL_LAB", RUNTIME / "lab.json")).read_text(encoding="utf8")
)
web = Path(os.environ.get("STUDIO_WEB", SOURCE / "frontend-taro/dist-store"))
payments = Checkout(config)
os.chdir(SOURCE)
sys.path.insert(0, str(SOURCE))
from recognition import router as recognition_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
palette = {
    v["code"]: tuple(v["rgb"])
    for v in json.loads(Path("data/artkal_m_series.json").read_text(encoding="utf8"))
}
stations = {}
http = None
demo = False


@asynccontextmanager
async def lifespan(app):
    global http, demo
    async with httpx.AsyncClient(
        base_url=config["base"], timeout=30, trust_env=False
    ) as client:
        http = client
        info = (await http.get("/admin-api/pixdol/info")).raise_for_status().json()
        demo = bool(info["demo"])
        if config.get("demo", False) != demo:
            raise RuntimeError("设备配置和收款环境不匹配")
        tasks = []
        for row in config["boards"]:
            spec = {
                **row,
                "preserve_idle": demo and os.getenv("PRESERVE_LAB_SCREEN") == "1",
            }
            device = Station(spec, http)
            if device.code in stations or any(
                d.serial == device.serial for d in stations.values()
            ):
                raise RuntimeError("设备重复登记")
            stations[device.code] = device
            tasks.append(asyncio.create_task(device.monitor()))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await asyncio.gather(
                *(d.close(restore=demo) for d in stations.values()),
                return_exceptions=True,
            )
            stations.clear()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(recognition_router)
gallery_path = Path(os.environ.get("PIXDOL_GALLERY", SOURCE / "data/gallery.db"))
if gallery_path.is_file():
    app.include_router(gallery(gallery_path))


@app.exception_handler(httpx.HTTPError)
async def upstream_error(request, exc):
    return JSONResponse(
        status_code=503, content={"detail": "后台连接异常，正在等待恢复"}
    )


def device_for(code):
    if code not in stations:
        raise HTTPException(404, "未找到该设备的门店网关，请扫描设备贴码")
    return stations[code]


@app.get("/studio-api/station")
async def station(code: str = ""):
    if not code and demo and len(stations) == 1:
        code = next(iter(stations))
    if not code:
        return {"demo": demo, "connected": False}
    device = device_for(code)
    result = await http.get("/app-api/pixdol/stations/" + device.code)
    result.raise_for_status()
    data = result.json()
    if data["id"] != device.serial:
        raise HTTPException(409, "设备与门店登记不符")
    return {
        **data,
        "code": code,
        "demo": demo,
        "connected": device.online,
        "fault": device.fault,
        "board": device.screen.details,
        "side": device.screen.side,
    }


def reply(response):
    return Response(
        content=response.content,
        status_code=response.status_code,
        media_type=response.headers.get("content-type", "application/json"),
        headers={"Cache-Control": "no-store"},
    )


@app.post("/studio-api/orders")
async def checkout(request: Request):
    body = await request.json()
    device_for(body.get("code"))
    if not demo and body.get("scene") == "FIXED":
        payer = payments.lookup(request, body["code"], body.get("channel"))
        if not payer:
            raise HTTPException(409, "需要渠道授权，请从对应支付应用重新扫码")
        body["payer"] = payer
    result = await http.post("/app-api/pixdol/orders", json=body)
    if result.status_code != 200:
        return reply(result)
    order = result.json()
    qr = order.get("pay_data", {}).get("qr")
    if qr and not demo:
        buf = io.BytesIO()
        qrcode.make(qr).save(buf, format="PNG")
        order["qr"] = (
            "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
        )
    return order


@app.get("/studio-api/orders/{order}")
async def status(order: str, x_order_key: str = Header()):
    return reply(
        await http.get(
            "/app-api/pixdol/orders/" + order, headers={"X-Order-Key": x_order_key}
        )
    )


@app.post("/studio-api/boards/{code}/{action}")
async def board(code: str, action: str, request: Request, x_order_key: str = Header()):
    device = device_for(code)
    payload = await request.json()
    if action not in ("display", "finish"):
        raise HTTPException(404, "未知操作")
    try:
        image = (
            project(payload.get("matrix", []), palette, device.screen.side)
            if action == "display"
            else None
        )
        return await device.act(payload["order"], x_order_key, image)
    except PermissionError as exc:
        raise HTTPException(403, str(exc)) from exc
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(400, "请检查图纸和订单") from exc
    except Exception as exc:
        raise HTTPException(503, "拼豆屏未确认，请检查连接后重试") from exc


@app.post("/studio-api/works/workspace/new")
async def create_workspace():
    return reply(await http.post("/app-api/pixdol/artworks/workspace/new"))


@app.get("/studio-api/works")
@app.get("/studio-api/works/{work}")
async def works(order: str, x_order_key: str = Header(), work: str = ""):
    path = "/app-api/pixdol/artworks" + ("/" + work if work else "")
    return reply(
        await http.get(
            path, params={"order": order}, headers={"X-Order-Key": x_order_key}
        )
    )


@app.post("/studio-api/works/{work}")
async def save(work: str, request: Request, x_order_key: str = Header()):
    headers = {
        "X-Order-Key": x_order_key,
        "Content-Type": request.headers["content-type"],
    }
    return reply(
        await http.post(
            "/app-api/pixdol/artworks/" + work,
            content=await request.body(),
            headers=headers,
        )
    )


@app.get("/studio-api/health")
async def health():
    return {
        "studio": "PixelDoodle",
        "demo": demo,
        "configured": len(stations),
        "connected": sum(d.online for d in stations.values()),
    }


@app.get("/studio-api/oauth/return")
async def oauth_return(request: Request):
    return await payments.callback(request)


@app.get("/")
async def home(request: Request, code: str = "", channel: str = ""):
    if not demo:
        authorized = payments.authorize(request, code, channel)
        if authorized:
            return authorized
    return FileResponse(web / "index.html", headers={"Cache-Control": "no-store"})


app.mount("/", StaticFiles(directory=web, html=True), name="app")
