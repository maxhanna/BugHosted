"""Bake Eldritch Blast's violet nova from the art the D2R extract ships.

`hd/missiles/eldritchblastnova.json` names `FX_T_gradientMap_Eldritch_01` and
runs `vfx/particles/missiles/rebound/vfx_rebound_area.particles` for the blast.
The skill's hit overlay `surge_hex_explode` adds the burst on a hexed target.
Both particles build the effect from the extract's own textures:

    gradient/FX_T_gradientMap_Eldritch_01       the violet-pink colour ramp
    mask/T_FX_Circle_mask_03                    the round body
    mask/T_FX_SoftTrail_Mask_02                 the soft core
    mask/T_FX_wispy_spectral_ring_mask_01       the wisps on the expanding ring
    noise/T_FX_Noise_FluidBands_Spikey_02       the ragged tendrils
    noise/T_FX_Noise_Plasma_Ropey_01            the plasma inside the ring
    noise/T_FX_Noise_Cells_01                   the energy cells

The strip is one blast: a bright core that throws out an expanding violet ring
with ragged tendrils, then dims as the ring reaches its widest point.

    missiles/d2-eldritchblastnova/0000.webp ...
    missiles/manifest.json
    src/app/d2survivors/d2-missile-assets.generated.ts

Usage:
    python tools/import_d2r_eldritch_blast.py --source "D:/d2r extract/data"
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
    load_ramp,
    publish,
    ramp_lookup,
)

RUNTIME_ID = "d2-eldritchblastnova"
SIZE = 320
FRAME_COUNT = 12
FRAME_DURATION_MS = 60

TEXTURES = {
    "ramp": ("gradient", "FX_T_gradientMap_Eldritch_01.texture"),
    "circle": ("mask", "T_FX_Circle_mask_03.texture"),
    "soft": ("mask", "T_FX_SoftTrail_Mask_02.texture"),
    "wisp": ("mask", "T_FX_wispy_spectral_ring_mask_01.texture"),
    "spike": ("noise", "T_FX_Noise_FluidBands_Spikey_02.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_01.texture"),
    "cells": ("noise", "T_FX_Noise_Cells_01.texture"),
}


def polar_sample(field: np.ndarray, theta: np.ndarray, radius: np.ndarray, twist: float) -> np.ndarray:
    """Sample a texture around the circle by angle, and from the middle out by radius."""
    height, width = field.shape
    u = ((theta / (2.0 * math.pi) + 0.5 + twist) % 1.0) * (width - 1)
    v = np.clip(radius, 0.0, 0.999) * (height - 1)
    return field[v.astype(np.int32), u.astype(np.int32)]


def bake_frames(source: Path) -> list[Image.Image]:
    ramp = load_ramp(source, TEXTURES["ramp"])
    circle = load_gray(source, TEXTURES["circle"], (SIZE, SIZE)) ** 0.8
    soft = load_gray(source, TEXTURES["soft"], (SIZE, SIZE))
    wisp = load_gray(source, TEXTURES["wisp"], (SIZE, SIZE))
    spike = blur(load_gray(source, TEXTURES["spike"], (SIZE, SIZE)), 0.8)
    plasma = blur(load_gray(source, TEXTURES["plasma"], (SIZE, SIZE)), 0.8)
    cells = blur(load_gray(source, TEXTURES["cells"], (SIZE, SIZE)), 0.8)

    axis = np.linspace(-1.0, 1.0, SIZE)
    grid_y, grid_x = np.meshgrid(axis, axis, indexing="ij")
    radius = np.hypot(grid_x, grid_y)
    theta = np.arctan2(grid_y, grid_x)

    frames: list[Image.Image] = []
    for frame in range(FRAME_COUNT):
        t = (frame + 1) / FRAME_COUNT
        eased = 1.0 - (1.0 - t) ** 2
        ring_radius = 0.12 + 0.74 * eased
        ring_width = 0.075 + 0.15 * (1.0 - t)
        twist = 0.22 * frame / FRAME_COUNT

        radial_spike = polar_sample(spike, theta, radius * 0.9, twist)
        radial_plasma = polar_sample(plasma, theta, radius * 0.9, -twist)
        radial_cells = polar_sample(cells, theta, radius * 0.9, twist * 0.5)
        radial_wisp = polar_sample(wisp, theta, np.clip(radius * 1.15, 0.0, 1.0), twist)

        ring = np.exp(-(((radius - ring_radius) / ring_width) ** 2))
        ring_density = ring * (0.35 + 0.95 * radial_plasma) * (0.50 + 0.70 * radial_spike)
        ring_density *= 0.75 + 0.45 * radial_cells

        # Ragged tendrils lift off the ring, and the wispy mask tears their edge.
        tendril_band = np.exp(-(((radius - ring_radius - 0.05) / 0.16) ** 2))
        tendril_noise = np.clip((radial_spike - 0.34) * 2.2, 0.0, 1.0) \
            * np.clip((radial_plasma - 0.18) * 1.6, 0.0, 1.0)
        tendrils = tendril_band * tendril_noise * (0.35 + 0.85 * radial_wisp) * (1.0 - 0.55 * t)

        core_radius = 0.10 + 0.16 * eased
        core = np.exp(-((radius / core_radius) ** 2)) * (1.0 - t) ** 1.1
        core *= 0.55 + 0.75 * soft

        body = circle * np.clip(1.0 - radius / max(0.2, ring_radius), 0.0, 1.0) ** 0.65
        body *= 0.16 + 0.22 * radial_plasma

        density = np.clip(ring_density * 1.0 + tendrils * 0.85 + core * 1.0 + body * 0.40, 0.0, 1.0)
        density *= 1.0 - 0.42 * t
        density = np.where(density < 0.015, 0.0, density)

        heat = np.clip(
            0.16 + 0.50 * ring_density + 0.24 * ring * radial_plasma
            + 0.36 * core + 0.22 * tendrils + 0.10 * radial_spike * (1.0 - t),
            0.0, 1.0,
        )
        colour = ramp_lookup(ramp, heat)
        alpha = np.clip(density * 1.35, 0.0, 1.0) ** 0.86

        square = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(square, "RGBA"))
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)

    publish(
        bake_frames(args.source),
        RUNTIME_ID,
        source="d2r extract hd eldritch blast particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
        frame_duration_ms=FRAME_DURATION_MS,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
