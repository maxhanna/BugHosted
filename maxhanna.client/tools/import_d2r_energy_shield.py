"""Build the sorceress Energy Shield sprite from the D2R overlay extraction.

Diablo II draws the Energy Shield buff as a small glowing ball that floats above
the caster's head; it is not the skill's inventory icon. ``global/excel/overlay.txt``
maps the ``energyshield`` overlay to the ``ManaShieldBall`` artwork:

    energyshield  ManaShieldBall  8 frames  AnimRate 8  1 direction

so the sprite is ``global/overlays/manashieldball.dcc``: a single 8-frame
direction whose cels sit ~93px above the character's feet, which is just over the
head. The frames are composited at their own unit-space offsets with the feet at
(64, 112) on a 128px cell, the same anchor the armor auras use, so the runtime
sits the ball over the hero without a hand-picked lift.

The same table's ``energyshieldhit0``..``energyshieldhit7`` rows are the flash the
game plays when the shield absorbs a blow: eight directions of ``ManaShieldDir00``
..``ManaShieldDir14``, 9 frames each at AnimRate 16. Row 0 cracks on the hero's
right (east) and the rows run clockwise - south-east, south, south-west, west,
north-west, north, north-east - which is the order the runtime picks from the
blow's angle. They bake into one 9x8 sheet on the same 128px cell and origin.

``units/pal.dat`` stores BGR triples, so the palette is converted before the
frames are painted; reading it as RGB swaps red and blue.

Usage:
    python tools/import_d2r_energy_shield.py
    python tools/import_d2r_energy_shield.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_PATH = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "auras" / "sorceress" / "energy-shield.png"
HIT_OUTPUT_PATH = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "auras" / "sorceress" / "energy-shield-hit.png"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-energy-shield.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

CELL = 128
ORIGIN = (64, 112)
# Bump when the generated sheet changes so caches fetch the corrected art.
ASSET_VERSION = 1
# overlay.txt's AnimRate column is the frames-per-second the game plays at.
OVERLAY_ROW = "energyshield"
# The eight hit flashes, in the clockwise order their cracks appear.
HIT_OVERLAY_ROWS = [f"energyshieldhit{index}" for index in range(8)]


def read_overlay(source: Path, name: str = OVERLAY_ROW) -> dict[str, str]:
    """One overlay table row, so the artwork name and rate stay the game's."""
    path = source / "global" / "excel" / "overlay.txt"
    lines = path.read_text(errors="replace").splitlines()
    header = lines[0].split("\t")
    for line in lines[1:]:
        row = line.split("\t")
        if row and row[0].strip().lower() == name:
            return dict(zip(header, row))
    raise ValueError(f"overlay.txt has no {name} row")


def build_sheet(source: Path, palette: list[tuple[int, int, int]], overlay: dict[str, str]) -> tuple[Image.Image, int, int]:
    path = source / "global" / "overlays" / f"{overlay['Filename'].strip().lower()}.dcc"
    if not path.exists():
        raise FileNotFoundError(f"missing energy shield overlay: {path}")
    direction = dcc.parse(path.read_bytes())["dirs"][0]
    frames = direction["frames"]
    expected = int(overlay["*Frames"])
    if len(frames) != expected:
        raise ValueError(f"{path.name} has {len(frames)} frames, overlay.txt says {expected}")

    sheet = Image.new("RGBA", (len(frames) * CELL, CELL), (0, 0, 0, 0))
    for index, (frame, bitmap) in enumerate(zip(frames, direction["bitmaps"])):
        left = ORIGIN[0] + frame["xmin"]
        top = ORIGIN[1] + frame["ymin"]
        if left < 0 or top < 0 or left + frame["width"] > CELL or top + frame["height"] > CELL:
            raise ValueError(f"frame {index} falls outside the {CELL}px cell")
        tile = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
        tile.alpha_composite(
            dcc.frame_image(bitmap, frame["width"], frame["height"], palette),
            (left, top),
        )
        sheet.alpha_composite(tile, (index * CELL, 0))

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUTPUT_PATH, optimize=True)
    return sheet, len(frames), int(overlay["AnimRate"])


