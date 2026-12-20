"""Bake Flame Wave's wall of fire from the art the D2R extract ships for it.

The Warlock's Flame Wave is an HD particle system. `hd/missiles/flamewave.json`
names `vfx/particles/missiles/chaos_fire/vfx_chaos_flamewave_wall.particles`,
and its lingering fire names the same set's trail.  The particles build the wall
out of the extract's own textures - a flat-bottomed gradient for the bank of
flame, two noise fields for its churn, and the game's flame gradient for its
colour - so this tool paints the wall from those textures instead of borrowing
another skill's missile:

    mask/T_FX_FlatBottomGradient.texture    the bank, bright at its foot
    noise/T_FX_perlin_noise_bigger_01       the churn rolling along the wall
    noise/holybolt_T_FX_noise_swirl_01      the tongues licking off its top

The extract's flame gradient is a blue chaos ramp. The game tints particles
with a warm fire colour, so this bake maps the shape to a red-orange-yellow
fire ramp instead.

Output matches the rest of `assets/d2survivors/missiles`:

    missiles/d2-flamewave/0000.webp ...    the frame strip
    missiles/manifest.json                 (frame count, size, sources)

and the shared `src/app/d2survivors/d2-missile-assets.generated.ts` frame table.

Usage:
    python tools/import_d2r_flame_wave.py
    python tools/import_d2r_flame_wave.py --source "C:/path/to/d2r extract/data"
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

RUNTIME_ID = "d2-flamewave"
FRAME_WIDTH = 128
FRAME_HEIGHT = 192
FRAME_COUNT = 12

# Warm fire ramp: deep red at the cool edge, orange in the body, yellow-white
# at the hot foot. Each stop is red, green, blue from 0 to 255.
FIRE_RAMP = np.array([
    [70, 6, 0],
    [150, 18, 0],
    [215, 48, 2],
    [245, 92, 8],
    [255, 142, 22],
    [255, 190, 58],
    [255, 228, 116],
    [255, 248, 204],
], dtype=np.float64)

TEXTURES = {
    "bank": ("mask", "T_FX_FlatBottomGradient.texture"),
    "churn": ("noise", "T_FX_perlin_noise_bigger_01.texture"),
    "tongue": ("noise", "holybolt_T_FX_noise_swirl_01.texture"),
}


def bake_frames(source: Path) -> list[Image.Image]:
    width, height = FRAME_WIDTH, FRAME_HEIGHT
    bank = load_gray(source, TEXTURES["bank"], (width, height)) ** 1.1
    # The churn is stretched tall: the flame's tongues climb, they do not blob.
    churn = blur(load_gray(source, TEXTURES["churn"], (width * 2, height * 2)), 1)
    tongue = blur(load_gray(source, TEXTURES["tongue"], (width * 2, height * 2)), 1)

    # The wall stands on the picture's lower edge and burns upward, so every
    # row is measured from that edge: zero at the foot, one at the tip.
    rows = np.linspace(0.0, 1.0, height)[:, None]
    up = (1.0 - rows)
    foot = np.exp(-((up / 0.055) ** 2))
    columns = np.arange(width)
    edge = np.clip(np.minimum(columns, width - 1 - columns) / (width * 0.12), 0, 1)[None, :]

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # The churn rolls along the wall, and the tongues climb and fall.
        drift = int(round(width * 0.55 * frame / FRAME_COUNT))
        churn_frame = churn[height // 2: height // 2 + height, drift: drift + width]
        if churn_frame.shape != (height, width):
            churn_frame = churn[:height, :width]
        sway = int(round(26 * math.sin(phase)))
        tongue_frame = tongue[height // 4: height // 4 + height, width // 2 + sway:
                              width // 2 + sway + width]
        if tongue_frame.shape != (height, width):
            tongue_frame = tongue[height // 4: height // 4 + height, :width]

        # Each column of the wall burns to its own height: a ragged crest of
        # tongues stands on the bank, never a flat band of fog.
        def bank_of_flame(source_row: np.ndarray, spread: float,
                          lift: float, weight: float) -> np.ndarray:
            reach = np.clip(lift + (source_row - source_row.mean()) * spread, 0.18, 0.96)[None, :]
            flame = np.clip((reach - up) / 0.26, 0, 1) ** 1.05
            return bank ** 0.75 * (0.30 + 1.10 * churn_frame) * flame * weight

        front = bank_of_flame(tongue_frame[0], 1.7, 0.56, 1.5)
        # A second bank stands behind the first, set aside and lower, so the
        # wall reads as fire with depth instead of one flat cut-out.
        back = bank_of_flame(np.roll(tongue_frame[0], width // 3), 1.2, 0.44, 0.9)
        density = np.clip(front + back + foot * 0.9 * bank, 0, 1) * edge
        density = np.clip(density - 0.04, 0, 1)

        # Yellow-white at the foot, orange in the body, deep red at the tips.
        heat = np.clip(0.20 + 0.98 * density + 0.22 * foot, 0, 1)
        colour = ramp_lookup(FIRE_RAMP, heat)
        alpha = np.clip(density * 1.45, 0, 1) ** 0.9

        pixels = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(pixels, "RGBA"))
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)

    publish(
        bake_frames(args.source),
        RUNTIME_ID,
        source="d2r extract hd particle textures",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
