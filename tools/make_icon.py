#!/usr/bin/env python3
"""
Generate a crisp multi-resolution Windows .ico application icon for
Yu-Gi-Oh! Ultimate Masters: WCT 2006 HD.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

BASE_DIR = Path(__file__).resolve().parent.parent
SRC_PNG = BASE_DIR / "assets" / "wct2006_hd.png"
OUT_ICO = BASE_DIR / "assets" / "wct2006_hd.ico"
OUT_FAVICON = BASE_DIR / "public" / "favicon.ico"
OUT_PUBLIC_PNG = BASE_DIR / "public" / "assets" / "wct2006_hd.png"
ICON_SIZES = [256, 128, 64, 48, 32, 24, 16]


def render_icon(size: int = 512) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = int(size * 0.06)
    r = int(size * 0.2)
    # Dark obsidian rounded card/shield base
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=r,
        fill=(10, 16, 34, 255),
        outline=(245, 196, 81, 255),
        width=max(4, int(size * 0.035)),
    )

    # Inner subtle cyan accent ring
    c = size // 2
    ring_r = int(size * 0.34)
    draw.ellipse(
        [c - ring_r, c - ring_r, c + ring_r, c + ring_r],
        outline=(56, 189, 248, 170),
        width=max(2, int(size * 0.018)),
    )

    # Inverted golden Millennium Puzzle pyramid
    top_y = int(size * 0.24)
    bot_y = int(size * 0.80)
    left_x = int(size * 0.20)
    right_x = int(size * 0.80)
    draw.polygon(
        [(left_x, top_y), (right_x, top_y), (c, bot_y)],
        fill=(217, 152, 34, 255),
        outline=(253, 224, 71, 255),
    )

    # Inner shadow bevel on pyramid
    draw.polygon(
        [(c, top_y + int(size * 0.03)), (right_x - int(size * 0.04), top_y + int(size * 0.03)), (c, bot_y - int(size * 0.04))],
        fill=(180, 118, 20, 255),
    )

    # Eye of Anubis center ring
    eye_y = int(size * 0.44)
    eye_r = int(size * 0.078)
    draw.ellipse(
        [c - eye_r, eye_y - eye_r, c + eye_r, eye_y + eye_r],
        fill=(10, 16, 34, 255),
        outline=(56, 189, 248, 255),
        width=max(2, int(size * 0.02)),
    )
    pupil_r = int(size * 0.028)
    draw.ellipse(
        [c - pupil_r, eye_y - pupil_r, c + pupil_r, eye_y + pupil_r],
        fill=(253, 224, 71, 255),
    )

    # Top ring loop
    loop_r = int(size * 0.055)
    loop_y = int(size * 0.17)
    draw.ellipse(
        [c - loop_r, loop_y - loop_r, c + loop_r, loop_y + loop_r],
        outline=(253, 224, 71, 255),
        width=max(2, int(size * 0.022)),
    )

    return img


def _build_mipmap(master: Image.Image, size: int) -> Image.Image:
    cur = master
    while cur.width > size * 2:
        cur = cur.resize((cur.width // 2, cur.height // 2), Image.Resampling.LANCZOS)
    img = cur.resize((size, size), Image.Resampling.LANCZOS)
    if size <= 64:
        r, g, b, a = img.split()
        rgb = Image.merge("RGB", (r, g, b)).filter(
            ImageFilter.UnsharpMask(radius=0.75, percent=55 if size >= 32 else 70, threshold=4)
        )
        r2, g2, b2 = rgb.split()
        img = Image.merge("RGBA", (r2, g2, b2, a))
    return img


def main() -> None:
    OUT_ICO.parent.mkdir(parents=True, exist_ok=True)
    master = Image.open(SRC_PNG).convert("RGBA") if SRC_PNG.is_file() else render_icon(512)
    frames = [_build_mipmap(master, s) for s in ICON_SIZES]
    frames[0].save(OUT_ICO, format="ICO", append_images=frames[1:])
    OUT_FAVICON.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(OUT_FAVICON, format="ICO", append_images=frames[1:])
    OUT_PUBLIC_PNG.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(OUT_PUBLIC_PNG, format="PNG", optimize=True)
    print(f"Generated icon: {OUT_ICO} ({OUT_ICO.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
