"""Bake the Warlock's Hex overhead debuff marks from the D2R extract art.

D2R sets a hex mark over the head of every hexed monster. The extraction keeps
the same 24-frame overlay cel for all three hexes:

    global/overlays/hexbanedebuffeffect.dcc
    global/overlays/hexpurgedebuffeffect.dcc
    global/overlays/hexsyphondebuffeffect.dcc

The HD particle overlays give each hex its own colour ramp, so this importer
decodes the shared cel once and colours it with each hex's gradient:

    hd/vfx/textures/gradient/FX_T_gradientMap_Eldritch_Bane_02.texture
    hd/vfx/textures/gradient/FX_T_gradientMap_Eldritch_Purge_01.texture
    hd/vfx/textures/gradient/FX_T_gradientMap_Eldritch_Siphon_01.texture

    missiles/d2-hexdebuff-bane/0000.webp ...
    missiles/d2-hexdebuff-purge/0000.webp ...
    missiles/d2-hexdebuff-siphon/0000.webp ...
    missiles/manifest.json
    src/app/d2survivors/d2-missile-assets.generated.ts

Usage:
    python tools/import_d2r_hex_debuffs.py --source "D:/d2r extract/data"
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import d2r_dcc as dcc
from d2r_vfx_bake import (
    DEFAULT_SOURCE,
    blur,
    load_ramp,
    publish,
    ramp_lookup,
)

DCC_PATH = ("global", "overlays", "hexbanedebuffeffect.dcc")
PALETTE_PATH = ("global", "palette", "units", "pal.dat")
FRAME_DURATION_MS = 55
MAX_SIZE = 96

HEX_RAMPS = {
    "bane": ("gradient", "FX_T_gradientMap_Eldritch_Bane_02.texture"),
    "purge": ("gradient", "FX_T_gradientMap_Eldritch_Purge_01.texture"),
    "siphon": ("gradient", "FX_T_gradientMap_Eldritch_Siphon_01.texture"),
}
RUNTIME_IDS = {
    "bane": "d2-hexdebuff-bane",
    "purge": "d2-hexdebuff-purge",
    "siphon": "d2-hexdebuff-siphon",
}
SOURCE = "d2r extract hd warlock hex debuff particles"


def load_cels(source: Path) -> list[Image.Image]:
    """The shared overhead debuff cel, one image per frame, cropped to the mark."""
    palette = [(red, green, blue) for blue, green, red in dcc.load_palette(source.joinpath(*PALETTE_PATH))]
    animation = dcc.parse(source.joinpath(*DCC_PATH).read_bytes())
    direction = animation["dirs"][0]
    xmin, ymin = direction["box"][0], direction["box"][1]
    width, height = direction["box"][2], direction["box"][3]
    frames: list[Image.Image] = []
    for index, frame in enumerate(direction["frames"]):
        canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        canvas.alpha_composite(
            dcc.frame_image(direction["bitmaps"][index], frame["width"], frame["height"], palette),
            (frame["xmin"] - xmin, frame["ymin"] - ymin),
        )
        frames.append(canvas)
    bounds = [frame.getchannel("A").getbbox() for frame in frames]
    visible = [box for box in bounds if box]
    if not visible:
        raise RuntimeError("hex debuff cel has no visible pixels")
    left = max(0, min(box[0] for box in visible) - 2)
    top = max(0, min(box[1] for box in visible) - 2)
    right = min(width, max(box[2] for box in visible) + 2)
    bottom = min(height, max(box[3] for box in visible) + 2)
    cropped = [frame.crop((left, top, right, bottom)) for frame in frames]
    largest = max(max(frame.width, frame.height) for frame in cropped)
    if largest > MAX_SIZE:
        scale = MAX_SIZE / largest
        cropped = [
            frame.resize((max(1, round(frame.width * scale)), max(1, round(frame.height * scale))),
                         Image.Resampling.LANCZOS)
            for frame in cropped
        ]
    return cropped


def recolour(frame: Image.Image, ramp: np.ndarray) -> Image.Image:
    """Grade the dark blue cel with a hex ramp, keeping its glow as alpha."""
    pixels = np.asarray(frame, dtype=np.float64) / 255.0
    rgb = pixels[..., :3]
    alpha = pixels[..., 3]
    luminance = rgb.max(axis=2)
    value = np.clip((luminance - 0.05) / 0.50, 0.0, 1.0)
    glow = blur(alpha * value, 0.9)
    heat = np.clip(0.14 + 0.82 * value + 0.12 * glow, 0.0, 1.0)
    colour = ramp_lookup(ramp, heat)
    out_alpha = np.clip(alpha * (0.50 + 0.80 * value) + glow * 0.40, 0.0, 1.0)
    out = np.dstack([
        np.clip(colour, 0, 255),
        np.clip(out_alpha * 255.0, 0, 255),
    ]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")

    cels = load_cels(args.source)
    for name in ("bane", "purge", "siphon"):
        ramp = load_ramp(args.source, HEX_RAMPS[name])
        publish(
            [recolour(cel, ramp) for cel in cels],
            RUNTIME_IDS[name],
            source=SOURCE,
            texture_set=[
                "global/overlays/hexbanedebuffeffect.dcc",
                f"{HEX_RAMPS[name][0]}/{HEX_RAMPS[name][1]}",
            ],
            frame_duration_ms=FRAME_DURATION_MS,
        )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
