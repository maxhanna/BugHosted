"""Export fixed super-chest points from the preset maps.

Diablo II puts super chests on fixed map markers instead of rolling them among
normal chest stands: ``PlaceUniqueChest`` objects in ruined cottages, Lower
Kurast campfire tiles, Durance rooms, and other presets, ``SpecialChest100`` in
Act V, and the ``horadriccubechest`` in Halls of the Dead Level 3.  This tool
reads the room plans the worlds were built from, reads
each preset's object list, and converts every marker to the final map's own
pixel space.  A few areas whose preset rooms do not carry a unique-chest marker
fall back to their fixed chest/treasure markers up to the zone's known count.

Outputs ``src/app/d2survivors/d2-super-chests.generated.ts``.

Usage:
    python tools/import_d2_super_chests.py
    python tools/import_d2_super_chests.py --source "D:/d2r extract/data"
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import render_d2r_tristram as tristram  # noqa: E402

DEFAULT_SOURCES = (
    Path(r"D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)
WORLD_MANIFEST = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-worlds.generated.ts"
WORLD_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
SEED_PLANS = {
    1: PROJECT_ROOT / "tools" / "d2-levels" / "act1-seed1337-rooms.json",
    2: PROJECT_ROOT / "tools" / "d2-levels" / "act2-seed1337-rooms.json",
    3: PROJECT_ROOT / "tools" / "d2-levels" / "act3-seed1337-rooms.json",
    4: PROJECT_ROOT / "tools" / "d2-levels" / "act4-seed1337-rooms.json",
    5: PROJECT_ROOT / "tools" / "d2-levels" / "act5-seed1337-rooms.json",
}
GENERATED_TS = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-super-chests.generated.ts"

# Object names treated as fixed super-chest markers: PlaceUniqueChest,
# SpecialChest100, and the Halls of the Dead Level 3 horadriccubechest.
PRIMARY_CLASS_WORDS = ("placeuniquechest", "specialchest100", "horadriccubechest")
# Preset markers in these areas do not count as super chests.
SKIP_AREAS = {"Arcane Sanctuary"}
# Areas whose actual preset rooms have no unique-chest object marker.  Use their
# fixed preset treasure/chest markers, capped to the zone's known super count.
FALLBACK_LIMITS = {
    "Lower Kurast": 3,
    "Kurast Bazaar": 1,
    "Durance of Hate Level 2": 2,
}
FALLBACK_CLASS_WORDS = (
    "placerandomtreasurechest", "largechestl", "largechestr",
    "chest5", "chest6", "chest7", "chest8",
)
TILE_WIDTH = 160
TILE_HEIGHT = 80


def find_source() -> Path:
    for source in DEFAULT_SOURCES:
        if (source / "global" / "excel" / "objects.txt").exists():
            return source
    raise SystemExit("D2R extract not found; pass --source")


def load_worlds() -> dict[str, str]:
    text = WORLD_MANIFEST.read_text(encoding="utf-8")
    return {match.group(1): match.group(2)
            for match in re.finditer(r'area: "([^"]+)",\s*slug: "([^"]+)"', text)}


def room_boxes(rooms: list[dict], scenes: dict[str, object]) -> list[list]:
    """Gather consecutive seed rectangles into the DS1 boxes the builder stamps."""
    boxes: list[list] = []
    for room in rooms:
        relative = room["path"]
        column, row = int(room["x"]), int(room["y"])
        width, height = int(room["width"]), int(room["height"])
        scene = scenes[relative]
        piece_width = max(1, scene.width - 1)
        piece_height = max(1, scene.height - 1)
        if boxes and boxes[-1][0] == relative:
            box = boxes[-1]
            left = min(box[1], column)
            top = min(box[2], row)
            right = max(box[3], column + width)
            bottom = max(box[4], row + height)
            if right - left <= piece_width and bottom - top <= piece_height:
                boxes[-1] = [relative, left, top, right, bottom]
                continue
        boxes.append([relative, column, row, column + width, row + height])
    return boxes


def marker_points(
    scene, column: int, row: int, presets: dict[tuple[int, int], str],
    act: int, cell_origin: dict[str, float], classes: tuple[str, ...],
) -> list[tuple[str, int, int]]:
    points: list[tuple[str, int, int]] = []
    for obj in scene.objects:
        if obj.kind != 2:
            continue
        name = presets.get((act, obj.object_id), "")
        if not any(word in name for word in classes):
            continue
        world_x = column + obj.x / 5.0
        world_y = row + obj.y / 5.0
        pixel_x = round(cell_origin["x"] + (world_x - world_y) * TILE_WIDTH / 2)
        pixel_y = round(cell_origin["y"] + (world_x + world_y) * TILE_HEIGHT / 2)
        points.append((name, pixel_x, pixel_y))
    return points


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=None, help="the D2R extract's data folder")
    args = parser.parse_args()
    source = args.source or find_source()
    presets, _tokens = tristram.load_object_mappings(source)
    worlds = load_worlds()
    scenes: dict[str, object] = {}
    entries: list[tuple[str, str, list[tuple[int, int]]]] = []

    for act, plan_path in SEED_PLANS.items():
        if not plan_path.is_file():
            continue
        plan = json.loads(plan_path.read_text(encoding="utf-8"))
        for area in plan["areas"]:
            name = area["name"]
            slug = worlds.get(name)
            if not slug or name in SKIP_AREAS:
                continue
            layout_path = WORLD_ROOT / f"{slug}-walls.json"
            if not layout_path.is_file():
                continue
            layout = json.loads(layout_path.read_text(encoding="utf-8"))
            cell_origin = layout.get("cellOrigin")
            if not isinstance(cell_origin, dict):
                continue
            boxes = room_boxes(area["rooms"], {
                room["path"]: scenes.setdefault(room["path"], tristram.read_scene(source / room["path"]))
                for room in area["rooms"]
            })
            width = int(layout.get("imageWidth", 0))
            height = int(layout.get("imageHeight", 0))
            in_bounds = lambda px, py: 0 <= px < width and 0 <= py < height
            primary: list[tuple[int, int]] = []
            fallback: list[tuple[int, int]] = []
            for relative, column, row, _, _ in boxes:
                scene = scenes[relative]
                for _kind, px, py in marker_points(
                    scene, column, row, presets, act, cell_origin, PRIMARY_CLASS_WORDS,
                ):
                    if in_bounds(px, py) and (px, py) not in primary:
                        primary.append((px, py))
                if name in FALLBACK_LIMITS:
                    for _kind, px, py in marker_points(
                        scene, column, row, presets, act, cell_origin, FALLBACK_CLASS_WORDS,
                    ):
                        if in_bounds(px, py) and (px, py) not in fallback:
                            fallback.append((px, py))
            points = primary if primary else fallback[:FALLBACK_LIMITS.get(name, 0)]
            if points:
                entries.append((name, slug, points))
                print(f"{name} ({slug}): {len(points)} fixed super chest point(s)")

    entries.sort(key=lambda entry: entry[0])
    lines = [
        "// Generated by tools/import_d2_super_chests.py. Do not edit by hand.",
        "// Fixed super-chest points in each map's own pixel space, read from the",
        "// preset room objects (PlaceUniqueChest / SpecialChest100 / horadriccubechest markers).",
        "",
        "export interface D2WorldSuperChest {",
        "  readonly x: number;",
        "  readonly y: number;",
        "}",
        "",
        "export const D2_WORLD_SUPER_CHESTS: Readonly<Record<string, readonly D2WorldSuperChest[]>> = {",
    ]
    for _name, slug, points in entries:
        lines.append(f'  "{slug}": [')
        for x, y in points:
            lines.append(f"    {{ x: {x}, y: {y} }},")
        lines.append("  ],")
    lines.extend(["};", ""])
    GENERATED_TS.write_text("\r\n".join(lines), encoding="utf-8", newline="")
    print(f"table {GENERATED_TS} ({len(entries)} areas, "
          f"{sum(len(points) for _, _, points in entries)} points)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
