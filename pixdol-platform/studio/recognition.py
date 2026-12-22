"""Convert photos and calibrated grids to matched bead colours."""

import io
import json
import time
from collections import Counter
from pathlib import Path
from functools import lru_cache

import numpy as np
from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener
from board import BOARDS

register_heif_opener()
router = APIRouter()
@lru_cache(maxsize=1)
def palettes():
    colors = json.loads(Path("data/artkal_m_series.json").read_text(encoding="utf8"))
    presets = json.loads(Path("data/artkal_presets.json").read_text(encoding="utf8"))
    return colors, presets


def read_colors(preset):
    colors, presets = palettes()
    if preset not in presets:
        raise HTTPException(400, "无效配色方案")
    codes = presets[preset]["codes"]
    allowed = set(codes) if codes else None
    return [color for color in colors if allowed is None or color["code"] in allowed]


def quantize(image, cols, rows, palette):
    colors = read_colors(palette)
    pixels = np.asarray(image.resize((cols, rows), Image.Resampling.BOX))
    rgb = np.array([color["rgb"] for color in colors], dtype=np.int32)
    matrix = []
    counts = Counter()
    for row in pixels:
        distances = ((row[:, None, :3].astype(np.int32) - rgb[None, :, :]) ** 2).sum(axis=2)
        codes = [colors[index]["code"] if rgba[3] >= 64 else None
                 for index, rgba in zip(distances.argmin(axis=1), row)]
        counts.update(code for code in codes if code)
        matrix.append(codes)
    summary = [{**item, "count": counts[item["code"]]} for item in colors if counts[item["code"]]]
    return matrix, summary, counts.total()


def decode(data):
    try:
        with Image.open(io.BytesIO(data)) as source:
            original = ImageOps.exif_transpose(source)
            image = original.convert("RGBA")
            image.thumbnail((4096, 4096), Image.Resampling.LANCZOS)
            return image
    except (
        ValueError,
        UnidentifiedImageError,
        OSError,
        Image.DecompressionBombError,
    ) as exc:
        raise HTTPException(400, "无法解码图片，请尝试导出为 PNG 或 JPEG。") from exc


def as_png(image):
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


@router.post("/studio-api/images/convert")
def convert(file: UploadFile = File(...)):
    return Response(as_png(decode(file.file.read())), media_type="image/png")


def choose_board(width, height):
    if (width, height) in BOARDS:
        return width, height
    if width / height >= 1.22:
        return 104, 74
    return next(
        (shape for shape in BOARDS if min(shape) >= max(width, height)), (104, 104)
    )


@router.post("/studio-api/images/ai")
def automatic(
    file: UploadFile = File(...), palette: str = Form("221"), board: str = Form("auto")
):
    image = decode(file.file.read())
    targets = {f"{x}x{y}": (x, y) for x, y in BOARDS}
    if board != "auto" and board not in targets:
        raise HTTPException(400, "无效钉板尺寸")
    width, height = targets.get(board, choose_board(*image.size))
    scale = min(width / image.width, height / image.height)
    cols, rows = max(1, round(image.width * scale)), max(1, round(image.height * scale))
    start = time.monotonic()
    pixels, _, placed = quantize(image, cols, rows, palette)
    matrix = [[None] * width for _ in range(height)]
    left = (width - cols) // 2
    top = (height - rows) // 2
    for y, row in enumerate(pixels):
        matrix[y + top][left:left + cols] = row
    return {
        "engine": "color",
        "recognized": 0,
        "placed": placed,
        "width": width,
        "height": height,
        "palette": palette,
        "matrix": matrix,
        "recognitionMs": round((time.monotonic() - start) * 1000),
    }


@router.post("/api/recognize-grid")
def grid(
    file: UploadFile = File(...),
    rows: int = Form(...),
    cols: int = Form(...),
    palette_preset: str = Form("313"),
):
    if not 1 <= rows <= 104 or not 1 <= cols <= 104:
        raise HTTPException(400, "网格尺寸须在 1 至 104 格")
    start = time.monotonic()
    matrix, summary, placed = quantize(decode(file.file.read()), cols, rows, palette_preset)
    return {
        "engine": "color",
        "grid_size": {"width": cols, "height": rows},
        "pixel_matrix": matrix,
        "color_summary": summary,
        "total_beads": placed,
        "palette_preset": palette_preset,
        "recognition_ms": round((time.monotonic() - start) * 1000),
    }