def build_hit_sheet(source: Path, palette: list[tuple[int, int, int]]) -> tuple[Image.Image, int, int, int]:
    """The eight hit flashes as one sheet: nine frames across, one row per facing."""
    overlays = [read_overlay(source, name) for name in HIT_OVERLAY_ROWS]
    columns = int(overlays[0]["*Frames"])
    frame_rate = int(overlays[0]["AnimRate"])
    for name, overlay in zip(HIT_OVERLAY_ROWS, overlays):
        if int(overlay["*Frames"]) != columns or int(overlay["AnimRate"]) != frame_rate:
            raise ValueError(f"{name} disagrees with {HIT_OVERLAY_ROWS[0]} on frames or rate")
    sheet = Image.new("RGBA", (columns * CELL, len(overlays) * CELL), (0, 0, 0, 0))
    for row_index, overlay in enumerate(overlays):
        path = source / "global" / "overlays" / f"{overlay['Filename'].strip().lower()}.dcc"
        if not path.exists():
            raise FileNotFoundError(f"missing energy shield hit overlay: {path}")
        direction = dcc.parse(path.read_bytes())["dirs"][0]
        frames = direction["frames"]
        if len(frames) != columns:
            raise ValueError(f"{path.name} has {len(frames)} frames, overlay.txt says {columns}")
        for index, (frame, bitmap) in enumerate(zip(frames, direction["bitmaps"])):
            left = ORIGIN[0] + frame["xmin"]
            top = ORIGIN[1] + frame["ymin"]
            if left < 0 or top < 0 or left + frame["width"] > CELL or top + frame["height"] > CELL:
                raise ValueError(f"{path.name} frame {index} falls outside the {CELL}px cell")
            tile = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
            tile.alpha_composite(
                dcc.frame_image(bitmap, frame["width"], frame["height"], palette),
                (left, top),
            )
            sheet.alpha_composite(tile, (index * CELL, row_index * CELL))
    HIT_OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(HIT_OUTPUT_PATH, optimize=True)
    return sheet, columns, len(overlays), frame_rate


def write_metadata(columns: int, frame_rate: int, hit_columns: int, hit_rows: int, hit_frame_rate: int) -> None:
    lines = [
        "/* Generated by tools/import_d2r_energy_shield.py. Do not edit by hand. */",
        "",
        "export interface EnergyShieldArt {",
        "  path: string;",
        "  columns: number;",
        "  rows: number;",
        "  frameRate: number;",
        "  cell: number;",
        "  originX: number;",
        "  originY: number;",
        "  scale: number;",
        "}",
        "",
        "// overlay.txt's `energyshield` row: the ManaShieldBall that floats over the",
        "// caster's head, one 8-frame direction.",
        "export const ENERGY_SHIELD_ART: EnergyShieldArt = {",
        f'  path: "assets/d2survivors/auras/sorceress/energy-shield.png?v={ASSET_VERSION}",',
        f"  columns: {columns},",
        "  rows: 1,",
        f"  frameRate: {frame_rate},",
        f"  cell: {CELL},",
        f"  originX: {ORIGIN[0]},",
        f"  originY: {ORIGIN[1]},",
        "  scale: 1.0,",
        "};",
        "",
        "// overlay.txt's `energyshieldhit0`..`energyshieldhit7` rows: the flash the",
        "// shield plays when it absorbs a blow, nine frames per direction. Row 0",
        "// cracks on the hero's right and the rows run clockwise, so the runtime",
        "// picks the row from the incoming blow's angle.",
        "export const ENERGY_SHIELD_HIT_ART: EnergyShieldArt = {",
        f'  path: "assets/d2survivors/auras/sorceress/energy-shield-hit.png?v={ASSET_VERSION}",',
        f"  columns: {hit_columns},",
        f"  rows: {hit_rows},",
        f"  frameRate: {hit_frame_rate},",
        f"  cell: {CELL},",
        f"  originX: {ORIGIN[0]},",
        f"  originY: {ORIGIN[1]},",
        "  scale: 1.0,",
        "};",
        "",
    ]
    METADATA.parent.mkdir(parents=True, exist_ok=True)
    METADATA.write_text("\n".join(lines), encoding="utf-8")


def build(source: Path) -> None:
    # `pal.dat` stores BGR; reading it as RGB would swap red and blue.
    palette = [(red, green, blue) for blue, green, red in
               dcc.load_palette(source / "global" / "palette" / "units" / "pal.dat")]
    overlay = read_overlay(source)
    sheet, columns, frame_rate = build_sheet(source, palette, overlay)
    hit_sheet, hit_columns, hit_rows, hit_frame_rate = build_hit_sheet(source, palette)
    write_metadata(columns, frame_rate, hit_columns, hit_rows, hit_frame_rate)
    print(f"energy-shield     {sheet.width:4}x{sheet.height:<4} {columns:2} frames x 1 row at {frame_rate} fps")
    print(f"energy-shield-hit {hit_sheet.width:4}x{hit_sheet.height:<4} {hit_columns:2} frames x {hit_rows} rows at {hit_frame_rate} fps")
    print(f"wrote {OUTPUT_PATH.relative_to(PROJECT_ROOT)}")
    print(f"wrote {HIT_OUTPUT_PATH.relative_to(PROJECT_ROOT)}")
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args(argv)
    if not (args.source / "global" / "overlays").is_dir():
        print(f"missing overlay extraction: {args.source / 'global' / 'overlays'}")
        return 1
    build(args.source)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
