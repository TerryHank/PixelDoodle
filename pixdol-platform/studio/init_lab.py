"""Register the single operator-approved lab board on a loopback PixDol demo instance."""

import json
import os
from pathlib import Path
from urllib.parse import urlparse

import requests


def register():
    config = Path(os.environ.get("PIXDOL_LAB", ".local/pixel/lab.json"))
    if config.is_file():
        print("Using the existing lab credentials")
        return
    base = "http://127.0.0.1:18620"
    api = base + "/admin-api/pixdol"
    session = requests.Session()

    def call(path, payload=None):
        res = session.request(
            "POST" if payload is not None else "GET",
            api + path,
            json=payload,
            timeout=12,
        )
        res.raise_for_status()
        return res.json() if res.content else None

    if not call("/info").get("demo"):
        raise RuntimeError("Lab setup requires the local demo environment")
    login = call("/login", {"login": "admin", "password": "PixDol-demo"})
    session.headers["Authorization"] = "Bearer " + login["token"]
    address = "AD:FF:3D:CB:72:4E"
    serial = address.replace(":", "")
    try:
        if any(d["id"] == serial for d in call("/devices")):
            raise RuntimeError(
                "Serial already bound. Use the credentials from that binding."
            )
        name = "PixelDoodle 实机联调店"
        stores = [s for s in call("/stores") if s["login"] == "pdd-lab"]
        if stores and stores[0]["name"] != name:
            raise RuntimeError("The lab login already belongs to another store")
        store = (
            stores[0]
            if stores
            else call(
                "/stores",
                {
                    "login": "pdd-lab",
                    "name": name,
                    "password": "PixDol-demo",
                    "price": 1990,
                    "wx": "LAB-WX",
                    "ali": "LAB-ALI",
                },
            )
        )
        store_id = store["id"]
        if not call("/profit-rules?store=" + store_id):
            agents = [a for a in call("/agents") if a["name"] == "联调代理（模拟）"]
            agent = (
                agents[0]
                if agents
                else call(
                    "/agents",
                    {
                        "name": "联调代理（模拟）",
                        "wx": "LAB-WX-AGENT",
                        "ali": "LAB-ALI-AGENT",
                    },
                )
            )
            call(
                "/profit-rules",
                {
                    "store_id": store_id,
                    "collector": "STORE",
                    "agent_id": agent["id"],
                    "hq_bp": 2000,
                    "shop_bp": 7000,
                    "agent_bp": 1000,
                },
            )
        config.parent.mkdir(exist_ok=True, parents=True)
        (device,) = call(
            "/devices/bind", {"store_id": store_id, "serials": serial, "deposit": 0}
        )
        record = {
            "base": base,
            "demo": True,
            "boards": [
                {
                    "serial": serial,
                    "address": address,
                    "secret": device["secret"],
                    "code": urlparse(device["url"]).path.split("/")[-1],
                    "size": 104,
                }
            ],
        }
        config.write_text(json.dumps(record, indent=2), encoding="utf8")
        print("Bound", serial, name)
    finally:
        call("/logout", {})


if __name__ == "__main__":
    register()
