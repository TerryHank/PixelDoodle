"""Payer identity exchange for scans inside WeChat and Alipay."""

import base64
import json
import re
import secrets
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlencode

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from fastapi import HTTPException, Request
from fastapi.responses import RedirectResponse


class Checkout:
    def __init__(self, config):
        self.origin = config.get("public_origin", "").rstrip("/")
        self.apps = {d["code"]: d.get("oauth", {}) for d in config["boards"]}
        self.sessions = {}
        self.requests = {}

    def lookup(self, request, station, channel):
        token = request.cookies.get("pd_checkout", "")
        saved = self.sessions.get(token)
        if saved and saved[:2] == (station, channel) and saved[3] > time.time():
            return saved[2]
        return None

    def authorize(self, request: Request, station, channel):
        if channel not in ("WX", "ALI") or not station:
            return None
        app = self.apps.get(station, {}).get(channel)
        if not app or self.lookup(request, station, channel):
            return None
        if not self.origin.startswith("https://"):
            raise HTTPException(503, "请先在门店后台配置支付授权回调域名")
        now = time.time()
        self.requests = {k: v for k, v in self.requests.items() if v[3] > now}
        self.sessions = {k: v for k, v in self.sessions.items() if v[3] > now}
        state = secrets.token_urlsafe(28)
        browser = secrets.token_urlsafe(32)
        self.requests[state] = (station, channel, browser, now + 300)
        callback = self.origin + "/studio-api/oauth/return"
        if channel == "WX":
            url = (
                "https://open.weixin.qq.com/connect/oauth2/authorize?"
                + urlencode(
                    {
                        "appid": app["appId"],
                        "redirect_uri": callback,
                        "response_type": "code",
                        "scope": "snsapi_base",
                        "state": state,
                    }
                )
                + "#wechat_redirect"
            )
        else:
            url = (
                "https://openauth.alipay.com/oauth2/publicAppAuthorize.htm?"
                + urlencode(
                    {
                        "app_id": app["appId"],
                        "scope": "auth_base",
                        "redirect_uri": callback,
                        "state": state,
                    }
                )
            )
        response = RedirectResponse(url, status_code=302)
        response.set_cookie(
            "pd_state", browser, httponly=True, secure=True, samesite="lax", max_age=300
        )
        return response

    async def callback(self, request: Request):
        args = request.query_params
        pending = self.requests.get(args.get("state", ""))
        if (
            not pending
            or pending[3] <= time.time()
            or not secrets.compare_digest(
                request.cookies.get("pd_state", ""), pending[2]
            )
        ):
            raise HTTPException(400, "授权会话已过期，请重新扫码")
        self.requests.pop(args["state"])
        station, channel = pending[:2]
        app = self.apps[station][channel]
        try:
            async with httpx.AsyncClient(timeout=12, trust_env=False) as client:
                if channel == "WX":
                    raw = await client.get(
                        "https://api.weixin.qq.com/sns/oauth2/access_token",
                        params={
                            "appid": app["appId"],
                            "secret": app["appSecret"],
                            "code": args["code"],
                            "grant_type": "authorization_code",
                        },
                    )
                    payer = raw.raise_for_status().json()["openid"]
                else:
                    payer = await self.alipay(client, app, args["auth_code"])
            if not payer:
                raise ValueError("missing payer")
        except Exception as exc:
            raise HTTPException(
                502, "渠道未返回有效的付款人身份，请检查授权配置"
            ) from exc
        token = secrets.token_urlsafe(32)
        self.sessions[token] = (station, channel, payer, time.time() + 3600)
        response = RedirectResponse(
            self.origin + "/?" + urlencode({"code": station, "channel": channel}),
            status_code=303,
        )
        response.delete_cookie("pd_state")
        response.set_cookie(
            "pd_checkout",
            token,
            httponly=True,
            secure=True,
            samesite="lax",
            max_age=3600,
        )
        return response

    @staticmethod
    async def alipay(client, app, code):
        params = {
            "app_id": app["appId"],
            "method": "alipay.system.oauth.token",
            "format": "json",
            "charset": "utf-8",
            "sign_type": "RSA2",
            "version": "1.0",
            "timestamp": datetime.now(timezone(timedelta(hours=8))).strftime(
                "%Y-%m-%d %H:%M:%S"
            ),
            "grant_type": "authorization_code",
            "code": code,
        }
        text = "&".join(f"{k}={params[k]}" for k in sorted(params)).encode()
        key = serialization.load_pem_private_key(
            Path(app["privateKey"]).read_bytes(), password=None
        )
        params["sign"] = base64.b64encode(
            key.sign(text, padding.PKCS1v15(), hashes.SHA256())
        ).decode()
        raw = await client.post("https://openapi.alipay.com/gateway.do", data=params)
        payload = raw.raise_for_status().content.decode("utf8")
        match = re.search(r'"alipay_system_oauth_token_response"\s*:\s*', payload)
        if not match:
            raise ValueError("unexpected authorization response")
        body, stop = json.JSONDecoder().raw_decode(payload, match.end())
        public = serialization.load_pem_public_key(Path(app["publicKey"]).read_bytes())
        public.verify(
            base64.b64decode(json.loads(payload)["sign"]),
            payload[match.end() : stop].encode(),
            padding.PKCS1v15(),
            hashes.SHA256(),
        )
        return body["open_id"]
