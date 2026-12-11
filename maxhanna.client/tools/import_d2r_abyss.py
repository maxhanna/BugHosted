"""Bake Abyss's tear in reality from the art the D2R extract ships for it.

`hd/missiles/abyss_meteor_target_indicator.json` runs
`vfx_chaos_abyss_hole.particles`, and `abyss_meteor_explode.json` runs
`vfx_chaos_abyss_explosion.particles`. Between them the two particle files name
these textures:

    decal/T_FX_crack_abyss_03_ALB       the dark gash the skill opens
    mask/T_FX_crack_abyss_02, _04       the cracks that spread from it
    mask/T_FX_smoke_mask_2x2_realistic  the plume the collapse throws up
    noise/T_FX_Noise_Plasma_Ropey_01_thick  the void turning inside the hole
    noise/T_FX_Noise_Cells_Conviction_glow_02  its fine glow grain
    noise/T_FX_Noise_Cells_Conviction_glow_02_hilights  its hot sparkle
    gradient/T_FX_gradientMap_ChaosMissile_01  the chaos missile's colour ramp

The gash is painted dark and the light lives on its lip, so the game draws the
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
    "crackA": ("mask", "T_FX_crack_abyss_02.texture"),
    "crackB": ("mask", "T_FX_crack_abyss_04.texture"),
    "smoke": ("mask", "T_FX_smoke_mask_2x2_realistic.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_01_thick.texture"),
    "grain": ("noise", "T_FX_Noise_Cells_Conviction_glow_02.texture"),
    "spark": ("noise", "T_FX_Noise_Cells_Conviction_glow_02_hilights.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}


def bake_frames(source: Path) -> list[Image.Image]:
    size = (SQUARE, SQUARE)
    ramp = load_ramp(source, TEXTURES["gradient"])
    # The decal is the gash itself: dark in the middle, soft at its four spikes.
    hole = load_alpha(source, TEXTURES["hole"], size)
    hole = np.clip((hole - 0.03) * 1.3, 0, 1) ** 0.85
    core = np.clip((hole - 0.2) * 1.5, 0, 1)
    plasma = load_gray(source, TEXTURES["plasma"], size)
    grain = load_gray(source, TEXTURES["grain"], size)
    spark = load_gray(source, TEXTURES["spark"], size)
    smoke = load_gray(source, TEXTURES["smoke"], size)
    smoke = np.clip((smoke - 0.3) * 1.5, 0, 1)
    crack_a = np.clip((load_gray(source, TEXTURES["crackA"], size) - 0.5) * 2.0, 0, 1)
    crack_b = np.clip((load_gray(source, TEXTURES["crackB"], size) - 0.5) * 2.0, 0, 1)

    # The lip of the gash and the haze just outside it are what give light. Only
    # the part of the blur that lies outside the gash is light.
    rim = np.clip((blur(hole, 8) - hole) * 3.2, 0, 1)
    bloom = np.clip((blur(hole, 26) - hole) * 2.2, 0, 1)
    # The real crack masks spread from the mouth over the ground around it.
    cracks = np.clip(crack_a * 0.9 + rotate(crack_b, 45) * 0.7, 0, 1) * np.clip(blur(core, 18) * 3.0, 0, 1)
    # The plume hangs in the air above the mouth, where the explosion's smoke is.
    plume = smoke * np.clip(blur(hole, 34) * 2.0, 0, 1) * 0.55
    # Nothing outside the tear's own light: the frame's corners stay empty.
    within = np.clip(hole + bloom * 1.4, 0, 1)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # The void turns: the plasma ropes inside it move with the pull.
        swirl = rotate(plasma, math.degrees(phase) * 0.7) * core
        swirl = np.clip(swirl * (0.6 + 0.5 * rotate(grain, math.degrees(phase) * -0.5)), 0, 1)
        # The hot grain runs over the lip and the cracks, not over the void.
        glints = spark * np.clip(rim + cracks, 0, 1) * (0.6 + 0.4 * math.sin(phase * 4 + 1.2))

        pulse = 0.84 + 0.16 * math.sin(phase * 2 + 0.6)
        spread = 0.8 + 0.2 * math.sin(phase + 0.4)
        # Light lives on the lip, the cracks and the plume. The void inside the
        # tear keeps its own darkness, so the skill reads as a hole in the world.
        light = np.clip(
            rim * pulse * 1.05
            + cracks * spread * 0.7
            + plume * (0.8 + 0.2 * math.sin(phase * 2 + 1.7))
            + glints * 0.45,
            0, 1,
        )
        # The ramp's low end is the chaos purple, not its bright blue end.
        glow = ramp_lookup(ramp, np.clip(0.3 + 0.3 * light, 0, 1))
        void = np.array([6.0, 3.0, 12.0]) + swirl[..., None] * np.array([16.0, 7.0, 30.0])
        colour = glow * (light * 0.9)[..., None] + void * core[..., None] * (1 - light[..., None])
        colour = np.clip(colour, 0, 255)

        alpha = np.clip(hole * 0.96 + light * 0.7, 0, 1) * within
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
