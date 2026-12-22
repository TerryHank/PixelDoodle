"""Operator-authorized temporary demo. Always attempt to restore the display before disconnecting."""

import asyncio
import json
import logging
from pathlib import Path
import secrets
import httpx
from board import Station, project


async def main():
    cfg = json.loads(Path(".local/pixel/lab.json").read_text())
    assert cfg["base"] == "http://127.0.0.1:18620" and cfg["demo"]
    (spec,) = cfg["boards"]
    assert spec["address"] == "AD:FF:3D:CB:72:4E"
    async with httpx.AsyncClient(
        base_url=cfg["base"], timeout=12, trust_env=False
    ) as http:
        assert (await http.get("/admin-api/pixdol/info")).json()["demo"]

        async def post(path, payload, headers=None):
            r = await http.post(path, json=payload, headers=headers)
            r.raise_for_status()
            return r.json() if r.content else None

        user = await post(
            "/admin-api/pixdol/login", dict(login="admin", password="PixDol-demo")
        )
        headers = {"Authorization": "Bearer " + user["token"]}
        station = Station(spec, http)
        key = secrets.token_hex(32)
        order = None
        try:
            details = (
                await http.get("/admin-api/pixdol/devices", headers=headers)
            ).json()
            target = next(d for d in details if d["id"] == spec["serial"])
            assert not target["active_order"] and target["authority"] == "ENABLED"
            await station.screen.connect()
            print("GATT INFO", station.screen.details, flush=True)
            assert station.screen.details["size"] == 104
            created = await post(
                "/app-api/pixdol/orders",
                dict(code=spec["code"], key=key, channel="WX", scene="DYNAMIC"),
            )
            assert created["stage"] == "PENDING" and created["pay_data"]["simulation"]
            order = created["id"]
            await station.sync()
            assert station.state == "LOCK"
            print("LOCK BEFORE PAYMENT", flush=True)
            matrix = [[None] * 104 for _ in range(74)]
            for i in range(3):
                for y in range(14):
                    for x in range(14):
                        if 17 <= (x - 6.5) ** 2 + (y - 6.5) ** 2 < 50:
                            matrix[30 + y][23 + 22 * i + x] = str(i)
            image = project(
                matrix, {"0": (48, 16, 64), "1": (8, 60, 50), "2": (78, 36, 2)}, 104
            )
            try:
                await station.act(order, key, image)
                raise AssertionError("unpaid accepted")
            except PermissionError:
                print("UNPAID DENIED", flush=True)
            await post(
                "/admin-api/pixdol/orders/" + order + "/simulate-payment", {}, headers
            )
            await station.sync()
            assert station.state == "UNLOCK"
            print("PAID & UNLOCK CONFIRMED", flush=True)
            result = await station.act(order, key, image)
            print("FIRST FRAME SESSION", result, flush=True)
            assert result["acks"] == [3] * 7 + [1]
            await asyncio.sleep(3)
            ended = await station.act(order, key)
            print("CLOSED AND LOCKED", ended, flush=True)
            for _ in range(12):
                await asyncio.sleep(0.5)
                result = (
                    await http.get(
                        "/app-api/pixdol/orders/" + order, headers={"X-Order-Key": key}
                    )
                ).json()
                if result["settlement"] == "SETTLED":
                    break
            assert result["stage"] == "FINISHED" and result["settlement"] == "SETTLED"
            print("SIMULATED SPLIT VERIFIED", flush=True)
        finally:
            try:
                if station.screen.details:
                    if (
                        not station.screen.client
                        or not station.screen.client.is_connected
                    ):
                        await station.screen.connect()
                    await station.close(restore=True)
                    print("RESTORE ACK AND DISCONNECT", flush=True)
            finally:
                await http.post("/admin-api/pixdol/logout", headers=headers)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    asyncio.run(main())
