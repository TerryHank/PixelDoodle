"""Measure editing in a fresh browser context against a running Bear storefront."""

import argparse
import hashlib
import json
from pathlib import Path
from statistics import median

from playwright.sync_api import sync_playwright


def check(page, url):
    palette = Path(__file__).resolve().parents[1] / "PixelDoodle/data/artkal_m_series.json"
    codes = [c["code"] for c in json.loads(palette.read_text(encoding="utf8")) if c["code"] != "A3"]
    page.goto(url, wait_until="networkidle")
    page.evaluate("""colors => {
      const pixelMatrix = Array.from({length:104}, (_, y) =>
        Array.from({length:104}, (_, x) => colors[(y * 104 + x) % colors.length]))
      const data = {version:1, title:'Canvas QA', updatedAt:new Date().toISOString(),
        boardSize:{width:104,height:104}, palettePreset:'313', pixelMatrix,
        cloudWork:null, cloudSynced:false}
      localStorage.setItem('pixeldoodle:pixel-editor-draft', JSON.stringify({data}))
    }""", codes[:312])

    canvas = page.locator("canvas.pixel-editor__canvas")
    def restore():
        page.reload(wait_until="networkidle")
        page.get_by_text("恢复上次本地草稿", exact=True).first.click()
        canvas.wait_for()
        page.wait_for_timeout(400)

    def digest():
        return hashlib.sha256(canvas.evaluate("c => c.toDataURL()").encode()).hexdigest()

    restore()
    page.get_by_label("选择颜色 A3", exact=True).click()
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    def point(x, y):
        return (box["x"] + (x + 0.5) * box["width"] / 104,
                box["y"] + (y + 0.5) * box["height"] / 104)

    # A sparse sequence of pointer events must still produce one continuous, undoable stroke.
    initial = digest()
    page.mouse.move(*point(8, 16))
    page.mouse.down()
    page.mouse.move(*point(43, 16), steps=5)
    page.mouse.up()
    page.wait_for_function("""() => JSON.parse(localStorage.getItem('pixeldoodle:pixel-editor-draft'))
      .data.pixelMatrix[16].slice(8, 44).every(code => code === 'A3')""")
    painted = digest()
    assert painted != initial
    page.get_by_role("button", name="撤销", exact=True).click()
    assert digest() == initial
    page.get_by_role("button", name="重做", exact=True).click()
    assert digest() == painted
    restore()
    assert digest() == painted

    page.get_by_role("button", name="选格", exact=True).click()
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    canvas.evaluate("""canvas => {
      window.delays = []
      let start
      canvas.addEventListener('pointerdown', () => start = performance.now(), true)
      const count = document.querySelector('.pixel-editor__correction-heading > span')
      new MutationObserver(() => delays.push(performance.now() - start))
        .observe(count, {characterData:true, childList:true, subtree:true})
    }""")
    for i in range(36):
        page.mouse.click(*point(i + 8, i + 8))
        page.wait_for_function("n => delays.length === n", arg=i + 1, timeout=3000)
    samples = page.evaluate("delays.slice(5)")
    print(f"Selection count update, median of {len(samples)} clicks: {median(samples):.2f} ms")
    page.get_by_role("button", name="全选非空", exact=True).click()
    page.get_by_text("已选 10816", exact=True).wait_for()
    page.get_by_role("button", name="取消选择", exact=True).click()
    page.get_by_text("已选 0", exact=True).wait_for()
    assert digest() == painted
    print("PASS continuous stroke, undo, redo, draft restore, selection and clear")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:18630/")
    parser.add_argument("--chromium")
    args = parser.parse_args()
    with sync_playwright() as driver:
        browser = driver.chromium.launch(headless=True, executable_path=args.chromium)
        try:
            check(browser.new_page(viewport={"width": 390, "height": 844},
                                   locale="zh-CN", reduced_motion="reduce"), args.url)
        finally:
            browser.close()
