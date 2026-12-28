"""Run with the studio environment. No external connections or BLE writes."""

import base64
import io
import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch
from urllib.parse import parse_qs, urlparse, urlencode
import httpx
from fastapi import HTTPException, Request
from PIL import Image
from cryptography.hazmat.primitives.asymmetric import rsa, padding
from cryptography.hazmat.primitives import hashes, serialization
from board import BOARDS, SIZES, Station, frames, project
from assets import StoreAssets
from checkout import Checkout


class StaticAssets(unittest.IsolatedAsyncioTestCase):
    async def test_lossless_home_variants_and_original_fallback(self):
        with tempfile.TemporaryDirectory() as folder:
            assets = StoreAssets(directory=folder)
            path = "static/images/assets/v13/home/hero.png"
            png = Path(folder) / path
            png.parent.mkdir(parents=True)
            png.write_bytes(b"original")
            webp = png.with_suffix(".png.webp")
            webp.write_bytes(b"converted")

            async def fetch(accept, *extra):
                headers = [(b"accept", accept), *extra]
                return await assets.get_response(path, {"method": "GET", "headers": headers})

            image = await fetch(b"image/avif,image/webp,*/*")
            self.assertEqual(image.headers["content-type"], "image/webp")
            self.assertEqual(image.headers["vary"], "Accept")
            tag = image.headers["etag"].encode()
            cached = await fetch(b"image/webp", (b"if-none-match", tag))
            self.assertEqual(cached.status_code, 304)
            for accept in (b"image/webp;q=0,*/*", b"*/*", b"image/png"):
                plain = await fetch(accept, (b"if-none-match", tag))
                self.assertEqual(plain.status_code, 200)
                self.assertEqual(plain.headers["content-type"], "image/png")
            partial = await fetch(b"image/webp", (b"range", b"bytes=0-2"))
            self.assertEqual(partial.headers["content-type"], "image/png")
            webp.unlink()
            self.assertEqual((await fetch(b"image/webp")).headers["content-type"], "image/png")

    async def test_only_accepted_encodings_and_matching_validators(self):
        with tempfile.TemporaryDirectory() as folder:
            assets = StoreAssets(directory=folder)
            script = "app.1234abcd.js"
            for suffix in ("", ".br", ".gz"):
                (Path(folder) / (script + suffix)).write_bytes(b"bundle" + suffix.encode())

            async def fetch(accept, extra=()):
                headers = [(b"accept-encoding", accept), *extra]
                return await assets.get_response(script, {"method": "GET", "headers": headers})

            compressed = await fetch(b"br, gzip")
            self.assertEqual(compressed.headers["content-encoding"], "br")
            self.assertIn("javascript", compressed.headers["content-type"])
            self.assertIn("immutable", compressed.headers["cache-control"])
            tag = compressed.headers["etag"].encode()
            valid = await fetch(b"br", [(b"if-none-match", tag)])
            self.assertEqual(valid.status_code, 304)
            self.assertEqual(valid.headers["vary"], "Accept-Encoding")
            plain = await fetch(b"br;q=0, gzip;q=0", [(b"if-none-match", tag)])
            self.assertEqual(plain.status_code, 200)
            self.assertNotIn("content-encoding", plain.headers)
            zipped = await fetch(b"br;q=0.2, gzip")
            self.assertEqual(zipped.headers["content-encoding"], "gzip")
            partial = await fetch(b"gzip", [(b"range", b"bytes=0-2")])
            self.assertNotIn("content-encoding", partial.headers)


