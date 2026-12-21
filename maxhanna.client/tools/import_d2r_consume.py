"""Bake the Warlock Consume aura from the original overlay extraction.

`global/excel/overlay.txt` row 308 defines the Consume state overlay
`warlockconsume` as `global/overlays/warlock_consume.dcc`: one direction of
twenty cels (16 fps) showing a ring of fire around the character's feet.

The extraction has one Consume overlay. The runtime gives the ring a different
colour while the buff stands, based on the demon that was consumed:

* Goatman  - the original gold palette, for the physical damage bonus;
* Tainted  - a red-orange fire grade, for the fire skill bonus;
* Defiler  - a violet grade, for the magic skill bonus.

Each variant is written as a 20-column strip with the ring's centre as its
origin, so the runtime can draw it on the ground under the player.

Usage:
    python tools/import_d2r_consume.py
    python tools/import_d2r_consume.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "auras" / "warlock"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-consume-aura.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
OVERLAY = ("global", "overlays", "warlock_consume.dcc")
PALETTE_PATH = ("global", "palette", "units", "pal.dat")

SOURCE_CELL = 160
SOURCE_ORIGIN = (80, 100)
OUTPUT_CELL = 128
DRAW_SCALE = SOURCE_CELL / OUTPUT_CELL
FRAME_RATE = 16

# Ring centre measured from the DCC origin (-4, -31) in overlay source pixels.
RING_CENTRE = (SOURCE_ORIGIN[0] - 4, SOURCE_ORIGIN[1] - 31)
OUTPUT_ORIGIN = (
    round(RING_CENTRE[0] * OUTPUT_CELL / SOURCE_CELL),
    round(RING_CENTRE[1] * OUTPUT_CELL / SOURCE_CELL),
)

# position 0..1, (red, green, blue) ramps over the source cel's luminance.
FIRE_RAMP: list[tuple[float, tuple[int, int, int]]] = [
    (0.0, (96, 16, 8)),
    (0.35, (188, 48, 18)),
    (0.65, (244, 108, 32)),
    (0.85, (255, 178, 70)),
    (1.0, (255, 236, 178)),
]
MAGIC_RAMP: list[tuple[float, tuple[int, int, int]]] = [
    (0.0, (38, 16, 74)),
    (0.35, (96, 46, 176)),
    (0.65, (156, 96, 246)),
    (0.85, (205, 166, 255)),
    (1.0, (244, 232, 255)),
]

VARIANTS = (
    ("goatman", None),
    ("tainted", FIRE_RAMP),
    ("defiler", MAGIC_RAMP),
)


def ramp_colour(ramp: list[tuple[float, tuple[int, int, int]]], position: float) -> tuple[int, int, int]:
    value = max(0.0, min(1.0, position))
    for index in range(1, len(ramp)):
        high_pos, high_col = ramp[index]
        low_pos, low_col = ramp[index - 1]
        if value <= high_pos:
            blend = (value - low_pos) / max(0.0001, high_pos - low_pos)
            return tuple(
                round(low_col[channel] + (high_col[channel] - low_col[channel]) * blend)
                for channel in range(3)
            )
    return ramp[-1][1]


def tint(cel: Image.Image, ramp: list[tuple[float, tuple[int, int, int]]] | None) -> Image.Image:
    if ramp is None:
        return cel
    pixels = cel.load()
    for y in range(cel.height):
        for x in range(cel.width):
            red, green, blue, alpha = pixels[x, y]
            if alpha == 0:
                continue
            luminance = (red * 0.299 + green * 0.587 + blue * 0.114) / 255
            # The source palette tops out near 0.55, so stretch that range.
            position = (luminance - 0.015) / (0.55 - 0.015)
            colour = ramp_colour(ramp, position)
            pixels[x, y] = (colour[0], colour[1], colour[2], alpha)
    return cel


def load_frames(source: Path) -> list[Image.Image]:
    palette = [
        (red, green, blue) for blue, green, red in dcc.load_palette(source.joinpath(*PALETTE_PATH))
    ]
    animation = dcc.parse(source.joinpath(*OVERLAY).read_bytes())
    direction = animation["dirs"][0]
    frames: list[Image.Image] = []
    for index, frame in enumerate(direction["frames"]):
        tile = Image.new("RGBA", (SOURCE_CELL, SOURCE_CELL), (0, 0, 0, 0))
        left = SOURCE_ORIGIN[0] + frame["xmin"]
        top = SOURCE_ORIGIN[1] + frame["ymin"]
        if left < 0 or top < 0 or left + frame["width"] > SOURCE_CELL or top + frame["height"] > SOURCE_CELL:
            raise ValueError(f"warlock_consume frame {index} falls outside the source cell")
        tile.alpha_composite(
            dcc.frame_image(direction["bitmaps"][index], frame["width"], frame["height"], palette),
            (left, top),
        )
        frames.append(tile)
    return frames


def build_sheet(frames: list[Image.Image], ramp: list[tuple[float, tuple[int, int, int]]] | None) -> Image.Image:
    sheet = Image.new("RGBA", (len(frames) * OUTPUT_CELL, OUTPUT_CELL), (0, 0, 0, 0))
    for index, frame in enumerate(frames):
        tile = frame.copy()
        tile = tile.resize((OUTPUT_CELL, OUTPUT_CELL), Image.Resampling.LANCZOS)
        tile = tint(tile, ramp)
        sheet.alpha_composite(tile, (index * OUTPUT_CELL, 0))
    return sheet


def write_metadata(records: list[dict]) -> None:
    lines = [
        "/* Generated by tools/import_d2r_consume.py. Do not edit by hand. */",
        "",
        "export type ConsumeDemonKind = \"goatman\" | \"tainted\" | \"defiler\";",
        "",
        "export interface ConsumeAuraArt {",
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
        "export const CONSUME_AURA_ART: Record<ConsumeDemonKind, ConsumeAuraArt> = {",
    ]
    for record in records:
        lines.append(
            "  "
            + json.dumps(record["kind"])
            + ": { path: "
            + json.dumps(record["path"])
            + f", columns: {record['columns']}, rows: 1, frameRate: {FRAME_RATE}"
            + f", cell: {OUTPUT_CELL}, originX: {record['originX']}, originY: {record['originY']}, scale: {DRAW_SCALE:.2f} }},"
        )
    lines.append("};")
    lines.append("")
    METADATA.parent.mkdir(parents=True, exist_ok=True)
    METADATA.write_text("\n".join(lines), encoding="utf-8")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args(argv)
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")

    frames = load_frames(args.source)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    records = []
    for kind, ramp in VARIANTS:
        sheet = build_sheet(frames, ramp)
        sheet.save(OUTPUT_DIR / f"consume-{kind}.png", optimize=True)
        records.append({
            "kind": kind,
            "path": f"assets/d2survivors/auras/warlock/consume-{kind}.png",
            "columns": len(frames),
            "originX": OUTPUT_ORIGIN[0],
            "originY": OUTPUT_ORIGIN[1],
        })
        print(f"consume {kind:8} {sheet.width}x{sheet.height} {len(frames)} frames")
    write_metadata(records)
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
