"""Bake Ring of Fire's flame sprite from the D2R extract's particle art.

The Warlock's Ring of Fire is an HD particle system. The extract keeps its
particles in `hd/vfx/particles/missiles/chaos_fire/`:

    vfx_ringoffire_evol.particles       the burning ring
    vfx_ringoffire_explode.particles    the burst around it
    vfx_chaos_ringoffire_trail.particles  the tongues that trail off the ring

They paint the flames from the extract's own textures:

    mask/T_FX_FlatBottomGradient.texture    the flame bank, bright at its foot
    noise/T_FX_perlin_noise_bigger_01       the churn rolling through it
    noise/holybolt_T_FX_noise_swirl_01      the tongues licking up from it
    pyro/T_FX_fire_plate_med_03             the fiery cells inside it

The extract's flame gradients are blue chaos ramps. The game tints the ring
with a warm fire colour, so this bake uses a red-orange-yellow ramp. Each frame
is one upright flame whose base sits on the image's lower edge. The ring code
places many of these around the caster and overlaps them into a wall of fire.

All motion is periodic over the strip, so the last frame flows back into the
first without a snap.

Output matches the rest of `assets/d2survivors/missiles`:

    missiles/d2-ring-of-fire-flame/0000.webp ...  the frame strip
    missiles/manifest.json                        (frame count, size, sources)

and the shared `src/app/d2survivors/d2-missile-assets.generated.ts` frame table.

Usage:
    python tools/import_d2r_ring_of_fire.py
    python tools/import_d2r_ring_of_fire.py --source "C:/path/to/d2r extract/data"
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
)

RUNTIME_ID = "d2-ring-of-fire-flame"
FRAME_WIDTH = 64
FRAME_HEIGHT = 96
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
    "plate": ("pyro", "T_FX_fire_plate_med_03.texture"),
}


def shifted(array: np.ndarray, x: float, y: float) -> np.ndarray:
    """Move a tiled texture by whole pixels; the texture wraps with no seam."""
    return np.roll(np.roll(array, int(round(y)), axis=0), int(round(x)), axis=1)


def bake_frames(source: Path) -> list[Image.Image]:
    width, height = FRAME_WIDTH, FRAME_HEIGHT
    bank = load_gray(source, TEXTURES["bank"], (width, height)) ** 1.1
    # The winds are wider than one frame so their motion can drift and wrap.
    churn = blur(load_gray(source, TEXTURES["churn"], (width * 2, height * 2)), 1)
    tongue = blur(load_gray(source, TEXTURES["tongue"], (width * 2, height * 2)), 1)
    plate = blur(load_gray(source, TEXTURES["plate"], (width * 2, height * 2)), 1)

    # Measure height from the foot: zero at the bottom edge, one at the tip.
    rows = np.linspace(0.0, 1.0, height)[:, None]
    up = 1.0 - rows
    foot = np.exp(-((up / 0.07) ** 2))
    columns = (np.arange(width) - (width - 1) / 2) / max(1, (width - 1) / 2)
    edge = np.clip(1.0 - (np.abs(columns) / 0.86) ** 2.2, 0.0, 1.0)[None, :]
    top = height // 2
    left = width // 2

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # Every shift and pulse repeats one whole cycle over the strip.
        drift_x = width * 0.15 * math.sin(phase)
        drift_y = height * 0.06 * math.sin(phase * 2 + 0.8)
        churn_frame = shifted(churn, drift_x, drift_y)[top:top + height, left:left + width]
        tongue_frame = shifted(tongue, -drift_x * 0.6, drift_y * 1.4)[top:top + height, left:left + width]
        plate_frame = shifted(plate, drift_x * 0.5, -drift_y)[top:top + height, left:left + width]

        tongue_row = tongue_frame[0] * 0.65 + tongue_frame[height // 3] * 0.35
        rising = 0.94 + 0.08 * math.sin(phase + 0.4)
        spread = rising * np.clip(
            0.58 + (tongue_row - tongue_row.mean()) * 1.55, 0.24, 0.95,
        )[None, :]

        # Each column burns to its own height, so the crest is ragged tongues,
        # not a flat band. A shorter bank behind it gives the single flame body.
        front = np.clip((spread - up) / 0.26, 0.0, 1.0) ** 1.05
        back = np.clip((spread * 0.78 - up) / 0.3, 0.0, 1.0) ** 1.1
        body = bank ** 0.72
        density = np.clip(
            body * front * (0.35 + 1.05 * churn_frame) * (0.8 + 0.35 * plate_frame)
            + body * back * 0.55
            + foot * body * 0.65,
            0.0, 1.0,
        )
        density = np.clip(density * edge * 1.35 - 0.06, 0.0, 1.0)

        # Keep the body orange and only the foot yellow-white; many flames draw
        # additively around the ring, so a pale body would wash out to white.
        heat = np.clip(0.12 + 0.78 * density + 0.16 * foot, 0.0, 1.0)
        colour = ramp_lookup(FIRE_RAMP, heat)
        alpha = np.clip(density * 1.12, 0.0, 1.0) ** 0.95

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
        source="d2r extract hd ring of fire particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