class Format(unittest.TestCase):
    def test_all_boards(self):
        for x, y in BOARDS:
            for side in SIZES:
                with self.subTest(size=(x, y), screen=side):
                    image = project(
                        [["R"] * x for _ in range(y)], {"R": (255, 0, 0)}, side
                    )
                    if side <= 52:
                        canvas = Image.open(io.BytesIO(image))
                        self.assertEqual(canvas.format, "PNG")
                    else:
                        self.assertEqual(len(image), 3 * side * side)
                        canvas = Image.frombytes("RGB", (side, side), image)
                    self.assertEqual(canvas.size, (side, side))
                    self.assertEqual(
                        canvas.getpixel((side // 2, side // 2)), (255, 0, 0)
                    )
                    if side >= max(x, y):
                        left, top = (side - x) // 2, (side - y) // 2
                        self.assertEqual(
                            canvas.getbbox(), (left, top, left + x, top + y)
                        )
                    stream = b""
                    for i, payload in enumerate(frames(image)):
                        self.assertEqual(
                            struct.unpack("<HHBI", payload[:9]),
                            (len(payload), 0, 2 if i else 0, len(image)),
                        )
                        stream += payload[9:]
                    self.assertEqual(stream, image)

    def test_invalid_color_or_shape(self):
        for matrix in [[["R"]], [["R"] * 32] * 32, [["R"] * 32] * 31 + [[]]]:
            with self.assertRaises(ValueError):
                project(matrix, {}, 104)


class Authorization(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.screen = AsyncMock()
        self.screen.client = None
        self.screen.details = {}
        self.station = Station(
            dict(serial="dev", secret="demo", code="qr"), AsyncMock(), self.screen
        )
        self.station.event = AsyncMock()

    async def test_foreign_and_unpaid(self):
        for serial, stage in [
            ("other", "READY"),
            ("dev", "PENDING"),
            ("dev", "REFUNDED"),
            ("dev", "FINISHED"),
        ]:
            self.station.http.get.return_value = httpx.Response(
                200, json=dict(device_id=serial, stage=stage)
            )
            with self.assertRaises(PermissionError):
                await self.station.act("order", "key", b"sheet")
        self.screen.connect.assert_not_awaited()
        self.screen.send.assert_not_awaited()

    async def test_expiry(self):
        s = self.station
        state = dict(
            desired="UNLOCK",
            active=dict(id="o", deadline=3000),
            serverTime=2000,
            revision=1,
            command=None,
        )
        await s.apply(state)
        self.screen.unlock.assert_awaited_once()
        await s.apply(dict(state, serverTime=3000))
        self.screen.lock.assert_awaited_once()
        self.assertEqual(s.state, "LOCK")
        self.assertIsNone(s.expires)

    async def test_lab_preservation_then_command(self):
        s = self.station
        s.preserve_idle = True
        state = dict(desired="LOCK", active={}, revision=1, command=None)
        await s.apply(state)
        self.screen.lock.assert_not_awaited()
        await s.apply(
            dict(state, command=dict(action_name="LOCK", revision=1, id="cmd"))
        )
        self.screen.lock.assert_awaited_once()
        s.event.assert_awaited_once_with("ACK", command="cmd")

    async def test_fault_report_retry_and_recovery(self):
        s = self.station
        s.event.side_effect = [
            ConnectionError(),
            {},
            dict(desired="LOCK", active={}, revision=2, command=None),
            {},
        ]
        await s.failed(ConnectionError())
        self.assertFalse(s.fault_reported)
        await s.failed(ConnectionError())
        self.assertTrue(s.fault_reported)
        await s.sync()
        self.assertTrue(s.online)
        self.assertFalse(s.fault)
        self.assertEqual(
            [item.args[0] for item in s.event.await_args_list],
            ["FAULT", "FAULT", "HEARTBEAT", "RECOVER"],
        )


class Identity(unittest.IsolatedAsyncioTestCase):
    def request(self, query=None, cookie=""):
        return Request(
            {
                "type": "http",
                "query_string": urlencode(query or {}).encode(),
                "headers": [(b"cookie", cookie.encode())],
            }
        )

    async def test_browser_binding_and_replay(self):
        c = Checkout(
            dict(
                public_origin="https://example.invalid",
                boards=[
                    dict(code="a", oauth=dict(WX=dict(appId="wx", appSecret="demo")))
                ],
            )
        )
        challenge = c.authorize(self.request(), "a", "WX")
        state = parse_qs(urlparse(challenge.headers["location"]).query)["state"][0]
        args = dict(state=state, code="code")
        with self.assertRaises(HTTPException):
            await c.callback(self.request(args, "pd_state=wrong"))
        request = self.request(args, challenge.headers["set-cookie"].split(";")[0])
        with patch("checkout.httpx.AsyncClient") as client:
            client.return_value.__aenter__.return_value.get.return_value = (
                httpx.Response(
                    200,
                    json={"openid": "payer"},
                    request=httpx.Request("GET", "https://example.invalid/"),
                )
            )
            response = await c.callback(request)
        cookie = next(
            v.split(";")[0]
            for v in response.headers.getlist("set-cookie")
            if v.startswith("pd_checkout=")
        )
        self.assertEqual(c.lookup(self.request(cookie=cookie), "a", "WX"), "payer")
        self.assertIsNone(c.lookup(self.request(cookie=cookie), "b", "WX"))
        self.assertIsNone(c.lookup(self.request(cookie=cookie), "a", "ALI"))
        with self.assertRaises(HTTPException):
            await c.callback(request)

    async def test_alipay_signed_response(self):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        body = json.dumps({"open_id": "ali-id"})
        signature = base64.b64encode(
            key.sign(body.encode(), padding.PKCS1v15(), hashes.SHA256())
        ).decode()
        client = AsyncMock()
        payload = (
            '{"alipay_system_oauth_token_response":'
            + body
            + ',"sign":"'
            + signature
            + '"}'
        )
        with tempfile.TemporaryDirectory() as tmp:
            priv, pub = Path(tmp) / "test-private", Path(tmp) / "test-public"
            priv.write_bytes(
                key.private_bytes(
                    serialization.Encoding.PEM,
                    serialization.PrivateFormat.PKCS8,
                    serialization.NoEncryption(),
                )
            )
            pub.write_bytes(
                key.public_key().public_bytes(
                    serialization.Encoding.PEM,
                    serialization.PublicFormat.SubjectPublicKeyInfo,
                )
            )
            config = dict(appId="test", privateKey=str(priv), publicKey=str(pub))
            client.post.return_value = httpx.Response(
                200,
                text=payload,
                request=httpx.Request("POST", "https://example.invalid/"),
            )
            self.assertEqual(await Checkout.alipay(client, config, "code"), "ali-id")


if __name__ == "__main__":
    unittest.main()
