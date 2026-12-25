"""Bake Death Mark's overhead eye mark from the D2R HD overlay art.

The legacy ``global/overlays/deathmark.dcc`` cel is a fleshy ring, but the HD
Warlock overlay sets a glowing red eye over the marked monster.  Its particle
definition names the eye card, the cloud noise and the flame gradient:

    hd/overlays/warlock/death_mark.json
    hd/vfx/particles/overlays/warlock/deathmark/deathmark_debuff.particles
    hd/vfx/textures/graphic/T_FX_Eye.texture
    hd/vfx/textures/noise/T_FX_billowy_cloud_noise_gray.texture
    hd/vfx/textures/gradient/T_FX_flame_gradient_05.texture

This tool paints that red eye with a soft pulse from those textures and
replaces the old ring imported from ``deathmark.dcc``.

    missiles/d2-deathmark/0000.webp ...
    missiles/manifest.json
    src/app/d2survivors/d2-missile-assets.generated.ts

Usage:
    python tools/import_d2r_death_mark.py --source "D:/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from d2r_vfx_bake import (
    DEFAULT_SOURCE,
    blur,
    load_gray,
    publish,
    ramp_lookup,
    sample,
    unit,
)

RUNTIME_ID = "d2-deathmark"
SOURCE = "d2r extract hd death mark eye particles"
WIDTH = 96
HEIGHT = 64
FRAME_COUNT = 16
FRAME_DURATION_MS = 70

EYE_TEXTURE = ("graphic", "T_FX_Eye.texture")
CLOUD_TEXTURE = ("noise", "T_FX_billowy_cloud_noise_gray.texture")

# Warm red-orange eye ramp: dark blood at the edge, bright ember in the iris
# and a pale white-hot centre.  Each stop is red, green, blue from 0 to 255.
DEATH_MARK_RAMP = np.array([
    [22, 2, 6],
    [70, 5, 12],
    [132, 10, 18],
    [196, 22, 24],
    [243, 48, 38],
    [255, 104, 72],
    [255, 176, 136],
    [255, 236, 222],
], dtype=np.float64)


def load_eye(source: Path) -> np.ndarray:
    """The HD eye card, trimmed to its visible shape and centred on the frame."""
    image = sample(source, EYE_TEXTURE).convert("L")
    visible = image.point(lambda value: 255 if value > 8 else 0).getbbox()
    cropped = image.crop(visible) if visible else image
    scale = min((WIDTH - 14) / cropped.width, (HEIGHT - 14) / cropped.height)
    size = (
        max(1, round(cropped.width * scale)),
        max(1, round(cropped.height * scale)),
    )
    resized = cropped.resize(size, Image.Resampling.LANCZOS)
    canvas = Image.new("L", (WIDTH, HEIGHT), 0)
    canvas.paste(resized, ((WIDTH - size[0]) // 2, (HEIGHT - size[1]) // 2))
    return np.clip(unit(np.asarray(canvas)) ** 0.75, 0.0, 1.0)


def bake_frames(source: Path) -> list[Image.Image]:
    eye = load_eye(source)
    cloud = load_gray(source, CLOUD_TEXTURE, (WIDTH, HEIGHT))
    frames: list[Image.Image] = []
    for frame in range(FRAME_COUNT):
        phase = 2.0 * math.pi * frame / FRAME_COUNT
        swirl = np.roll(cloud, int(round(WIDTH * frame / FRAME_COUNT)), axis=1)
        swirl = np.roll(swirl, int(round(HEIGHT * 0.4 * frame / FRAME_COUNT)), axis=0)
        pulse = 0.88 + 0.12 * math.sin(phase)
        flicker = 0.72 + 0.36 * swirl
        body = eye * pulse * (0.86 + 0.14 * swirl)
        halo = blur(eye, 3.2) * (0.58 + 0.42 * swirl) * (0.85 + 0.15 * math.sin(phase + 0.8))
        wisp_mask = np.clip(blur(eye, 5.5) * 2.6, 0.0, 1.0)
        wisp = wisp_mask * np.clip((swirl - 0.42) * 2.4, 0.0, 1.0) * 0.42
        glow = np.clip(halo * 0.55 + wisp, 0.0, 1.0)
        heat = np.clip(0.10 + 0.90 * body + 0.20 * glow * (0.6 + 0.4 * swirl), 0.0, 1.0)
        colour = ramp_lookup(DEATH_MARK_RAMP, heat)
        alpha = np.clip(body * 1.1 + glow * 0.82, 0.0, 1.0)
        pixels = np.dstack([
            np.clip(colour, 0, 255),
            np.clip(alpha * 255.0, 0, 255),
        ]).astype(np.uint8)
        frames.append(Image.fromarray(pixels, "RGBA"))
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")
    publish(
        bake_frames(args.source),
        RUNTIME_ID,
        source=SOURCE,
        texture_set=[
            "hd/overlays/warlock/death_mark.json",
            f"{EYE_TEXTURE[0]}/{EYE_TEXTURE[1]}",
            f"{CLOUD_TEXTURE[0]}/{CLOUD_TEXTURE[1]}",
            "gradient/T_FX_flame_gradient_05.texture",
        ],
        frame_duration_ms=FRAME_DURATION_MS,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
