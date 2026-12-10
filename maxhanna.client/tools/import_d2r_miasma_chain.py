"""Bake Miasma Chain's tether from the art the D2R extract ships for it.

`hd/missiles/miasma_chains.json` names its particle system, and that system
draws the chain from `vfx/textures/graphic/T_FX_warlock_chain01.texture`: one
long band of thorned links, meant to repeat along the tether.  The miasma that
hangs off it comes from the same system's plasma noise, and the ChaosMissile
gradient is the colour ramp those particles share with Miasma Bolt and Abyss.

The band is baked at its own size so the game can repeat it as a pattern along
the arc: the links keep their real shape and their real spacing.

    missiles/d2-miasma-chain/0000.webp ...    the frame strip
    missiles/manifest.json                    (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_miasma_chain.py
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

RUNTIME_ID = "d2-miasma-chain"
FRAME_WIDTH = 1024
FRAME_HEIGHT = 128
FRAME_COUNT = 6

TEXTURES = {
    "chain": ("graphic", "T_FX_warlock_chain01.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_02.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}


def bake_frames(source: Path) -> list[Image.Image]:
    size = (FRAME_WIDTH, FRAME_HEIGHT)
    ramp = load_ramp(source, TEXTURES["gradient"])
    chain = load_gray(source, TEXTURES["chain"], size) ** 0.85
    plasma = load_gray(source, TEXTURES["plasma"], size)

    # Silver links with a white-hot core, cold miasma hanging off their thorns.
    core = np.clip(chain ** 2.2, 0, 1)
    halo = np.clip(blur(chain, 5) * 1.35, 0, 1)
    silver = np.array([214.0, 222.0, 236.0])
    miasma = ramp_lookup(ramp, 0.62)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        drift = int(round(FRAME_WIDTH * frame / FRAME_COUNT))
        wisp = np.roll(plasma, drift, axis=1) * chain * (0.12 + 0.06 * math.sin(phase))
        # The miasma pulses along the chain instead of the links moving.
        pulse = 0.85 + 0.15 * math.sin(phase)

        colour = (silver[None, None, :] * chain[..., None]
                  + np.array([36.0, 24.0, 60.0]) * miasma[None, None, :] * halo[..., None] * 0.5
                  + np.array([255.0, 255.0, 255.0]) * (core * 0.5)[..., None]
                  + miasma[None, None, :] * wisp[..., None] * 0.9)
        alpha = np.clip(chain * 0.95 + halo * 0.28 * pulse + wisp * 0.5, 0, 1)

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
        source="d2r extract hd warlock chain particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
