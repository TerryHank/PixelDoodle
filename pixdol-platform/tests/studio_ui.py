"""PixelDoodle store UI checks. No payments, device actions or cloud uploads."""

from pathlib import Path
from urllib.parse import urlparse
import sys
from playwright.sync_api import expect, sync_playwright

base = "http://127.0.0.1:18630/"
shots = Path(".local/pixel/brand/screens")
shots.mkdir(exist_ok=True, parents=True)
dist = (
    Path("PixelDoodle/frontend-taro") / sys.argv[1]
    if len(sys.argv) > 1 and sys.argv[1] != "live"
    else None
)
widths = [int(x) for x in sys.argv[2:]] or [375, 320, 390, 768, 1440]


def intercept(route):
    path = urlparse(route.request.url).path
    file = dist / (path[1:] or "index.html")
    if file.is_file():
        route.fulfill(path=file)
    else:
        route.continue_()


def exercise(browser, width):
    height = {320: 667, 375: 812, 390: 844, 768: 1024}.get(width, 900)
    p = browser.new_page(viewport={"width": width, "height": height}, locale="zh-CN")
    p.set_default_timeout(12000)
    issues = []
    p.on("pageerror", lambda e: issues.append(str(e)))
    p.on(
        "response",
        lambda r: issues.append((r.status, r.url[:110])) if r.status >= 400 else None,
    )
    p.on(
        "request",
        lambda r: (
            issues.append("unexpected device/payment request")
            if "/studio-api/boards/" in r.url or "/studio-api/orders" in r.url
            else None
        ),
    )
    if dist:
        p.route("**/*", intercept)

    def click(s):
        p.get_by_text(s, exact=True).first.click()

    def home():
        p.goto(base, wait_until="networkidle")
        p.locator(".v13-home").wait_for()
        p.locator(".v13-launch-screen").wait_for(state="hidden")

    def snap(tag):
        p.wait_for_timeout(420)
        p.screenshot(path=shots / f"{width}-{tag}.png", animations="disabled")
        sizes = p.locator(
            ".taro_page:visible,.v13-home:visible,.pixel-editor:visible,.materials-page:visible,.pd-sheet:visible,.v13-setup:visible"
        ).evaluate_all(
            "els=>els.map(e=>[e.className,e.scrollWidth,e.clientWidth,e.scrollHeight])"
        )
        print(width, tag, sizes)
        for name, w, client, _ in sizes:
            if w > client + 1:
                issues.append((tag, name, w, client))

    try:
        home()
        expect(p.locator(".v13-home__action-grid button")).to_have_count(4)
        assert p.locator(".v13-home__hero").evaluate(
            "e=>e.naturalWidth===668 && e.naturalHeight===330"
        )
        assert p.locator(".v13-home img").evaluate_all(
            "es=>es.every(e=>e.complete&&e.naturalWidth>0)"
        )
        snap("home")
        click("设备与支付")
        expect(p.locator(".pd-sheet")).to_be_visible()
        snap("pay")
        click("AI 制图")
        expect(p.locator(".pd-sheet input[type=file]")).to_be_hidden()
        snap("ai")
        p.keyboard.press("Escape")
        click("自由创作")
        expect(p.locator(".v13-choice-group__options--boards button")).to_have_count(6)
        snap("setup")
        click("29 × 29")
        click("开始创作")
        canvas = p.locator("canvas.pixel-editor__canvas")
        canvas.wait_for()
        p.wait_for_timeout(200)
        snap("editor")
        box = canvas.bounding_box()
        p.get_by_label("放大画布").click()
        p.wait_for_timeout(150)
        assert canvas.bounding_box()["width"] > box["width"]
        click("适配")
        p.wait_for_timeout(150)
        assert abs(canvas.bounding_box()["width"] - box["width"]) <= 1
        home()
        click("素材库")
        p.locator(".material-card").first.wait_for()
        snap("library")
        if width in (375, 1440, 390):
            home()
            for label, name in [
                ("本地图库", "local"),
                ("豆仓", "warehouse"),
                ("我的", "profile"),
            ]:
                click(label)
                p.wait_for_timeout(500)
                snap(name)
        print("ISSUES", width, issues)
        return issues
    finally:
        p.close()


with sync_playwright() as driver:
    b = driver.chromium.launch(headless=True)
    try:
        all_issues = [(w, exercise(b, w)) for w in widths]
        assert not any(v for _, v in all_issues), all_issues
        print("Studio UI pass", widths)
    finally:
        b.close()
