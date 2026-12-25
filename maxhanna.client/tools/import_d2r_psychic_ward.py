"""Bake Psychic Ward's violet shield from the art the D2R extract ships.

`hd/overlays/warlock/psychicward.json` runs
`vfx/particles/overlays/warlock/psychic_ward/psychic_ward_overlay.particles`.
That overlay builds the mental shield from the extract's own textures:

    mask/T_FX_whitegrey_Ring                       the round bubble and its bright rim
    mask/T_FX_psychicWard_mask_01                  the torn mental-energy veil
    noise/T_FX_Noise_Generic_Magic_Outlines_Tile_Mono  the swirling magic lines
    noise/T_FX_Noise_Plasma_Caustic_mono_glow      the churning plasma inside
    gradient/FX_T_gradientMap_Eldritch_01          the violet-pink colour ramp

The strip is a seamless loop: the magic lines, the torn veil and the plasma
drift by whole tiles, so the last frame flows into the first. The runtime
draws it around the hero while the ward holds damage.

    missiles/d2-psychicward/0000.webp ...
    missiles/manifest.json
    src/app/d2survivors/d2-missile-assets.generated.ts

Usage:
    python tools/import_d2r_psychic_ward.py --source "D:/d2r extract/data"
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

RUNTIME_ID = "d2-psychicward"
SIZE = 256
FRAME_COUNT = 16
FRAME_DURATION_MS = 100

TEXTURES = {
    "ramp": ("gradient", "FX_T_gradientMap_Eldritch_01.texture"),
    "ring": ("mask", "T_FX_whitegrey_Ring.texture"),
    "veil": ("mask", "T_FX_psychicWard_mask_01.texture"),
    "magic": ("noise", "T_FX_Noise_Generic_Magic_Outlines_Tile_Mono.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Caustic_mono_glow.texture"),
}


def shifted(array: np.ndarray, x: float, y: float) -> np.ndarray:
    """Move a tiled texture by whole pixels; it wraps with no seam."""
    return np.roll(np.roll(array, int(round(x)), axis=1), int(round(y)), axis=0)


def bake_frames(source: Path) -> list[Image.Image]:
    size = (SIZE, SIZE)
    ramp = load_ramp(source, TEXTURES["ramp"])
    ring = blur(load_gray(source, TEXTURES["ring"], size), 0.8)
    veil = blur(load_gray(source, TEXTURES["veil"], size), 0.8)
    magic = blur(load_gray(source, TEXTURES["magic"], size), 0.6)
    plasma = blur(load_gray(source, TEXTURES["plasma"], size), 1.2)

    axis = np.linspace(-1.0, 1.0, SIZE)
    grid_y, grid_x = np.meshgrid(axis, axis, indexing="ij")
    radius = np.hypot(grid_x, grid_y)
    inside = np.clip((0.98 - radius) / 0.10, 0.0, 1.0)

    # The ring mask is the bubble: bright on the rim, soft through the middle.
    rim = np.clip(ring * 1.20 - 0.48, 0.0, 1.0)
    bubble = np.clip(ring * 1.15, 0.0, 1.0)

    frames: list[Image.Image] = []
    for frame in range(FRAME_COUNT):
        phase = frame / FRAME_COUNT
        # Whole-tile drift each loop: all three layers return to their start.
        veil_frame = shifted(veil, SIZE * phase, SIZE * 0.25 * phase)
        magic_frame = shifted(magic, SIZE * 0.35 * phase, -SIZE * 0.60 * phase)
        plasma_frame = shifted(plasma, -SIZE * 0.40 * phase, SIZE * 0.30 * phase)

        cracks = np.clip((veil_frame - 0.36) * 2.2, 0.0, 1.0)
        lines = np.clip((magic_frame - 0.24) * 1.9, 0.0, 1.0)
        churn = np.clip((plasma_frame - 0.16) * 1.6, 0.0, 1.0)

        # Energy lines sit on the bubble, the torn veil bites its rim, and a
        # faint plasma cloud fills the inside.
        veil_layer = bubble * cracks * (0.35 + 0.85 * inside)
        line_layer = bubble * lines * (0.25 + 0.75 * churn) * (0.35 + 0.65 * inside)
        rim_layer = rim * (0.72 + 0.55 * churn)
        inner_glow = inside * bubble * churn * 0.16

        density = np.clip(rim_layer * 0.9 + veil_layer * 0.85 + line_layer * 0.75 + inner_glow, 0.0, 1.0)
        density = np.where(density < 0.015, 0.0, density)

        heat = np.clip(
            0.16 + 0.42 * rim_layer + 0.30 * veil_layer + 0.26 * line_layer
            + 0.22 * density + 0.10 * churn,
            0.0, 1.0,
        )
        colour = ramp_lookup(ramp, heat)
        alpha = np.clip(density * 1.20, 0.0, 1.0) ** 0.88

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
        source="d2r extract hd psychic ward particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
        frame_duration_ms=FRAME_DURATION_MS,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
