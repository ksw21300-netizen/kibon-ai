#!/usr/bin/env python3
"""Photo filter / retouch script for Kibon Chat (Pillow).

Usage:
  edit_image.py <input> <output> [--preset tough] [--params '{"contrast":1.2}']

Prints a single JSON object to stdout: {"ok": true, "width": ..., "applied": {...}}
"""

import argparse
import json
import sys
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageEnhance, ImageOps
except Exception as exc:  # pragma: no cover
    print(json.dumps({"ok": False, "error": f"Pillow를 불러올 수 없습니다: {exc}"}))
    sys.exit(1)

PRESETS = {
    # 터프/드라마틱: 강한 대비, 진한 색, 날카로움, 약간 어둡고 따뜻한 비네트
    "tough": {"contrast": 1.38, "saturation": 1.18, "sharpness": 1.9, "brightness": 0.96, "warmth": 0.08, "vignette": 0.38},
    "dramatic": {"contrast": 1.5, "saturation": 1.2, "sharpness": 1.7, "brightness": 0.94, "warmth": -0.08, "vignette": 0.5},
    "vivid": {"contrast": 1.12, "saturation": 1.5, "sharpness": 1.5, "brightness": 1.02, "warmth": 0.03, "vignette": 0.0},
    "warm": {"contrast": 1.05, "saturation": 1.12, "sharpness": 1.1, "brightness": 1.04, "warmth": 0.25, "vignette": 0.0},
    "cool": {"contrast": 1.08, "saturation": 1.08, "sharpness": 1.15, "brightness": 1.0, "warmth": -0.25, "vignette": 0.0},
    "bw": {"contrast": 1.3, "saturation": 0.0, "sharpness": 1.4, "brightness": 1.0, "warmth": 0.0, "vignette": 0.28, "grain": 6.0},
    "vintage": {"contrast": 0.9, "saturation": 0.72, "sharpness": 0.95, "brightness": 1.05, "warmth": 0.22, "vignette": 0.35, "grain": 10.0, "fade": 0.12},
    "soft": {"contrast": 0.92, "saturation": 1.05, "sharpness": 0.85, "brightness": 1.06, "warmth": 0.06, "vignette": 0.0},
    "clean": {"contrast": 1.06, "saturation": 1.06, "sharpness": 1.25, "brightness": 1.03, "warmth": 0.0, "vignette": 0.0},
}

DEFAULTS = {
    "brightness": 1.0,
    "contrast": 1.0,
    "saturation": 1.0,
    "sharpness": 1.0,
    "warmth": 0.0,
    "vignette": 0.0,
    "grain": 0.0,
    "fade": 0.0,
}

LIMITS = {
    "brightness": (0.4, 1.6),
    "contrast": (0.4, 2.0),
    "saturation": (0.0, 2.0),
    "sharpness": (0.3, 3.0),
    "warmth": (-0.5, 0.5),
    "vignette": (0.0, 0.8),
    "grain": (0.0, 30.0),
    "fade": (0.0, 0.4),
}


def clamp(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(value)))


def apply_warmth(img: Image.Image, amount: float) -> Image.Image:
    if abs(amount) < 1e-3:
        return img
    r, g, b = img.split()
    rf = 1 + amount * 0.28
    gf = 1 + amount * 0.06
    bf = 1 - amount * 0.28
    r = r.point(lambda v: min(255, int(v * rf)))
    g = g.point(lambda v: min(255, int(v * gf)))
    b = b.point(lambda v: max(0, int(v * bf)))
    return Image.merge("RGB", (r, g, b))


def apply_fade(img: Image.Image, amount: float) -> Image.Image:
    if amount <= 0:
        return img
    lut = [int(amount * 255 + v * (1 - amount)) for v in range(256)]
    return img.point(lut * 3)


def apply_vignette(img: Image.Image, strength: float) -> Image.Image:
    if strength <= 0:
        return img
    w, h = img.size
    sw, sh = max(2, int(w * 0.35)), max(2, int(h * 0.35))
    cx, cy = (sw - 1) / 2, (sh - 1) / 2
    mask = Image.new("L", (sw, sh))
    px = mask.load()
    for y in range(sh):
        dy = ((y - cy) / max(cy, 1)) ** 2
        for x in range(sw):
            dx = ((x - cx) / max(cx, 1)) ** 2
            r = ((dx + dy) ** 0.5) / 1.4142
            t = max(0.0, min(1.0, (r - 0.25) / 0.75))
            t = t * t * (3 - 2 * t)
            px[x, y] = int(255 * (1 - strength * t))
    mask = mask.resize((w, h), Image.Resampling.BICUBIC).convert("RGB")
    return ImageChops.multiply(img, mask)


def apply_grain(img: Image.Image, amount: float) -> Image.Image:
    if amount <= 0:
        return img
    noise = Image.effect_noise(img.size, amount * 3.0).convert("L")
    noise_rgb = Image.merge("RGB", (noise, noise, noise))
    return ImageChops.add(img, noise_rgb, 1.0, -128)


def edit_image(input_path: Path, output_path: Path, preset: str, custom: dict) -> dict:
    with Image.open(input_path) as src:
        img = ImageOps.exif_transpose(src)
        img = img.convert("RGB")
    # Cap very large photos for speed / file size
    max_side = 2560
    if max(img.size) > max_side:
        ratio = max_side / max(img.size)
        img = img.resize((max(1, round(img.width * ratio)), max(1, round(img.height * ratio))), Image.Resampling.LANCZOS)

    values = dict(DEFAULTS)
    if preset and preset != "none":
        if preset not in PRESETS:
            raise ValueError(f"알 수 없는 프리셋: {preset} (사용 가능: {', '.join(PRESETS)})")
        values.update(PRESETS[preset])
    grayscale = bool(custom.pop("grayscale", False)) if isinstance(custom, dict) else False
    for key, val in (custom or {}).items():
        if key in LIMITS and val is not None:
            try:
                values[key] = clamp(val, *LIMITS[key])
            except (TypeError, ValueError):
                pass
    if grayscale:
        values["saturation"] = 0.0

    if grayscale:
        img = ImageOps.grayscale(img).convert("RGB")
    img = ImageEnhance.Brightness(img).enhance(values["brightness"])
    img = ImageEnhance.Contrast(img).enhance(values["contrast"])
    img = ImageEnhance.Color(img).enhance(values["saturation"])
    img = apply_fade(img, values["fade"])
    img = apply_warmth(img, values["warmth"])
    img = ImageEnhance.Sharpness(img).enhance(values["sharpness"])
    img = apply_grain(img, values["grain"])
    img = apply_vignette(img, values["vignette"])

    output_path.parent.mkdir(parents=True, exist_ok=True)
    ext = output_path.suffix.lower()
    if ext in (".jpg", ".jpeg"):
        img.save(output_path, "JPEG", quality=92, optimize=True)
    elif ext == ".webp":
        img.save(output_path, "WEBP", quality=92)
    else:
        img.save(output_path, "PNG")

    return {
        "ok": True,
        "width": img.width,
        "height": img.height,
        "preset": preset or "none",
        "grayscale": grayscale,
        "applied": {k: round(v, 3) for k, v in values.items()},
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("input")
    parser.add_argument("output")
    parser.add_argument("--preset", default="")
    parser.add_argument("--params", default="{}")
    args = parser.parse_args()

    try:
        custom = json.loads(args.params or "{}")
        if not isinstance(custom, dict):
            custom = {}
        result = edit_image(Path(args.input), Path(args.output), args.preset, custom)
        print(json.dumps(result, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        sys.exit(1)


if __name__ == "__main__":
    main()
