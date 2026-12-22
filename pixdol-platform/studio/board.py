"""PDD BLE 1.4 transport. The store gateway owns the connection and credentials."""

import asyncio
import io
import logging
import struct
import time
from datetime import datetime

from bleak import BleakClient, BleakScanner
from PIL import Image

LOGGER = logging.getLogger("pixdol.ble")
SERVICE = "000000fa-0000-1000-8000-00805f9b34fb"
WRITE = "0000fa02-0000-1000-8000-00805f9b34fb"
NOTIFY = "0000fa03-0000-1000-8000-00805f9b34fb"
SIZES = (32, 52, 78, 104)
BOARDS = ((29, 29), (32, 32), (52, 52), (78, 78), (104, 104), (104, 74))


def packet(command, payload=b""):
    return struct.pack("<HH", 4 + len(payload), command) + payload


def project(matrix, palette, side):
    height = len(matrix)
    width = len(matrix[0]) if height else 0
    if (width, height) not in BOARDS or any(len(row) != width for row in matrix):
        raise ValueError("请选择六种标准钉板尺寸之一")
    image = Image.new("RGB", (width, height))
    try:
        image.putdata(
            [palette[code] if code else (0, 0, 0) for row in matrix for code in row]
        )
    except (KeyError, TypeError) as exc:
        raise ValueError("图纸含未知拼豆色号") from exc
    image.thumbnail((side, side), Image.Resampling.NEAREST)
    board = Image.new("RGB", (side, side))
    board.paste(image, ((side - image.width) // 2, (side - image.height) // 2))
    if side in (32, 52):
        data = io.BytesIO()
        board.save(data, format="PNG")
        return data.getvalue()
    return board.tobytes()


def frames(image):
    for offset in range(0, len(image), 4096):
        header = struct.pack("<BI", 0 if offset == 0 else 2, len(image))
        yield packet(0x0000, header + image[offset : offset + 4096])


class PddScreen:
    def __init__(self, config):
        self.address = config["address"].upper()
        self.side = config["size"]
        self.client = None
        self.replies = asyncio.Queue()
        self.details = {}
        self.in_canvas = False

    async def connect(self):
        if self.client and self.client.is_connected:
            return
        device = await BleakScanner.find_device_by_address(self.address, timeout=7)
        if not device:
            raise ConnectionError("无法发现登记的拼豆屏")
        client = BleakClient(device, timeout=12)
        try:
            await client.connect()
            service = client.services.get_service(SERVICE)
            if (
                not service
                or not service.get_characteristic(WRITE)
                or not service.get_characteristic(NOTIFY)
            ):
                raise ConnectionError("设备不支持 PDD V1.4")
            self.client = client
            self.replies = asyncio.Queue()
            queue = self.replies
            await client.start_notify(
                NOTIFY, lambda _, value: queue.put_nowait(bytes(value))
            )
            version = await self.request(packet(0x8005))
            now = datetime.now()
            info = await self.request(
                packet(0x8001, bytes([now.hour, now.minute, now.second, 0]))
            )
            if (
                len(info) < 4
                or len(version) < 4
                or info[0] >= len(SIZES)
                or SIZES[info[0]] != self.side
            ):
                raise ConnectionError("登记的板型与设备不一致")
            self.details = {
                "size": self.side,
                "firmware": f"{version[0]}.{version[1]}",
                "rotation": info[1] * 90,
                "brightness": info[3],
                "mtu": client.mtu_size,
            }
            LOGGER.info("connected %s %s", self.address, self.details)
        except BaseException:
            await client.disconnect()
            self.client = None
            raise

    async def request(self, data):
        (command,) = struct.unpack_from("<H", data, 2)
        if command not in (0, 0x8001, 0x8005, 0x0104, 0x0107):
            raise ValueError("unsupported PDD command")
        while not self.replies.empty():
            self.replies.get_nowait()
        chunk = min(509, self.client.mtu_size - 3)
        for i in range(0, len(data), chunk):
            await self.client.write_gatt_char(WRITE, data[i : i + chunk], response=True)
        async with asyncio.timeout(8):
            while True:
                reply = await self.replies.get()
                if len(reply) >= 5 and struct.unpack_from("<HH", reply) == (
                    len(reply),
                    command,
                ):
                    return reply[4:]

    async def control(self, command, arg):
        reply = await self.request(packet(command, bytes([arg])))
        if reply[0] != 1:
            raise ConnectionError(f"拼豆屏拒绝操作 {command:04x}")
        LOGGER.info("ACK %04x/%d=%d", command, arg, reply[0])

    async def lock(self):
        await self.control(0x0107, 0)
        if self.in_canvas:
            await self.control(0x0104, 0)
            self.in_canvas = False
            await self.control(0x0107, 0)

    async def unlock(self):
        if not self.in_canvas:
            await self.control(0x0104, 1)
            self.in_canvas = True
        await self.control(0x0107, 1)

    async def send(self, image):
        parts = list(frames(image))
        statuses = []
        for i, part in enumerate(parts):
            reply = await self.request(part)
            statuses.append(reply[0])
            if reply[0] != (1 if i == len(parts) - 1 else 3):
                raise ConnectionError(f"拼豆屏拒绝第 {i + 1} 帧，状态 {reply[0]}")
        LOGGER.info("image bytes=%s acks=%s", len(image), statuses)
        return statuses

    async def restore_display(self):
        if self.in_canvas:
            await self.control(0x0104, 0)
            self.in_canvas = False
        await self.control(0x0107, 1)

    async def disconnect(self):
        if self.client:
            await self.client.disconnect()
        self.client = None


class Station:
    def __init__(self, config, http, screen=None):
        self.serial = config["serial"]
        self.code = config["code"]
        self.secret = config["secret"]
        self.screen = screen or PddScreen(config)
        self.http = http
        self.mutex = asyncio.Lock()
        self.online = False
        self.fault = ""
        self.fault_reported = False
        self.recover_on_connect = True
        self.state = "UNKNOWN"
        self.order = None
        self.expires = None
        self.last_ping = 0
        self.revision = None
        self.preserve_idle = config.get("preserve_idle", False)

    async def event(self, kind, **fields):
        response = await self.http.post(
            "/device-api/pixdol/" + self.serial + "/events",
            headers={"X-Device-Key": self.secret},
            json={"event": kind, **fields},
        )
        response.raise_for_status()
        return response.json()

    async def apply(self, snapshot):
        desired = snapshot["desired"]
        active = snapshot["active"]
        rev = snapshot["revision"]
        cmd = snapshot["command"]
        order = active.get("id")
        if self.preserve_idle and desired == "LOCK" and not cmd:
            self.state = "IDLE"
            self.order = None
            self.revision = rev
            self.expires = None
            return
        self.preserve_idle = False
        if desired == "UNLOCK":
            remaining = (active["deadline"] - snapshot["serverTime"]) / 1000
            if remaining <= 0:
                desired = "LOCK"
                self.expires = None
            else:
                self.expires = time.monotonic() + remaining
        else:
            self.expires = None
        if self.revision != rev or self.state != desired or self.order != order:
            if desired == "LOCK":
                await self.screen.lock()
            elif self.order != order or self.state not in ("UNLOCK", "RUNNING"):
                await self.screen.unlock()
            self.state = desired
            self.order = order
            self.revision = rev
        if cmd and cmd["action_name"] == desired and cmd["revision"] == rev:
            await self.event("ACK", command=cmd["id"])

    async def sync(self):
        await self.screen.connect()
        if time.monotonic() - self.last_ping > 10:
            await self.screen.request(packet(0x8005))
            self.last_ping = time.monotonic()
        status = await self.event("HEARTBEAT", state=self.state, **self.screen.details)
        await self.apply(status)
        self.online = True
        if self.fault or self.recover_on_connect:
            await self.event("RECOVER")
            self.fault = ""
            self.fault_reported = False
            self.recover_on_connect = False

    async def failed(self, exc):
        self.online = False
        self.state = "UNKNOWN"
        self.revision = None
        self.expires = None
        self.last_ping = 0
        LOGGER.warning("bridge interrupted: %s", type(exc).__name__)
        if (
            not self.preserve_idle
            and self.screen.client
            and self.screen.client.is_connected
        ):
            try:
                await self.screen.lock()
            except Exception:
                LOGGER.warning("Screen did not acknowledge lock")
        await self.screen.disconnect()
        if not self.fault:
            self.fault = f"拼豆屏连接或回执异常 · {type(exc).__name__}"
        if not self.fault_reported:
            try:
                await self.event("FAULT", fault=self.fault)
                self.fault_reported = True
            except Exception:
                LOGGER.warning("Could not report fault until reconnect")

    async def monitor(self):
        while True:
            async with self.mutex:
                try:
                    if self.screen.client and not self.screen.client.is_connected:
                        self.revision = None
                    await self.sync()
                except Exception as exc:
                    await self.failed(exc)
            delay = 3 if self.online else 6
            if self.expires is not None:
                delay = max(0.05, min(delay, self.expires - time.monotonic()))
            await asyncio.sleep(delay)

    async def act(self, order, key, image=None):
        async with self.mutex:
            status = await self.http.get(
                "/app-api/pixdol/orders/" + order, headers={"X-Order-Key": key}
            )
            if status.status_code != 200:
                raise PermissionError("无法验证订单")
            receipt = status.json()
            if receipt["device_id"] != self.serial or receipt["stage"] not in (
                "READY",
                "RUNNING",
            ):
                raise PermissionError("当前订单没有该设备的有效使用权限")
            if image is None and receipt["stage"] != "RUNNING":
                raise PermissionError("设备尚未开始使用")
            try:
                await self.sync()
                if self.order != order or self.state not in ("UNLOCK", "RUNNING"):
                    raise PermissionError("本次授权已结束")
                if image is None:
                    snap = await self.event("END", order=order)
                    await self.apply(snap)
                    return {"stage": "FINISHED", "locked": self.state == "LOCK"}
                if self.state == "UNLOCK":
                    snap = await self.event("START", order=order)
                    if (
                        snap.get("desired") != "RUNNING"
                        or snap["active"].get("id") != order
                    ):
                        raise PermissionError("设备未确认启动")
                    await self.apply(snap)
                statuses = await self.screen.send(image)
                return {"stage": "RUNNING", "bytes": len(image), "acks": statuses}
            except PermissionError:
                raise
            except Exception as exc:
                await self.failed(exc)
                raise

    async def close(self, restore=False):
        async with self.mutex:
            try:
                if self.screen.client and self.screen.client.is_connected:
                    if restore:
                        await self.screen.restore_display()
                    else:
                        await self.screen.lock()
            finally:
                await self.screen.disconnect()
