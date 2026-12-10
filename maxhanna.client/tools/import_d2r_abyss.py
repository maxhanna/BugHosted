"""Bake Abyss's tear in reality from the art the D2R extract ships for it.

`hd/missiles/apocalypse_missile.json` has a sibling for the warlock's other
level 30 Chaos skill, and the abyss particles name these textures:

    decal/T_FX_crack_abyss_03_ALB       the dark gash the skill opens
    mask/T_FX_crack_abyss_02, _04       the cracks that spread from it
    noise/T_FX_Noise_Plasma_Ropey_01_thick  the void turning inside the hole
    noise/T_FX_Noise_Cells_Conviction_glow_02  its fine glow grain
    mask/T_FX_whitegrey_Ring            the ring at the mouth of the hole
    gradient/T_FX_gradientMap_ChaosMissile_01  the chaos missile's colour ramp

The gash is painted dark and the light lives on its rim, so the game draws the
frames over the ground instead of adding them to it.

Frames are baked two to one (wide then flat), because the camera looks at the
ground as an isometric plane and the hole lies in it.

    missiles/d2-abyss/0000.webp ...          the frame strip
    missiles/manifest.json                   (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_abyss.py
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
    load_alpha,
    load_gray,
    load_ramp,
    publish,
    ramp_lookup,
    rotate,
)

RUNTIME_ID = "d2-abyss"
FRAME_WIDTH = 512
FRAME_HEIGHT = 256
SQUARE = 512
FRAME_COUNT = 16

TEXTURES = {
    "hole": ("decal", "T_FX_crack_abyss_03_ALB.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_01_thick.texture"),
    "grain": ("noise", "T_FX_Noise_Cells_Conviction_glow_02.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}


def bake_frames(source: Path) -> list[Image.Image]:
    size = (SQUARE, SQUARE)
    ramp = load_ramp(source, TEXTURES["gradient"])
    # The decal is the gash itself: dark in the middle, soft at its four spikes.
    hole = load_alpha(source, TEXTURES["hole"], size)
    hole = np.clip((hole - 0.03) * 1.3, 0, 1) ** 0.85
    plasma = load_gray(source, TEXTURES["plasma"], size)
    grain = load_gray(source, TEXTURES["grain"], size)

    # The rim of the gash, and the haze just outside it, are what give light.
    # Only the part of the blur that lies outside the gash is light.
    rim = np.clip((blur(hole, 4) - hole) * 4.0, 0, 1)
    bloom = np.clip((blur(hole, 24) - hole) * 2.2, 0, 1)
    # Nothing outside the tear's own light: the frame's corners stay empty.
    within = np.clip(hole + bloom * 1.4, 0, 1)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # The void turns: the plasma ropes inside it move with the pull.
        swirl = rotate(plasma, math.degrees(phase) * 0.7) * hole
        swirl = np.clip(swirl * (0.6 + 0.5 * rotate(grain, math.degrees(phase) * -0.5)), 0, 1)

        pulse = 0.84 + 0.16 * math.sin(phase * 2 + 0.6)
        light = np.clip(rim * pulse + bloom * (0.85 + 0.15 * math.sin(phase * 3)) + swirl * 0.42, 0, 1)
        glow = ramp_lookup(ramp, np.clip(0.5 + 0.42 * light + 0.1 * swirl, 0, 1))
        # The tear itself stays close to black: it is a hole, not a fire.
        colour = glow * light[..., None] + np.array([7.0, 4.0, 14.0]) * hole[..., None] * (1 - light[..., None])
        colour = np.clip(colour, 0, 255)

        alpha = np.clip(hole * 0.97 + light * 0.7, 0, 1) * within
        pixels = np.dstack([colour, np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(
            Image.fromarray(pixels, "RGBA").resize(
                (FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.LANCZOS,
            ),
        )
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)

    publish(
        bake_frames(args.source),
        RUNTIME_ID,
        source="d2r extract hd chaos abyss particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
