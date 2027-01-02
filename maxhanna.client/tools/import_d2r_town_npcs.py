"""Bake the act-towns' standing townsfolk from the D2R extraction.

Each act's town keeps a potion seller and Deckard Cain. Both are town NPCs with
their own monster code in `monstats.txt` - Akara `PS`, Fara `OF`, Ormus `OR`,
Jamella `ja`, Malah `XT`, Cain `DC` - and carry an eight-direction neutral (`nu`)
clip under `global/monsters/<code>/tr`, which is what an NPC standing in a town
plays.

The cells keep Diablo II's own pixel scale: every cel is placed at the DCC
coordinates of its own direction and frame, around one origin at the NPC's feet,
so the NPC never jitters between frames or when it turns to face the hero.

Usage:
    python tools/import_d2r_town_npcs.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc
import import_d2r_enemy_atlases as tool

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "npcs"
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-town-npcs.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

# slug -> (monstats code, full name)
NPCS = (
    ("akara", "PS", "Akara"),
    ("fara", "OF", "Fara"),
    ("ormus", "OR", "Ormus"),
    ("jamella", "ja", "Jamella"),
    ("malah", "XT", "Malah"),
    ("cain", "DC", "Deckard Cain"),
    # The blacksmiths: one per act, each with repair and a shelf of steel.
    ("charsi", "CI", "Charsi"),
    ("hratli", "HR", "Hratli"),
    ("halbu", "20", "Halbu"),
    ("larzuk", "XR", "Larzuk"),
    # Atma of Lut Gholein: her neutral clip is a single eight-direction DCC
    # (`astrlitnuhth.dcc`) rather than one file per facing.
    ("atma", "AS", "Atma"),
    # The town gamblers: one per act, plus Anya after her rescue in Act V.
    ("gheed", "GH", "Gheed"),
    ("elzix", "EL", "Elzix"),
    ("alkor", "AL", "Alkor"),
    ("nihlathak", "0J", "Nihlathak"),
    ("anya", "XS", "Anya"),
    # Asheara, the Kurast Docks mercenary captain for the Gidbinn turn-in.
    ("asheara", "ah", "Asheara"),
)

DIRECTIONS = 8
COLUMNS = 8
FRAME_RATE = 8
BORDER = 4
# The game draws one Diablo II pixel as this many world units (see
# ENEMY_D2_PIX_HEIGHTS, which are D2 pixel heights times the same factor).
D2_PIXEL_WORLD_SCALE = 90 / 77


def feet_shadow_x(sheet: Image.Image, cell_width: int, cell_height: int,
                  columns: int, origin_x: int) -> float:
    """Where the feet sit across the cell, as an offset from the art origin.

    The cell is as wide as the widest pose of every facing, so a townsfolk who
    spreads an arm or leans on a staff does not stand in its middle: Cain's feet
    are a hand's width left of the cell centre. The shadow has to go where the
    feet are, or it reads as a second, offset body on the floor.
    """
    total_x = 0.0
    total_weight = 0.0
    for direction in range(DIRECTIONS):
        for frame in range(columns):
            cell = sheet.crop((frame * cell_width, direction * cell_height,
                               (frame + 1) * cell_width, (direction + 1) * cell_height))
            alpha = cell.getchannel("A")
            bbox = alpha.getbbox()
            if bbox is None:
                continue
            top, bottom = bbox[1], bbox[3]
            rows = max(3, (bottom - top) // 8)
            feet = alpha.crop((0, max(0, bottom - rows), cell_width, bottom))
            for y in range(feet.height):
                for column, value in enumerate(feet.crop((0, y, cell_width, y + 1)).tobytes()):
                    if value:
                        total_x += column * value
                        total_weight += value
    if total_weight <= 0:
        return 0.0
    return round(total_x / total_weight - origin_x, 1)


def build(source: Path, slug: str, code: str) -> dict:
    monster_dir = source / "global" / "monsters" / code
    path = tool.find_animation(monster_dir, "nu")
    if path is None:
        raise SystemExit(f"{slug}: {code} has no neutral animation")
    animation = dcc.parse(path.read_bytes())
    if animation["directions"] < DIRECTIONS:
        raise SystemExit(f"{slug}: only {animation['directions']} directions")

    frames = min(COLUMNS, animation["frames_per_dir"])
    boxes = [(frame["xmin"], frame["ymin"],
              frame["xmin"] + frame["width"], frame["ymin"] + frame["height"])
             for direction in range(DIRECTIONS)
             for frame in animation["dirs"][direction]["frames"][:frames]]
    xmin = min(box[0] for box in boxes)
    ymin = min(box[1] for box in boxes)
    xmax = max(box[2] for box in boxes)
    ymax = max(box[3] for box in boxes)
    cell_width = (xmax - xmin) + BORDER * 2
    cell_height = (ymax - ymin) + BORDER * 2
    origin_x = -xmin + BORDER
    origin_y = -ymin + BORDER

    sheet = Image.new("RGBA", (cell_width * frames, cell_height * DIRECTIONS), (0, 0, 0, 0))
    for direction in range(DIRECTIONS):
        # frame_crop returns a canvas the size of this direction's own DCC box,
        # so place it at that box's corner, not the union's corner. Using the
        # union corner shifts every turn by the difference and reads as a
        # sideways teleport.
        direction_xmin, direction_ymin, _, _ = animation["dirs"][direction]["box"]
        for frame in range(frames):
            cel = tool.frame_crop(animation, direction, frame)
            sheet.alpha_composite(cel, (frame * cell_width + origin_x + direction_xmin,
                                        direction * cell_height + origin_y + direction_ymin))

    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    destination = ASSET_ROOT / f"{slug}.png"
    sheet.save(destination, optimize=True)
    written = Image.open(destination)
    assert written.size == sheet.size, f"{slug} saved {written.size}"
    return {
        "slug": slug,
        "cell_width": cell_width,
        "cell_height": cell_height,
        "origin_x": origin_x,
        "origin_y": origin_y,
        "shadow_x": feet_shadow_x(sheet, cell_width, cell_height, frames, origin_x),
        "columns": frames,
        "pixel_height": ymax - ymin,
        "height": round((ymax - ymin) * D2_PIXEL_WORLD_SCALE),
        "source": f"{path.parent.name}/{path.name}",
    }


def main(argv: list[str]) -> int:
    source = Path(argv[0]) if argv else DEFAULT_SOURCE
    if not source.is_dir():
        raise SystemExit(f"D2R extraction not found: {source}")
    tool.CURRENT_PALETTE = tool.load_units_palette(
        source / "global" / "palette" / "units" / "pal.dat")

    entries = []
    for slug, code, name in NPCS:
        entry = build(source, slug, code)
        entry["name"] = name
        entries.append(entry)
        print(f"{slug:9s} {code:3s} cell {entry['cell_width']}x{entry['cell_height']} "
              f"origin {entry['origin_x']}/{entry['origin_y']} frames {entry['columns']} "
              f"height {entry['height']} ({entry['source']})")

    lines = [
        "/* Generated by tools/import_d2r_town_npcs.py. Do not edit by hand. */",
        "",
        "export interface D2TownNpcArt {",
        "  /** One sheet: one row per facing, one column per idle frame. */",
        "  readonly path: string;",
        "  readonly columns: number;",
        "  readonly rows: number;",
        "  readonly frameRate: number;",
        "  readonly cellWidth: number;",
        "  readonly cellHeight: number;",
        "  /** The NPC's feet inside one cell, in Diablo II pixels. */",
        "  readonly originX: number;",
        "  readonly originY: number;",
        "  /** How far the feet stand from the origin, across the cell, in D2 pixels. */",
        "  readonly shadowX: number;",
        "  /** How tall the NPC stands in the sheet, and in world units. */",
        "  readonly pixelHeight: number;",
        "  readonly height: number;",
        "}",
        "",
        "export const D2_TOWN_NPC_ART: Readonly<Record<string, D2TownNpcArt>> = {",
    ]
    for entry in entries:
        lines.append(
            f'  {entry["slug"]}: {{ path: "assets/d2survivors/npcs/{entry["slug"]}.png", '
            f'columns: {entry["columns"]}, rows: {DIRECTIONS}, frameRate: {FRAME_RATE}, '
            f'cellWidth: {entry["cell_width"]}, cellHeight: {entry["cell_height"]}, '
            f'originX: {entry["origin_x"]}, originY: {entry["origin_y"]}, '
            f'shadowX: {entry["shadow_x"]}, '
            f'pixelHeight: {entry["pixel_height"]}, height: {entry["height"]} }},')
    lines += ["};", ""]
    GENERATED.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {GENERATED.name} for {len(entries)} town NPCs")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
