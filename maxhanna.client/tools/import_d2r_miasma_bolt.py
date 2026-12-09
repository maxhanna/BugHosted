"""Bake Miasma Bolt's projectile strip from the art the D2R extract ships for it.

The Warlock's bolts are HD particle systems. `hd/missiles/miasma_bolt_missile.json`
names `vfx/particles/missiles/chaos_miasma/vfx_chaos_miasma_bolt_missile.particles`
and no DCC, so unlike Fire Bolt or Holy Bolt there is no cel animation to import:
the bolt in Diablo II Resurrected is a lit mesh wrapped in churning smoke.

This tool rebuilds that strip from the same textures the particle system builds
the bolt out of, so the runtime plays the extract's own miasma art instead of
borrowing another skill's missile:

    pyro/T_FX_fire_plate_med_04.texture        the flame plate the mesh is lit by
    noise/T_FX_Noise_Cells_Conviction_glow_02  the hot cells inside the plate
    noise/T_FX_cloudnoise_dark_02.texture      the dark smoke around it
    mask/T_FX_grad_ChaosMissile_01.texture     the bolt's own soft edge mask
    gradient/T_FX_gradientMap_ChaosMissile_01  the ramp the bolt is coloured by

The frames are the arcs of one loop: the plate boils, the hot cells drift
through it, the smoke turns the other way and the core pulses, all sampled
through that gradient map so the colours are the game's own.

Output matches the rest of `assets/d2survivors/missiles`:

    missiles/d2-miasmabolt/0000.webp ...
    missiles/manifest.json                 (frame count, size, sources)

and the shared `src/app/d2survivors/d2-missile-assets.generated.ts` frame table.

Usage:
    python tools/import_d2r_miasma_bolt.py
    python tools/import_d2r_miasma_bolt.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

from import_d2r_holy_shield import decode_texture
from import_d2r_missiles import ASSET_ROOT, DEFAULT_FRAME_MS, write_generated_ts

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

RUNTIME_ID = "d2-miasmabolt"
FRAME_SIZE = 88
FRAME_COUNT = 12
BODY_RADIUS = 36
PUFFS = 7

TEXTURE_DIR = ("hd", "vfx", "textures")
TEXTURES = {
    "plate": ("pyro", "T_FX_fire_plate_med_04.texture"),
    "cells": ("noise", "T_FX_Noise_Cells_Conviction_glow_02.texture"),
    "smoke": ("noise", "T_FX_cloudnoise_dark_02.texture"),
    "edge": ("mask", "T_FX_grad_ChaosMissile_01.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}


def load_gray(source: Path, key: str) -> Image.Image:
    """One VFX texture's luminance: the masks keep their shape in RGB, not alpha."""
    return ImageOps.grayscale(decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES[key])))


def ramp_stops(gradient: Image.Image) -> np.ndarray:
    """The bolt's colour ramp, sampled across the gradient map's own first row."""
    stops = [
        np.array(gradient.getpixel((round((gradient.width - 1) * step / 23), 0))[:3], dtype=np.float64)
        for step in range(24)
    ]
    return np.array(stops)


def ramp_lookup(stops: np.ndarray, values: np.ndarray) -> np.ndarray:
    """Vectorised lookup into the ramp: 0 is its dark end, 1 its white hot end."""
    scaled = np.clip(values, 0.0, 1.0) * (len(stops) - 1)
    index = np.floor(scaled).astype(int)
    nxt = np.minimum(index + 1, len(stops) - 1)
    fraction = (scaled - index)[..., None]
    return stops[index] * (1 - fraction) + stops[nxt] * fraction


def rotate(array: np.ndarray, degrees: float) -> np.ndarray:
    image = Image.fromarray((np.clip(array, 0, 1) * 255).astype(np.uint8))
    return np.asarray(image.rotate(degrees, resample=Image.BICUBIC, expand=False), dtype=np.float64) / 255


def as_unit(image: Image.Image, size: int) -> np.ndarray:
    array = np.asarray(image.resize((size, size), Image.LANCZOS), dtype=np.float64) / 255
    return (array - array.min()) / (array.max() - array.min())


def drift(array: np.ndarray, shift_x: int, shift_y: int) -> np.ndarray:
    return np.roll(array, (shift_y, shift_x), axis=(0, 1))


