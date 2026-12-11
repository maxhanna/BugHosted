"""Bake Miasma Chain's tether from the art the D2R extract ships for it.

`hd/missiles/miasma_chains.json` runs
`hd/vfx/particles/missiles/chaos_miasma/vfx_chaos_miasma_bolt_chain.particles`,
and that system draws the chain from `vfx/textures/graphic/T_FX_warlock_chain01`
(two bands of thorned links) with `T_FX_warlock_chain02_depth` behind it.  The
miasma that hangs off the links comes from the same system's plasma noise and
the ChaosMissile gradient.

The extract's band is white. The game tints it with the chaos magenta, so the
bands are baked in that colour here, not as bare metal: hot pink links with a
pale core and violet miasma running along them.  The band is baked at its own
size so the game can repeat it as a pattern along the arc: the links keep their
real shape and their real spacing.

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
FRAME_COUNT = 12

TEXTURES = {
    "chain": ("graphic", "T_FX_warlock_chain01.texture"),
    "depth": ("graphic", "T_FX_warlock_chain02_depth.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_02.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}

# The magenta the chaos particles tint the white band with.
CHAIN_TINT = np.array([236.0, 64.0, 208.0])
SPIKE_TINT = np.array([255.0, 126.0, 236.0])


def bake_frames(source: Path) -> list[Image.Image]:
    size = (FRAME_WIDTH, FRAME_HEIGHT)
    ramp = load_ramp(source, TEXTURES["gradient"])
    chain = load_gray(source, TEXTURES["chain"], size) ** 0.85
    depth = load_gray(source, TEXTURES["depth"], size)
    plasma = load_gray(source, TEXTURES["plasma"], size)

    # The links themselves, the pale line at their heart, and the soft bloom the
    # depth band gives the thorns.
    core = np.clip(chain ** 2.4, 0, 1)
    links = np.clip(chain - core * 0.55, 0, 1)
    bloom = np.clip(blur(chain, 4) * 1.5 + blur(depth, 7) * 0.9, 0, 1)
    miasma = ramp_lookup(ramp, 0.66)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        drift = int(round(FRAME_WIDTH * frame / FRAME_COUNT))
        # The miasma crawls along the links; the chain keeps its own shape.
        wisp = np.roll(plasma, drift, axis=1) * chain * (0.2 + 0.08 * math.sin(phase))
        pulse = 0.85 + 0.15 * math.sin(phase)

        colour = (
            CHAIN_TINT[None, None, :] * links[..., None]
            + SPIKE_TINT[None, None, :] * (core * 0.9)[..., None]
            + CHAIN_TINT[None, None, :] * bloom[..., None] * 0.55 * pulse
            + miasma[None, None, :] * wisp[..., None] * 1.1
        )
        alpha = np.clip(links * 0.95 + core * 0.95 + bloom * 0.3 * pulse + wisp * 0.55, 0, 1)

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
