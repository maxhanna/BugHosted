"""Build the shrine effect sheets from the D2R overlay extraction.

Diablo II draws a looping overlay over a hero while a shrine's gift holds. Each
gift has its own overlay under ``global/overlays``: the red ember swirl of the
Combat Shrine, the blue shimmer of the Mana Recharge Shrine, the four resist
swirls and so on. Every one is a single-direction DCC whose cels sit in unit
space around the character's feet.

The importer keeps every cel of a loop in one shared, tight crop, so the swirl
turns in place, and records where the feet sit inside that crop. The runtime
anchors the foot point to the hero and plays the loop while the gift holds.

Usage:
    python tools/import_d2r_shrine_overlays.py
    python tools/import_d2r_shrine_overlays.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import deque
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "effects"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-shrine-overlays.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

# shrine id (this game's), source DCC, output slug. Only a shrine whose gift
# holds for a time draws an overlay; the instant gifts (health, mana, gem and
# the trap shrines) hold nothing to show.
OVERLAYS = (
    ("manaRecharge", "global/overlays/shrinemanaregen.dcc", "shrine-mana-recharge"),
    ("armor", "global/overlays/shrinearmor.dcc", "shrine-armor"),
    ("combat", "global/overlays/shrinecombat.dcc", "shrine-combat"),
    ("resistFire", "global/overlays/shrineresistfire.dcc", "shrine-resist-fire"),
    ("resistCold", "global/overlays/shrineresistcold.dcc", "shrine-resist-cold"),
    ("resistLightning", "global/overlays/shrineresistlightning.dcc", "shrine-resist-lightning"),
    ("resistPoison", "global/overlays/shrineresistpoison.dcc", "shrine-resist-poison"),
    ("skill", "global/overlays/shrineskill.dcc", "shrine-skill"),
    ("stamina", "global/overlays/shrinestamina.dcc", "shrine-stamina"),
    ("experience", "global/overlays/shrineexperience.dcc", "shrine-experience"),
)

# D2 plays these loops at its own 25 frames a second; a step slower reads as a
# slow shimmer over the hero instead of a flicker.
FRAME_RATE = 16


def load_animation(source: Path, relative: str) -> dict:
    path = source / relative
    if not path.exists():
        raise FileNotFoundError(f"missing overlay {relative!r} below {source}")
    return dcc.parse(path.read_bytes())["dirs"][0]


def clear_outer_black(image: Image.Image, threshold: int = 12) -> int:
    """Make the black backdrop of an overlay clear, not a black box.

    D2's overlay DCCs carry a near-black backdrop behind the glow. Normal alpha
    blending shows that backdrop as a black square over the hero. Remove only
    near-black pixels joined to the outside of the sheet, so black details
    enclosed by the icon stay visible.
    """
    pixels = image.load()
    width, height = image.size

    def is_black(x: int, y: int) -> bool:
        red, green, blue, alpha = pixels[x, y]
        return alpha > 0 and max(red, green, blue) <= threshold

    queue: deque[tuple[int, int]] = deque()
    seen: set[tuple[int, int]] = set()
    for y in range(height):
        for x in range(width):
            if not is_black(x, y):
                continue
            touches_outside = x == 0 or y == 0 or x == width - 1 or y == height - 1
            if not touches_outside:
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if pixels[nx, ny][3] == 0:
                        touches_outside = True
                        break
            if touches_outside:
                seen.add((x, y))
                queue.append((x, y))

    while queue:
        x, y = queue.popleft()
        pixels[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if not (0 <= nx < width and 0 <= ny < height):
                continue
            if (nx, ny) not in seen and is_black(nx, ny):
                seen.add((nx, ny))
                queue.append((nx, ny))

    return len(seen)


def build_overlay(source: Path, relative: str, slug: str, palette: list[tuple[int, int, int]]) -> dict:
    direction = load_animation(source, relative)
    frames = direction["frames"]
    bitmaps = direction["bitmaps"]
    if not frames:
        raise ValueError(f"{relative}: no frames")

    left = min(frame["xmin"] for frame in frames)
    right = max(frame["xmin"] + frame["width"] for frame in frames)
    top = min(frame["ymin"] for frame in frames)
    bottom = max(frame["ymin"] + frame["height"] for frame in frames)
    cell_width = right - left
    cell_height = bottom - top

    sheet = Image.new("RGBA", (cell_width * len(frames), cell_height), (0, 0, 0, 0))
    for index, (frame, bitmap) in enumerate(zip(frames, bitmaps)):
        cel = dcc.frame_image(bitmap, frame["width"], frame["height"], palette)
        sheet.alpha_composite(cel, (index * cell_width + frame["xmin"] - left, frame["ymin"] - top))

    removed = clear_outer_black(sheet)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    output = OUTPUT_DIR / f"{slug}.png"
    sheet.save(output, optimize=True)
    print(f"{slug:22} {sheet.width:4}x{sheet.height:<4} {len(frames):2} frames, cell {cell_width}x{cell_height}, {removed} black px cleared")
    return {
        "path": f"assets/d2survivors/effects/{slug}.png",
        "columns": len(frames),
        "frameRate": FRAME_RATE,
        "cellWidth": cell_width,
        "cellHeight": cell_height,
        # The character's feet inside the shared crop, in D2 pixels.
        "originX": -left,
        "originY": -top,
    }


def key_union() -> str:
    return " | ".join(f'"{key}"' for key, _source, _slug in OVERLAYS)


def write_metadata(records: list[dict]) -> None:
    lines = [
        "/* Generated by tools/import_d2r_shrine_overlays.py. Do not edit by hand. */",
        "",
        "export interface D2ShrineOverlayArt {",
        "  path: string;",
        "  columns: number;",
        "  frameRate: number;",
        "  cellWidth: number;",
        "  cellHeight: number;",
        "  /** Pixels from the left of the shared crop to the character's feet. */",
        "  originX: number;",
        "  /** Pixels from the top of the shared crop to the character's feet. */",
        "  originY: number;",
        "}",
        "",
        f"export const D2_SHRINE_OVERLAY_ART: Record<{key_union()}, D2ShrineOverlayArt> = {{",
    ]
    for record in records:
        lines.append(
            f"  {record['key']}: {{ path: {json.dumps(record['path'])}, columns: {record['columns']}, "
            f"frameRate: {record['frameRate']}, cellWidth: {record['cellWidth']}, "
            f"cellHeight: {record['cellHeight']}, originX: {record['originX']}, originY: {record['originY']} }},"
        )
    lines.append("};")
    lines.append("")
    METADATA.parent.mkdir(parents=True, exist_ok=True)
    METADATA.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")


def build(source: Path) -> None:
    palette = dcc.load_palette(source / "global" / "palette" / "units" / "pal.dat")
    records = []
    for key, relative, slug in OVERLAYS:
        record = build_overlay(source, relative, slug, palette)
        record["key"] = key
        records.append(record)
    write_metadata(records)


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
