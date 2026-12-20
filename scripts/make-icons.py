#!/usr/bin/env python3
"""Generate the unified Rem 装机参谋 app icon (white + blue, no illustration).

One geometric source is rendered for every surface the app ships:
  * assets/icon.png / assets/icon.ico      (canonical source used by Electron)
  * build/icon.png / build/icon.ico        (electron-builder buildResources)
  * public/icons/*.png                     (existing web / PWA icon filenames)

Design: a 512px rounded square (22% radius) with a white -> #dbeafe diagonal
wash, a bold Segoe UI "R" filled with a #2563eb -> #3b82f6 -> #60a5fa gradient,
one 1px white inner highlight and one 1px #60a5fa rim. Only the five palette
colours (plus the in-between values produced by their gradients) are used.

Run:  python scripts/make-icons.py
It re-reads every written file and asserts size + blue/neutral hue.
"""
from __future__ import annotations

import colorsys
import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# --- palette (the only colours allowed) ------------------------------------
BLUE_DARK = (37, 99, 235)     # #2563eb
BLUE = (59, 130, 246)         # #3b82f6
BLUE_LIGHT = (96, 165, 250)   # #60a5fa
BLUE_PALE = (219, 234, 254)   # #dbeafe
WHITE = (255, 255, 255)       # #ffffff

CANVAS = 512
CORNER_RATIO = 0.22
SUPERSAMPLE = 4
GLYPH = "R"
GLYPH_HEIGHT = 304            # in the 512 design space (~59% of the canvas)
GLYPH_RAISE = 4               # optical centring, design px

ICO_SIZES = (16, 24, 32, 48, 64, 128, 256)
WEB_ICONS = (
    ("icon-512.png", 512),
    ("icon-192.png", 192),
    ("apple-touch-icon.png", 180),
    ("favicon-32.png", 32),
)

FONT_CANDIDATES = (
    r"C:\Windows\Fonts\segoeuib.ttf",   # Segoe UI Bold (Windows)
    r"C:\Windows\Fonts\arialbd.ttf",    # Arial Bold (Windows fallback)
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/Library/Fonts/Arial Bold.ttf",
)


# --- tiny helpers ----------------------------------------------------------
def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def gradient(size: int, stops) -> Image.Image:
    """Smooth diagonal gradient, built small and scaled up (fast + smooth)."""
    n = 128
    small = Image.new("RGB", (n, n))
    px = small.load()
    for y in range(n):
        for x in range(n):
            t = (x + y) / (2 * (n - 1))
            color = stops[-1][1]
            for i in range(len(stops) - 1):
                t0, c0 = stops[i]
                t1, c1 = stops[i + 1]
                if t0 <= t <= t1:
                    color = lerp(c0, c1, 0.0 if t1 == t0 else (t - t0) / (t1 - t0))
                    break
            px[x, y] = color
    return small.resize((size, size), Image.BICUBIC)


def rounded_mask(size: int, inset: int = 0) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle(
        [inset, inset, size - 1 - inset, size - 1 - inset],
        radius=int(round(size * CORNER_RATIO)) - inset,
        fill=255,
    )
    return mask


def load_font(target_px: int) -> ImageFont.FreeTypeFont:
    path = next((p for p in FONT_CANDIDATES if os.path.exists(p)), None)
    if path is None:
        raise SystemExit("No usable bold font found; install Segoe UI / Arial / DejaVu Sans Bold.")
    # Binary-search the point size whose cap bbox height is closest to target.
    lo, hi = 10, target_px * 2
    best = None
    while lo <= hi:
        mid = (lo + hi) // 2
        font = ImageFont.truetype(path, mid)
        box = font.getbbox(GLYPH)
        h = box[3] - box[1]
        if best is None or abs(h - target_px) < abs(best[1] - target_px):
            best = (font, h, box)
        if h < target_px:
            lo = mid + 1
        else:
            hi = mid - 1
    return best[0]


