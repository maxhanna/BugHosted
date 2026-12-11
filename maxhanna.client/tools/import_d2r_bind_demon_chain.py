"""Bake Bind Demon's chain from the art the D2R extract ships for it.

`hd/missiles/bind_demon_channel.json` runs `vfx_bind_demon_chain.particles`, and
the binding overlay `overlays/warlock/binddemon/vfx_binddemon.particles` names
the same chain: `vfx/textures/graphic/T_FX_warlock_chain01` with the depth band
behind it, plasma ropes, the glow dot and the ChaosMissile gradient.

The extract's band is white and the game lights it white-hot orange for the
binding, so the frames are baked in that colour: ember links, a pale core and
the plasma running along them. The band is baked at its own size so the game can
repeat it as a pattern along the chain the cast throws and round the ring it
leaves on the ground.

    missiles/d2-bind-demon-chain/0000.webp ...  the frame strip
    missiles/manifest.json                      (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_bind_demon_chain.py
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
    rotate,
)

RUNTIME_ID = "d2-bind-demon-chain"
FRAME_WIDTH = 1024
FRAME_HEIGHT = 128
FRAME_COUNT = 12

TEXTURES = {
    "chain": ("graphic", "T_FX_warlock_chain01.texture"),
    "depth": ("graphic", "T_FX_warlock_chain02_depth.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_02.texture"),
    "glow": ("mask", "T_FX_Glow_Dot_01.texture"),
}

# The white-hot orange the binding's chain shows.
CHAIN_TINT = np.array([228.0, 96.0, 28.0])
CORE_TINT = np.array([255.0, 206.0, 132.0])


def bake_frames(source: Path) -> list[Image.Image]:
    size = (FRAME_WIDTH, FRAME_HEIGHT)
    chain = load_gray(source, TEXTURES["chain"], size) ** 0.85
    depth = load_gray(source, TEXTURES["depth"], size)
    plasma = load_gray(source, TEXTURES["plasma"], size)
    glow = load_gray(source, TEXTURES["glow"], size)

    # The links, the pale line at their heart, and the bloom the thorns throw.
    core = np.clip(chain ** 2.4, 0, 1)
    links = np.clip(chain - core * 0.55, 0, 1)
    bloom = np.clip(blur(chain, 4) * 1.4 + blur(depth, 6) * 0.8, 0, 1)
    embers = np.clip(glow * links * 1.4, 0, 1)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        drift = int(round(FRAME_WIDTH * frame / FRAME_COUNT))
        # The plasma runs along the links; the chain keeps its own shape.
        wisp = np.roll(plasma, drift, axis=1) * chain * (0.25 + 0.1 * math.sin(phase))
        pulse = 0.85 + 0.15 * math.sin(phase)
        twist = rotate(plasma, 40 * math.sin(phase)) * core

        colour = (
            CHAIN_TINT[None, None, :] * links[..., None] * 1.05
            + CORE_TINT[None, None, :] * (core * 0.52 + embers * 0.3)[..., None]
            + CHAIN_TINT[None, None, :] * bloom[..., None] * 0.7 * pulse
            + CORE_TINT[None, None, :] * twist[..., None] * 0.22
            + CHAIN_TINT[None, None, :] * wisp[..., None] * 0.8
        )
        alpha = np.clip(links * 0.95 + core * 0.95 + bloom * 0.32 * pulse + wisp * 0.5, 0, 1)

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
        source="d2r extract hd warlock bind demon chain particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
