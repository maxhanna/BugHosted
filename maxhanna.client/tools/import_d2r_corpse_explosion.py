"""Bake the original Corpse Explosion gore and fire into one missile strip.

`global/excel/missiles.txt` defines `corpseexplosion` (row 115) as the
`CorpseExplodeGuts` cel with an orange fire light (255, 178, 64) and the
`bigblood1` / `bigblood2` sub-missiles.  The four source cels in the D2R
extraction are therefore:

* `global/missiles/corpseexplodeguts.dcc`     - the red gore and bone chunks;
* `global/missiles/extra/bloodlarge01.dcc`    - `bigblood1` blood burst;
* `global/missiles/extra/bloodlarge02.dcc`    - `bigblood2` blood burst;
* `global/missiles/fsexplode.dcc`             - the orange fireball and smoke.

They are composited on one shared canvas in the original units palette and
written as `d2-corpseexplode` so Death Sentry and the Corpse Explosion skill
play the same guts-and-fire animation instead of the blue sentry sparks.

Usage:
    python tools/import_d2r_corpse_explosion.py
    python tools/import_d2r_corpse_explosion.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc
from d2r_vfx_bake import publish

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
PALETTE_PATH = ("global", "palette", "units", "pal.dat")
GUTS_DCC = ("global", "missiles", "corpseexplodeguts.dcc")
BLOOD1_DCC = ("global", "missiles", "bloodlarge01.dcc")
BLOOD2_DCC = ("global", "missiles", "bloodlarge02.dcc")
FIRE_DCC = ("global", "missiles", "fsexplode.dcc")

RUNTIME_ID = "d2-corpseexplode"
SOURCE_LABEL = "d2r extract corpse explosion composite"
FRAME_COUNT = 16
FRAME_MS = 40  # Diablo II plays missile cels at 25 frames a second.
CANVAS_WIDTH = 240
CANVAS_HEIGHT = 168
ORIGIN_X = 120
ORIGIN_Y = 84
FIRE_SCALE = 1.35
FIRE_RISE = 8
BLOOD_SCALE = 1.2
BLOOD_OFFSETS = ((-38, 8), (36, 12))


def load_direction(source: Path, relative: tuple[str, ...],
                   palette: list[tuple[int, int, int]]) -> list[Image.Image]:
    """Render direction 0 of a DCC as RGBA cels positioned in unit space."""
    animation = dcc.parse(source.joinpath(*relative).read_bytes())
    direction = animation["dirs"][0]
    frames: list[Image.Image] = []
    for index, frame in enumerate(direction["frames"]):
        cel = dcc.frame_image(
            direction["bitmaps"][index], frame["width"], frame["height"], palette,
        )
        canvas = Image.new("RGBA", (CANVAS_WIDTH, CANVAS_HEIGHT), (0, 0, 0, 0))
        canvas.alpha_composite(cel, (ORIGIN_X + frame["xmin"], ORIGIN_Y + frame["ymin"]))
        frames.append(canvas)
    return frames


def scaled(cel: Image.Image, scale: float, offset_x: float = 0, offset_y: float = 0) -> Image.Image:
    """Scale a full-canvas cel around the unit origin and shift it."""
    width = max(1, round(CANVAS_WIDTH * scale))
    height = max(1, round(CANVAS_HEIGHT * scale))
    resized = cel.resize((width, height), Image.LANCZOS)
    canvas = Image.new("RGBA", (CANVAS_WIDTH, CANVAS_HEIGHT), (0, 0, 0, 0))
    left = round(ORIGIN_X - ORIGIN_X * scale + offset_x)
    top = round(ORIGIN_Y - ORIGIN_Y * scale + offset_y)
    canvas.alpha_composite(resized, (left, top))
    return canvas


def bake(source: Path) -> list[Image.Image]:
    palette = [
        (red, green, blue) for blue, green, red in dcc.load_palette(source.joinpath(*PALETTE_PATH))
    ]
    guts = load_direction(source, GUTS_DCC, palette)
    fire = load_direction(source, FIRE_DCC, palette)
    blood1 = load_direction(source, BLOOD1_DCC, palette)
    blood2 = load_direction(source, BLOOD2_DCC, palette)

    frames: list[Image.Image] = []
    for index in range(FRAME_COUNT):
        canvas = Image.new("RGBA", (CANVAS_WIDTH, CANVAS_HEIGHT), (0, 0, 0, 0))
        # The two bigblood sub-missiles land on the ground under the corpse.
        blood_index = index - 2
        if 0 <= blood_index < len(blood1):
            canvas.alpha_composite(scaled(blood1[blood_index], BLOOD_SCALE, *BLOOD_OFFSETS[0]))
            canvas.alpha_composite(scaled(blood2[blood_index], BLOOD_SCALE, *BLOOD_OFFSETS[1]))
        # Orange fireball and smoke behind the flying chunks.
        fire_index = round(index * (len(fire) - 1) / (FRAME_COUNT - 1))
        canvas.alpha_composite(scaled(fire[fire_index], FIRE_SCALE, 0, -FIRE_RISE))
        # The corpse-explosion gore, held on its last cel for the final ticks.
        guts_index = min(len(guts) - 1, round(index * (len(guts) - 1) / (FRAME_COUNT - 1)))
        canvas.alpha_composite(guts[guts_index])
        frames.append(canvas)
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args(argv)
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")

    publish(
        bake(args.source),
        RUNTIME_ID,
        source=SOURCE_LABEL,
        texture_set=[
            "corpseexplodeguts.dcc",
            "bloodlarge01.dcc",
            "bloodlarge02.dcc",
            "fsexplode.dcc",
        ],
        frame_duration_ms=FRAME_MS,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