def glyph_mask(size: int) -> Image.Image:
    """Mask of the R, optically centred in a 512-design-space canvas."""
    scale = size / CANVAS
    font = load_font(int(round(GLYPH_HEIGHT * scale)))
    box = font.getbbox(GLYPH)
    w, h = box[2] - box[0], box[3] - box[1]
    mask = Image.new("L", (size, size), 0)
    x = (size - w) / 2 - box[0]
    y = (size - h) / 2 - box[1] - GLYPH_RAISE * scale
    ImageDraw.Draw(mask).text((x, y), GLYPH, font=font, fill=255)
    return mask


def glyph_gradient(size: int, mask: Image.Image) -> Image.Image:
    """Diagonal palette gradient mapped onto the glyph's own bbox."""
    bbox = mask.getbbox()
    x0, y0, x1, y1 = bbox
    n = 256
    stops = ((0.0, BLUE_DARK), (0.58, BLUE), (1.0, BLUE_LIGHT))
    small = Image.new("RGBA", (n, n))
    px = small.load()
    for yy in range(n):
        gy = y0 + (y1 - y0) * yy / (n - 1)
        for xx in range(n):
            gx = x0 + (x1 - x0) * xx / (n - 1)
            t = 0.42 * (gx - x0) / max(1, x1 - x0) + 0.58 * (gy - y0) / max(1, y1 - y0)
            color = stops[-1][1]
            for i in range(len(stops) - 1):
                t0, c0 = stops[i]
                t1, c1 = stops[i + 1]
                if t0 <= t <= t1:
                    color = lerp(c0, c1, 0.0 if t1 == t0 else (t - t0) / (t1 - t0))
                    break
            px[xx, yy] = color
    return small.resize((size, size), Image.BICUBIC)


# --- master artwork --------------------------------------------------------
def render_master():
    """Return (opaque RGB artwork, rounded-square alpha mask).

    Keeping colour and alpha separate means downsampling never blends the
    artwork with transparent black, so no cyan/magenta fringes can appear.
    """
    size = CANVAS * SUPERSAMPLE
    art = gradient(size, ((0.0, WHITE), (1.0, BLUE_PALE)))
    mask = glyph_mask(size)
    art.paste(glyph_gradient(size, mask).convert("RGB"), (0, 0), mask)
    return art, rounded_mask(size)


def finish(art: Image.Image, mask: Image.Image, size: int) -> Image.Image:
    """Downsample, add the crisp 1px rim + 1px inner highlight, apply alpha."""
    rgb = art.resize((size, size), Image.LANCZOS)
    alpha = mask.resize((size, size), Image.LANCZOS)
    d = ImageDraw.Draw(rgb)
    radius = max(2, int(round(size * CORNER_RATIO)))
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius,
                        outline=(186, 214, 252), width=1)
    d.rounded_rectangle([1, 1, size - 2, size - 2], radius=max(1, radius - 1),
                        outline=WHITE, width=1)
    img = rgb.convert("RGBA")
    img.putalpha(alpha)
    return img


# --- outputs ---------------------------------------------------------------
def save_outputs(art: Image.Image, mask: Image.Image):
    assets = os.path.join(ROOT, "assets")
    build = os.path.join(ROOT, "build")
    web = os.path.join(ROOT, "public", "icons")
    for d in (assets, build, web):
        os.makedirs(d, exist_ok=True)

    frames = {s: finish(art, mask, s) for s in (512,) + ICO_SIZES + tuple(s for _, s in WEB_ICONS)}

    frames[512].save(os.path.join(assets, "icon.png"), "PNG")
    frames[512].save(os.path.join(build, "icon.png"), "PNG")

    ico_base = frames[256]
    append = [frames[s] for s in ICO_SIZES if s != 256]
    ico_base.save(
        os.path.join(assets, "icon.ico"),
        format="ICO",
        sizes=[(s, s) for s in ICO_SIZES],
        append_images=append,
    )
    ico_base.save(
        os.path.join(build, "icon.ico"),
        format="ICO",
        sizes=[(s, s) for s in ICO_SIZES],
        append_images=append,
    )

    for name, s in WEB_ICONS:
        frames[s].save(os.path.join(web, name), "PNG")
    return frames


