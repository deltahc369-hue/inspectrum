#!/usr/bin/env python3
"""Membuat ikon PNG ekstensi Inspectrum.

Jalankan dari root repo:
    python3 tools/make_icons.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"
MASTER = 1024
SIZES = (16, 32, 48, 128, 256)


def lerp(a: int, b: int, t: float) -> int:
    return round(a + (b - a) * t)


def gradient(size: int) -> Image.Image:
    image = Image.new("RGBA", (size, size))
    draw = ImageDraw.Draw(image)
    start = (37, 99, 235)   # blue-600
    end = (124, 58, 237)    # violet-600
    for y in range(size):
        t = y / (size - 1)
        # gradient diagonal sederhana: campur vertikal dengan sedikit horizontal.
        color = tuple(lerp(start[i], end[i], min(1.0, t * 0.82 + 0.12)) for i in range(3))
        draw.line([(0, y), (size, y)], fill=color + (255,))
    # highlight lembut di kiri atas
    glow = Image.new("L", (size, size), 0)
    glow_draw = ImageDraw.Draw(glow)
    glow_draw.ellipse((-size * 0.25, -size * 0.35, size * 0.75, size * 0.55), fill=80)
    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.08))
    white = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    white.putalpha(glow)
    image = Image.alpha_composite(image, white)
    return image


def build_master() -> Image.Image:
    size = MASTER
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    # Latar rounded square.
    mask = Image.new("L", (size, size), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.rounded_rectangle((16, 16, size - 16, size - 16), radius=224, fill=255)
    bg = gradient(size)
    canvas.paste(bg, (0, 0), mask)

    draw = ImageDraw.Draw(canvas)
    green = (61, 220, 132, 255)
    dark = (12, 20, 32, 255)
    white = (255, 255, 255, 255)

    # Kepala Android (dome + dagu).
    draw.pieslice((216, 214, 808, 682), start=180, end=360, fill=green)
    draw.rounded_rectangle((216, 430, 808, 536), radius=72, fill=green)

    # Antena.
    width = 16
    draw.line([(360, 268), (312, 210)], fill=green, width=width)
    draw.line([(664, 268), (712, 210)], fill=green, width=width)
    for x, y in ((312, 210), (712, 210)):
        draw.ellipse((x - width / 2, y - width / 2, x + width / 2, y + width / 2), fill=green)

    # Mata.
    eye_r = 26
    for x in (424, 600):
        draw.ellipse((x - eye_r, 388 - eye_r, x + eye_r, 388 + eye_r), fill=dark)

    # Kaca pembesar.
    lens_bbox = (512, 486, 856, 830)
    lens_width = 42
    draw.ellipse(lens_bbox, outline=white, width=lens_width)
    # kilau lensa
    draw.arc((548, 522, 820, 794), start=205, end=280, fill=(255, 255, 255, 150), width=14)
    # gagang
    draw.line([(790, 764), (900, 874)], fill=white, width=58)
    for x, y in ((790, 764), (900, 874)):
        draw.ellipse((x - 29, y - 29, x + 29, y + 29), fill=white)

    # Inner border tipis.
    border = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    border_draw = ImageDraw.Draw(border)
    border_draw.rounded_rectangle((17, 17, size - 17, size - 17), radius=223, outline=(255, 255, 255, 44), width=4)
    canvas = Image.alpha_composite(canvas, border)
    return canvas


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    master = build_master()
    master.save(ROOT / "tools" / "icon-master.png")
    for size in SIZES:
        resized = master.resize((size, size), Image.LANCZOS)
        resized.save(OUT / f"icon{size}.png", optimize=True)
        print(f"icons/icon{size}.png")
    print("Selesai. Master ada di tools/icon-master.png (tidak dipakai manifest).")


if __name__ == "__main__":
    main()
