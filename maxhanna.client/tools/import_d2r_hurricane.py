"""Bake Hurricane's swirling field from the art the D2R extract ships for it.

`hd/missiles/expansion_hurricane_swoosh.json` runs
`hd/vfx/particles/missiles/expansion_hurricane_swoosh/vfx_hurricane_swoosh.particles`.
The HD system is a ring of dust and wind billows around the caster: it draws
from `T_FX_Brown_Dust_Gradient_03`, `T_FX_smokey_01`,
`T_FX_Noise_wavelets_sideways_01`, `T_FX_CloudyGradient_Mask_04` and
`T_FX_Dirt_01`.  The extract has no single DCC for that whole field, so the
frames are baked here in the game's isometric ground ellipse, with the dust,
wind streaks and grit circling a clear centre so the hero stays readable.

    missiles/d2-hurricane/0000.webp ...      the looping frame strip
    missiles/manifest.json                    (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_hurricane.py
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
    load_gray,
    load_ramp,
    publish,
    ramp_lookup,
)

RUNTIME_ID = "d2-hurricane"
FRAME_WIDTH = 320
FRAME_HEIGHT = 160
FRAME_COUNT = 32
FRAME_DURATION_MS = 60

# The field fills a 2:1 isometric ground ellipse (world circle on screen).
ELLIPSE_RX = 150.0
ELLIPSE_RY = 75.0
ELLIPSE_CX = FRAME_WIDTH / 2.0
ELLIPSE_CY = FRAME_HEIGHT / 2.0

TEXTURES = {
    "ramp": ("gradient", "T_FX_Brown_Dust_Gradient_03.texture"),
    "smoke": ("noise", "T_FX_smokey_01.texture"),
    "wavelets": ("noise", "T_FX_Noise_wavelets_sideways_01.texture"),
    "clouds": ("mask", "T_FX_CloudyGradient_Mask_04.texture"),
    "grit": ("noise", "T_FX_Dirt_01.texture"),
}

ICE_HIGHLIGHT = np.array([232.0, 246.0, 255.0])


def tile_sample(texture: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Bilinear sample of a normalised 2D texture with wrap-around tiling."""
    height, width = texture.shape
    x = np.mod(u, 1.0) * width
    y = np.mod(v, 1.0) * height
    x0 = np.floor(x).astype(int) % width
    y0 = np.floor(y).astype(int) % height
    x1 = (x0 + 1) % width
    y1 = (y0 + 1) % height
    fx = x - np.floor(x)
    fy = y - np.floor(y)
    top = texture[y0, x0] * (1.0 - fx) + texture[y0, x1] * fx
    bottom = texture[y1, x0] * (1.0 - fx) + texture[y1, x1] * fx
    return top * (1.0 - fy) + bottom * fy


def bake_frames(source: Path) -> list[Image.Image]:
    size = (512, 512)
    ramp = load_ramp(source, TEXTURES["ramp"])
    smoke_tex = load_gray(source, TEXTURES["smoke"], size)
    wavelet_tex = load_gray(source, TEXTURES["wavelets"], size)
    cloud_tex = load_gray(source, TEXTURES["clouds"], size)

    yy, xx = np.mgrid[0:FRAME_HEIGHT, 0:FRAME_WIDTH]
    x = (xx + 0.5 - ELLIPSE_CX) / ELLIPSE_RX
    y = (yy + 0.5 - ELLIPSE_CY) / ELLIPSE_RY
    radius = np.hypot(x, y)
    theta = np.arctan2(y, x)

    # Clear the middle so the hero reads through the storm, and fade the rim.
    outer = np.clip(1.0 - radius, 0.0, 1.0) ** 0.72
    inner = np.clip((radius - 0.05) / 0.22, 0.0, 1.0) ** 0.85
    radial = outer * inner

    frames: list[Image.Image] = []
    for frame in range(FRAME_COUNT):
        phase = 2.0 * math.pi * frame / FRAME_COUNT
        spin = theta / (2.0 * math.pi) - frame / FRAME_COUNT

        # Curved wind bands: integer cycles around the ring keep the loop seamless.
        band_v = spin * 3.0 + radius * 1.20
        band_u = radius * 1.55 + 0.11 * np.sin(theta * 3.0 - phase)
        wind = tile_sample(wavelet_tex, band_u, band_v)
        band_v2 = spin * 5.0 - radius * 1.75 + 0.37
        band_u2 = radius * 2.35 + 0.08 * np.sin(theta * 4.0 - phase)
        wind2 = tile_sample(wavelet_tex, band_u2, band_v2)
        streaks = np.clip(0.72 * wind + 0.44 * wind2, 0.0, 1.0)

        # Billowing dust turns with the field.
        cos_p, sin_p = math.cos(phase), math.sin(phase)
        smoke_u = (x * cos_p - y * sin_p) * 0.88 + 0.17
        smoke_v = (x * sin_p + y * cos_p) * 0.88 + 0.43
        smoke = tile_sample(smoke_tex, smoke_u, smoke_v)
        cloud_u = (-x * cos_p - y * sin_p) * 1.15 + 0.61
        cloud_v = (-x * sin_p + y * cos_p) * 1.15 + 0.09
        clouds = tile_sample(cloud_tex, cloud_u, cloud_v)

        # Grit and leaf-like flecks thrown around the outer band.
        grit_u = radius * 2.6 + 0.4 * spin + 0.23
        grit_v = spin * 7.0 + radius * 1.5
        grit_sample = tile_sample(wavelet_tex, grit_u, grit_v)
        grit = np.clip((grit_sample - 0.58) / 0.24, 0.0, 1.0)

        body = radial * (
            0.26 * clouds
            + 0.46 * smoke * (0.55 + 0.75 * streaks)
            + 0.78 * np.clip(streaks - 0.22, 0.0, 1.0) ** 1.15 * (0.5 + 0.5 * smoke)
        )
        flecks = radial * grit * (0.3 + 0.7 * clouds) * 0.55
        density = np.clip(body + flecks, 0.0, 1.0)

        tone = np.clip(0.12 + 0.84 * np.clip(density * 1.35, 0.0, 1.0), 0.0, 1.0)
        colour = ramp_lookup(ramp, tone)
        glint = np.clip((streaks - 0.35) * smoke * 0.85, 0.0, 1.0)
        colour = colour + ICE_HIGHLIGHT[None, None, :] * (glint * 0.35)[..., None]
        alpha = np.clip(density * 1.12, 0.0, 1.0) ** 0.9

        pixels = np.dstack([
            np.clip(colour, 0.0, 255.0),
            np.clip(alpha * 255.0, 0.0, 255.0),
        ]).astype(np.uint8)
        frames.append(Image.fromarray(pixels, "RGBA"))
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    parser.add_argument("--preview", type=Path, default=None, help="Optional contact sheet output path")
    args = parser.parse_args(argv)

    frames = bake_frames(args.source)
    publish(
        frames,
        RUNTIME_ID,
        source="d2r extract hd hurricane particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
        frame_duration_ms=FRAME_DURATION_MS,
    )
    if args.preview is not None:
        columns = 4
        rows = (len(frames) + columns - 1) // columns
        sheet = Image.new("RGBA", (FRAME_WIDTH * columns, FRAME_HEIGHT * rows), (26, 32, 40, 255))
        for index, frame in enumerate(frames):
            sheet.alpha_composite(frame, ((index % columns) * FRAME_WIDTH, (index // columns) * FRAME_HEIGHT))
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(args.preview)
        print(f"preview: {args.preview}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