# --- verification ----------------------------------------------------------
def check_pixels(img: Image.Image, label: str):
    rgba = img.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    checked = 0
    dominant = {}
    violations = []
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 16:
                continue
            checked += 1
            hh, ss, vv = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            hue = hh * 360
            key = (r // 16 * 16, g // 16 * 16, b // 16 * 16)
            entry = dominant.setdefault(key, [0, 0, 0, 0])
            entry[0] += 1
            entry[1] += r
            entry[2] += g
            entry[3] += b
            blue_zone = 200 <= hue <= 240 and ss >= 0.10
            near_neutral = ss < 0.10
            if not (blue_zone or near_neutral):
                if len(violations) < 8:
                    violations.append((x, y, (r, g, b, a), round(hue, 1), round(ss, 3)))
    if violations:
        raise AssertionError(f"{label}: non blue/neutral pixels: {violations}")
    key, (cnt, rs, gs, bs) = max(dominant.items(), key=lambda kv: kv[1][0])
    main = (round(rs / cnt), round(gs / cnt), round(bs / cnt))
    hh, ss, _ = colorsys.rgb_to_hsv(*(c / 255 for c in main))
    return {
        "checked": checked,
        "dominant": "#%02x%02x%02x" % main,
        "dominant_hue": round(hh * 360),
        "dominant_sat": round(ss, 3),
    }


def verify(frames):
    expected = {
        os.path.join(ROOT, "assets", "icon.png"): 512,
        os.path.join(ROOT, "build", "icon.png"): 512,
    }
    for name, s in WEB_ICONS:
        expected[os.path.join(ROOT, "public", "icons", name)] = s

    report = []
    for path, want in expected.items():
        with Image.open(path) as im:
            got = im.size
            stats = check_pixels(im, os.path.relpath(path, ROOT))
        assert got == (want, want), f"{path}: expected {want}x{want}, got {got}"
        assert im.mode in ("RGBA", "RGB"), f"{path}: unexpected mode {im.mode}"
        report.append((os.path.relpath(path, ROOT), im.mode, got, stats))

    for path in (os.path.join(ROOT, "assets", "icon.ico"), os.path.join(ROOT, "build", "icon.ico")):
        with Image.open(path) as ico:
            sizes = sorted(ico.info.get("sizes", []))
            assert sizes == [(s, s) for s in ICO_SIZES], f"{path}: sizes {sizes}"
            for s in ICO_SIZES:
                frame = ico.ico.getimage((s, s)).convert("RGBA")
                assert frame.size == (s, s), f"{path}: frame {s} is {frame.size}"
                check_pixels(frame, f"{os.path.basename(path)}[{s}]")
        report.append((os.path.relpath(path, ROOT), "ICO", tuple(ICO_SIZES), None))

    # 32px legibility evidence: the R must still own a solid blue core.
    small = frames[32].convert("RGBA")
    blue_px = 0
    opaque = 0
    px = small.load()
    for y in range(small.height):
        for x in range(small.width):
            _r, _g, _b, a = px[x, y]
            if a > 128:
                opaque += 1
                if _b > _r + 80 and _b > 140:   # glyph blues only, not the #dbeafe wash
                    blue_px += 1
    assert blue_px > 0.12 * opaque, f"32px icon loses the glyph ({blue_px}/{opaque} blue)"
    report.append(("32px ink coverage", f"{blue_px}/{opaque} strong-blue px", None, None))
    return report


def main():
    art, mask = render_master()
    frames = save_outputs(art, mask)
    report = verify(frames)
    print("unified white/blue icon generated")
    for row in report:
        print("  ", row)


if __name__ == "__main__":
    try:
        main()
    except AssertionError as exc:
        print("ICON CHECK FAILED:", exc, file=sys.stderr)
        raise