def bake_frames(source: Path) -> list[Image.Image]:
    stops = ramp_stops(decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES["gradient"])))
    plate = as_unit(load_gray(source, "plate"), FRAME_SIZE)
    cells = as_unit(load_gray(source, "cells"), FRAME_SIZE)
    smoke = as_unit(load_gray(source, "smoke"), FRAME_SIZE * 2)
    smoke = np.asarray(
        Image.fromarray((smoke * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)),
        dtype=np.float64,
    ) / 255
    smoke = (smoke - smoke.min()) / (smoke.max() - smoke.min())
    smoke = smoke[:FRAME_SIZE, :FRAME_SIZE]
    # The bolt's own mask: a soft comet head that fades out from its left side.
    edge = as_unit(load_gray(source, "edge"), FRAME_SIZE)

    # The flame plate's cells are the bolt's body: a soft threshold keeps their
    # own torn edges instead of blurring them into a round cloud.
    flame = np.clip((plate - 0.40) / 0.34, 0, 1) ** 0.85
    # The hot cells sit inside the plate, so they read as the parts burning.
    hot = np.clip((cells - 0.42) / 0.40, 0, 1)

    yy, xx = np.mgrid[0:FRAME_SIZE, 0:FRAME_SIZE]
    centre = (FRAME_SIZE - 1) / 2
    distance = np.hypot(xx - centre, yy - centre)
    radius = distance / BODY_RADIUS
    outside = radius > 1.0
    radial = np.clip(1.0 - radius, 0, 1) ** 0.55
    # The extract's comet mask runs bright at its head and fades along the tail:
    # it lifts the head of the bolt without cutting the body away.
    head = 0.55 + 0.45 * edge
    core = np.exp(-((distance / (BODY_RADIUS * 0.26)) ** 2) * 2.4)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # The plate boils one way, the smoke turns the other: the flame keeps its
        # cells while the dark cloud rolls over them.
        boiled = rotate(flame, 14 * math.sin(phase) + 6)
        swirl = rotate(smoke, -30 - 210 * frame / FRAME_COUNT)
        cells_shifted = drift(hot, int(round(7 * math.cos(phase))), int(round(7 * math.sin(phase))))
        body = np.clip(0.95 * boiled + 0.40 * cells_shifted, 0, 1) * (0.50 + 0.85 * swirl)
        density = (body ** 0.80 * radial * head * 2.1) ** 0.9
        density = np.clip(density - 0.06, 0, 1)
        density[outside] = 0
        density[density < 0.04] = 0

        colour = ramp_lookup(stops, 0.20 + 0.72 * density)
        alpha = np.clip(density * 2.0, 0, 1) ** 0.75

        # The hot core is the bolt's head: bright, small, and pulsing with the boil.
        pulse = 0.70 + 0.30 * math.sin(phase)
        core_alpha = np.clip(core * pulse * 0.95, 0, 1)
        hot_colour = ramp_lookup(stops, np.full_like(density, 0.99))
        colour = colour * (1 - core_alpha[..., None]) + hot_colour * core_alpha[..., None]
        alpha = np.clip(alpha + core_alpha, 0, 1)

        # Loose smoke breaks off the rim, the trail of entropy the bolt leaves.
        for puff in range(PUFFS):
            angle = phase + puff * (2 * math.pi / PUFFS) + 0.35 * math.sin(phase * 2 + puff)
            reach = BODY_RADIUS * (0.80 + 0.30 * math.sin(phase * 3 + puff * 1.9))
            puff_x = centre + math.cos(angle) * reach
            puff_y = centre + math.sin(angle) * reach
            blob = np.exp(-(((xx - puff_x) ** 2 + (yy - puff_y) ** 2) / 26.0))
            strength = np.clip(blob * (0.42 + 0.30 * math.sin(phase * 2 + puff)), 0, 1)
            puff_colour = ramp_lookup(stops, np.full_like(density, 0.42))
            colour = colour * (1 - strength[..., None]) + puff_colour * strength[..., None]
            alpha = np.clip(alpha + strength * 0.55, 0, 1)

        pixels = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(pixels, "RGBA"))
    return frames


def write_frames(frames: list[Image.Image]) -> dict:
    output = ASSET_ROOT / RUNTIME_ID
    output.mkdir(parents=True, exist_ok=True)
    for stale in output.glob("*.webp"):
        stale.unlink()
    for index, frame in enumerate(frames):
        frame.save(output / f"{index:04d}.webp", "WEBP", lossless=True, method=6)
    return {
        "frames": len(frames),
        "encodedFrames": len(frames),
        "width": frames[0].width,
        "height": frames[0].height,
        "frameDirectory": RUNTIME_ID,
        "frameDurationMs": DEFAULT_FRAME_MS,
        "source": "d2r extract hd particle textures",
        "textureSet": [f"{folder}/{name}" for folder, name in TEXTURES.values()],
    }


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    parser.add_argument("--preview", type=Path, default=None, help="also write a contact sheet here")
    args = parser.parse_args(argv)

    frames = bake_frames(args.source)
    entry = write_frames(frames)

    if args.preview:
        sheet = Image.new("RGBA", (FRAME_SIZE * len(frames), FRAME_SIZE), (12, 10, 16, 255))
        for index, frame in enumerate(frames):
            sheet.alpha_composite(frame, (index * FRAME_SIZE, 0))
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(args.preview)
        print(f"preview: {args.preview}")

    manifest_path = ASSET_ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    manifest[RUNTIME_ID] = entry
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    write_generated_ts(manifest)

    print(f"{RUNTIME_ID}: {entry['frames']} frames {entry['width']}x{entry['height']} -> {ASSET_ROOT / RUNTIME_ID}")
    print(f"manifest: {manifest_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
