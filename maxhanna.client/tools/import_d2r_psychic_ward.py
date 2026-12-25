"""Build Psychic Ward's shield from the original D2R particle art.

The D2R extract has no pre-rendered sprite sheet for Psychic Ward. The game
draws the shield in real time:

    hd/overlays/warlock/psychicward.json
    hd/vfx/particles/overlays/warlock/psychic_ward/psychic_ward_overlay.particles
    hd/vfx/textures/mask/T_FX_psychicWard_mask_01.texture

This tool samples the textures that particle system names and bakes the
translucent violet bubble the game shows: a soft smoky rim, a faint haze
inside, drifting magic lines and small bright cells.  It does not invent a
solid disc or a white column.

    mask/T_FX_whitegrey_Ring                       the round bubble and its bright rim
    mask/T_FX_CloudyGradient_Mask_02               the smoky rim and interior haze
    mask/T_FX_psychicWard_mask_01                  the torn edge of the ward
    noise/T_FX_Noise_Generic_Magic_Tile_Mono       the drifting magic lines
    noise/T_FX_Noise_Generic_Magic_Outlines_Tile   the thin bright outlines
    noise/T_FX_Noise_Plasma_Caustic_mono_glow      the churning plasma
    noise/T_FX_Noise_Cells_Conviction_glow_02      the bright sparkle cells

The strip loops: the smoke, lines and plasma drift by whole tiles.

    missiles/d2-psychicward/0000.webp ...
    missiles/manifest.json
    src/app/d2survivors/d2-missile-assets.generated.ts

Usage:
    python tools/import_d2r_psychic_ward.py --source "D:/d2r extract/data"
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from d2r_vfx_bake import (
    DEFAULT_SOURCE,
    blur,
    load_gray,
    publish,
)

RUNTIME_ID = "d2-psychicward"
WIDTH = 256
HEIGHT = 320
FRAME_COUNT = 16
FRAME_DURATION_MS = 100

TEXTURES = {
    "ring": ("mask", "T_FX_whitegrey_Ring.texture"),
    "smoke": ("mask", "T_FX_CloudyGradient_Mask_02.texture"),
    "veil": ("mask", "T_FX_psychicWard_mask_01.texture"),
    "magic": ("noise", "T_FX_Noise_Generic_Magic_Tile_Mono.texture"),
    "outlines": ("noise", "T_FX_Noise_Generic_Magic_Outlines_Tile_Mono.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Caustic_mono_glow.texture"),
    "cells": ("noise", "T_FX_Noise_Cells_Conviction_glow_02.texture"),
}

# Violet tones sampled from the in-game Psychic Ward: deep purple haze, bright
# violet rim and pale lavender sparkles.
DEEP = np.array([70.0, 36.0, 158.0])
RIM = np.array([136.0, 92.0, 255.0])
HOT = np.array([232.0, 222.0, 255.0])


def shifted(array: np.ndarray, x: float, y: float) -> np.ndarray:
    """Move a tiled texture by whole pixels; it wraps with no seam."""
    return np.roll(np.roll(array, int(round(x)), axis=1), int(round(y)), axis=0)


def smoothstep(edge0: float, edge1: float, value: np.ndarray) -> np.ndarray:
    t = np.clip((value - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def bake_frames(source: Path) -> list[Image.Image]:
    size = (WIDTH, HEIGHT)
    height, width = HEIGHT, WIDTH
    ring = blur(load_gray(source, TEXTURES["ring"], (256, 256)), 0.7)
    smoke_tile = blur(load_gray(source, TEXTURES["smoke"], size), 0.7)
    veil = blur(load_gray(source, TEXTURES["veil"], size), 0.8)
    magic = blur(load_gray(source, TEXTURES["magic"], size), 0.6)
    outlines = blur(load_gray(source, TEXTURES["outlines"], size), 0.5)
    plasma = blur(load_gray(source, TEXTURES["plasma"], size), 0.9)
    cells = load_gray(source, TEXTURES["cells"], size)

    axis_x = np.linspace(-1.0, 1.0, width)
    axis_y = np.linspace(-1.0, 1.0, height)
    grid_y, grid_x = np.meshgrid(axis_y, axis_x, indexing="ij")
    # The game's ward is an egg: narrower at the top, a little wider low down.
    half_width = 0.79 + 0.12 * (grid_y + 1.0) * 0.5
    radius = np.hypot(grid_x / half_width, (grid_y - 0.02) / 0.96)

    # Sample the round ring mask through the egg shape so it keeps its soft
    # interior and its bright authored rim.
    sample_x = np.clip((grid_x / half_width * 0.5 + 0.5) * 255.0, 0, 255).astype(np.int32)
    sample_y = np.clip(((grid_y - 0.02) / 0.96 * 0.5 + 0.5) * 255.0, 0, 255).astype(np.int32)
    ring_egg = ring[sample_y, sample_x]

    outer_fade = 1.0 - smoothstep(0.98, 1.16, radius)
    inner_mask = 1.0 - smoothstep(0.94, 1.03, radius)
    inside = 1.0 - smoothstep(1.0, 1.07, radius)

    # The original particle system sheds small bright motes around the ward.
    # Seed a fixed cluster with the original cells texture and let each mote
    # orbit and twinkle over the loop.
    rng = np.random.default_rng(4127)
    motes: list[tuple[float, float, float, float, float, float, float]] = []
    while len(motes) < 64:
        mx = rng.uniform(-1.15, 1.15)
        my = rng.uniform(-1.05, 1.05)
        test_x = mx / (0.79 + 0.12 * (my + 1.0) * 0.5)
        if np.hypot(test_x, (my - 0.02) / 0.96) > 1.14:
            continue
        cx = int(np.clip((mx * 0.5 + 0.5) * (width - 1), 0, width - 1))
        cy = int(np.clip((my * 0.5 + 0.5) * (height - 1), 0, height - 1))
        weight = 0.35 + 0.65 * cells[cy, cx]
        motes.append((
            mx, my,
            rng.uniform(0.9, 2.5),
            rng.uniform(0.0, 1.0),
            rng.uniform(0.01, 0.035),
            rng.uniform(0.0, 6.283),
            weight,
        ))

    frames: list[Image.Image] = []
    for frame in range(FRAME_COUNT):
        phase = frame / FRAME_COUNT
        smoke_frame = shifted(smoke_tile, width * phase, height * 0.30 * phase)
        veil_frame = shifted(veil, width * phase, height * 0.20 * phase)
        magic_frame = shifted(magic, width * 0.35 * phase, -height * 0.60 * phase)
        outline_frame = shifted(outlines, -width * 0.22 * phase, height * 0.45 * phase)
        plasma_frame = shifted(plasma, -width * 0.40 * phase, height * 0.30 * phase)

        smoke_soft = smoke_frame * 0.62 + np.roll(smoke_frame, 37, axis=1) * 0.38
        # Give the smoke real light and dark clumps; the raw mask is mostly bright.
        smoke_soft = np.clip((smoke_soft - 0.22) * 1.35, 0.0, 1.0)
        torn = 0.55 + 0.45 * (1.0 - veil_frame)
        rim_noise = np.clip((plasma_frame * 0.55 + smoke_soft * 0.65 - 0.22) * 1.35, 0.0, 1.0)

        # The game's bubble has a thick, uneven purple rim wrapped in outer haze.
        halo = (
            np.exp(-(((radius - 1.015) / 0.11) ** 2))
            * (0.30 + 0.70 * rim_noise)
            * outer_fade
            * 0.95
        )
        rim = (
            np.exp(-(((radius - 0.965) / 0.075) ** 2))
            * (0.55 + 0.65 * rim_noise)
            * torn
            * (0.50 + 0.50 * ring_egg)
            * 1.20
        )
        inner_glow = (
            np.exp(-(((radius - 0.85) / 0.15) ** 2))
            * (0.32 + 0.68 * rim_noise)
            * 0.55
        )

        # Low-opacity smoky haze fills the bubble, so the hero stays visible.
        mist = (
            inside
            * inner_mask
            * (0.14 + 0.62 * smoke_soft * (0.30 + 0.70 * plasma_frame))
            * (0.20 + 0.80 * np.clip(radius, 0.0, 1.0) ** 1.3)
        )

        # Thin magic lines drift just inside the edge.
        line_mask = np.exp(-(((radius - 0.88) / 0.14) ** 2)) * inside
        lines = (
            line_mask
            * np.clip((magic_frame - 0.34) * 2.2, 0.0, 1.0)
            * (0.25 + 0.45 * plasma_frame)
            * 0.36
        )
        edges = (
            line_mask
            * np.clip((outline_frame - 0.50) * 2.4, 0.0, 1.0)
            * 0.20
        )

        # Draw the seeded motes as tiny soft points, then add their glow.
        sparks = np.zeros((height, width), dtype=np.float64)
        for mx, my, mote_size, mote_phase, orbit, twinkle, weight in motes:
            t = phase + mote_phase
            x = mx + orbit * np.sin(6.283 * t)
            y = my + orbit * np.cos(6.283 * t)
            px = (x * 0.5 + 0.5) * (width - 1)
            py = (y * 0.5 + 0.5) * (height - 1)
            left = int(max(0, np.floor(px - 4)))
            right = int(min(width, np.ceil(px + 5)))
            top = int(max(0, np.floor(py - 4)))
            bottom = int(min(height, np.ceil(py + 5)))
            if left >= right or top >= bottom:
                continue
            gy, gx = np.mgrid[top:bottom, left:right]
            falloff = np.exp(-(((gx - px) ** 2 + (gy - py) ** 2) / (2.0 * (mote_size * 0.52) ** 2)))
            brightness = weight * (0.62 + 0.38 * np.sin(6.283 * t + twinkle))
            sparks[top:bottom, left:right] = np.maximum(
                sparks[top:bottom, left:right], falloff * brightness,
            )
        sparks = np.clip(sparks, 0.0, 1.0)
        spark_glow = blur(sparks, 2.0) * 0.55

        glowing = np.clip(halo * 0.95 + rim + inner_glow, 0.0, 1.0)
        body = np.clip(mist * 0.95 + lines * 0.75 + edges * 0.65 + sparks + spark_glow, 0.0, 1.0)
        density = np.clip(glowing * 0.95 + body * 0.85, 0.0, 1.0)

        # Deep haze at the middle, bright violet on the rim and pale sparkles.
        heat = np.clip(
            0.10 + 0.58 * rim + 0.50 * halo + 0.22 * inner_glow
            + 0.38 * mist + 0.50 * lines + 0.35 * edges,
            0.0, 1.0,
        )
        colour = (
            DEEP[None, None, :] * (1.0 - heat[..., None])
            + RIM[None, None, :] * heat[..., None]
        )
        spark_light = np.clip(sparks + spark_glow * 0.7, 0.0, 1.0)
        colour = colour * (1.0 - spark_light[..., None] * 0.85) + HOT[None, None, :] * (spark_light[..., None] * 0.85)
        # Rim and sparks lift above the haze; the interior stays see-through.
        alpha = np.clip(density * 0.90 + sparks * 0.55 + spark_glow * 0.40, 0.0, 0.92)
        alpha = np.where(alpha < 0.008, 0.0, alpha)

        rgba = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(rgba, "RGBA"))
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)

    publish(
        bake_frames(args.source),
        RUNTIME_ID,
        source="d2r extract hd psychic ward particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
        frame_duration_ms=FRAME_DURATION_MS,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
