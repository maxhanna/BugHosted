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
frames over the ground instead of adding them to it. The vortex ropes and the
fine grain turn one whole revolution over the 16 frames. That makes the last
frame flow back into the first without a snap. The crack masks are etched as
bright contour lines around the tear, not filled in behind the void.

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
FRAME_WIDTH = 1024
FRAME_HEIGHT = 512
SQUARE = 1024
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


def inset(mask: np.ndarray, scale: float = 0.9) -> np.ndarray:
    """Shrink a full-bleed mask and center it, so its tips do not touch the edge."""
    side = max(1, int(round(SQUARE * scale)))
    image = Image.fromarray(np.clip(mask * 255, 0, 255).astype(np.uint8), "L")
    image = image.resize((side, side), Image.Resampling.LANCZOS)
    canvas = Image.new("L", (SQUARE, SQUARE), 0)
    offset = (SQUARE - side) // 2
    canvas.paste(image, (offset, offset))
    return np.asarray(canvas, dtype=np.float64) / 255.0


def contour(mask: np.ndarray, radius: float, sharpness: float) -> np.ndarray:
    """A thin bright line along the outline of a filled mask."""
    blurred = blur(mask, radius)
    return np.clip(1.0 - np.abs(blurred - 0.5) * sharpness, 0.0, 1.0)


def bake_frames(source: Path) -> list[Image.Image]:
    size = (SQUARE, SQUARE)
    ramp = load_ramp(source, TEXTURES["gradient"])
    # The decal is the gash itself: dark in the middle, soft at its four spikes.
    hole = inset(load_alpha(source, TEXTURES["hole"], size), 0.9)
    hole = np.clip((hole - 0.03) * 1.3, 0, 1) ** 0.85
    # Keep the deep middle black. The light lives on the lip around it.
    core = np.clip((hole - 0.56) * 2.5, 0, 1)
    plasma = np.clip((load_gray(source, TEXTURES["plasma"], size) - 0.45) * 3.2, 0, 1)
    grain = np.clip((load_gray(source, TEXTURES["grain"], size) - 0.4) * 2.2, 0, 1)
    spark = np.clip((load_gray(source, TEXTURES["spark"], size) - 0.55) * 2.5, 0, 1)
    smoke = np.clip((load_gray(source, TEXTURES["smoke"], size) - 0.35) * 1.8, 0, 1)
    crack_a = np.clip((load_gray(source, TEXTURES["crackA"], size) - 0.35) * 1.8, 0, 1)
    crack_b = np.clip((load_gray(source, TEXTURES["crackB"], size) - 0.35) * 1.8, 0, 1)

    # The inner lip and the haze just outside the gash give off the light.
    inner_lip = np.clip(hole - blur(hole, 9), 0, 1) * 1.8
    outer_rim = np.clip(blur(hole, 9) - hole, 0, 1) * 1.6
    rim = np.clip(inner_lip + outer_rim * 0.8, 0, 1)
    bloom = np.clip(blur(hole, 30) - hole, 0, 1)
    # The crack masks are filled stars; etch their outlines into glowing cracks.
    cracks = np.maximum.reduce([
        contour(inset(crack_a, 0.94), 7, 3.0) * 0.9,
        contour(inset(rotate(crack_b, 45), 0.94), 5, 3.2) * 0.6,
        contour(inset(rotate(crack_b, -45), 0.94), 5, 3.2) * 0.6,
    ])
    corners = np.clip((1.0 - np.abs(np.linspace(-1.0, 1.0, SQUARE))) * 5.0, 0, 1)
    window = np.outer(corners, corners)
    cracks *= window
    # The plume hangs in the air above the mouth, where the explosion's smoke is.
    plume = smoke * np.clip(blur(hole, 34) * 2.0, 0, 1) * window
    ring = np.clip(inner_lip + outer_rim + bloom * 1.4, 0, 1)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        turn = math.degrees(phase)
        # One whole revolution over the strip: frame 16 matches frame 0, so the
        # vortex never snaps when the strip loops.
        ropes = rotate(plasma, turn) * ring
        grain_turn = rotate(grain, -turn)
        swirl = np.clip(ropes * core * 0.55, 0, 1)
        # The hot grain runs over the lip and the cracks, not over the void.
        glints = spark * np.clip(rim + cracks, 0, 1) * (0.6 + 0.4 * math.sin(phase * 3 + 1.2))

        pulse = 0.88 + 0.12 * math.sin(phase * 2 + 0.6)
        spread = 0.86 + 0.14 * math.sin(phase + 0.4)
        haze = 0.75 + 0.25 * math.sin(phase * 2 + 1.7)
        # Light lives on the lip, the cracks, the turning ropes and the plume.
        light = np.clip(
            rim * pulse * 1.35
            + cracks * spread * 1.05
            + ropes * 1.0
            + swirl * 1.2
            + plume * haze * 0.55
            + glints * 0.7
            + bloom * 0.85,
            0, 1,
        )
        # The ramp runs from its purple middle to its bright blue-violet end.
        glow = ramp_lookup(ramp, np.clip(0.26 + 0.48 * light, 0, 1))
        hot = np.clip((light - 0.68) * 3.0, 0, 1)
        colour = glow * (1.0 - hot[..., None] * 0.35) + np.array([242.0, 220.0, 255.0]) * (hot * 0.35)[..., None]
        void = (
            np.array([3.0, 1.0, 8.0])
            + swirl[..., None] * np.array([34.0, 15.0, 62.0])
            + grain_turn[..., None] * core[..., None] * np.array([9.0, 4.0, 18.0])
        )
        covered = np.clip(light[..., None] * 0.85, 0, 1)
        colour = np.clip(colour * (light * 0.92)[..., None] + void * core[..., None] * (1.0 - covered), 0, 255)

        alpha = np.clip(hole * 0.97 + light * 0.7 + bloom * 0.45, 0, 1) * window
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
