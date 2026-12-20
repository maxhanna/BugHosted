"""Repair the roofed house in Black Marsh and make it walkable.

The Black Marsh export shipped only part of the hut's wall art: its left walls
and roof cells are missing and a flat teal tile takes one roof cell.  The marsh
house is the same art as the Cold Plains house, moved 32 columns and 32 rows
north-west, i.e. the same map pixels 2560 pixels higher.  This tool replaces
the marsh hut's partial sprites with the complete Cold Plains house art,
records the full five-by-four hut plot, and then rebuilds the plot's collision
from the wall art so the floor stays open while its walls stay solid.

Usage:
    python tools/patch_a1_black_marsh_house.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import open_a1_cold_plains_house as collision_tool

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"

HOUSE_Y_SHIFT = -2560
# The Cold Plains house plot is columns 57..61, rows 50..53.  The marsh house
# stands 32 columns and 32 rows back: columns 25..29, rows 18..21.
HOUSE_PLOT = {"hut": 0, "column0": 25, "column1": 29, "row0": 18, "row1": 21}
# The painted doorway is the Cold Plains door (7173, 4854), shifted with the
# house art to (7173, 2294).
DOORWAY = ((0, 7173, 2294, 14),)


def repair_art() -> None:
    marsh_layout_path = WORLDS / "a1-black-marsh-walls.json"
    marsh_atlas_path = WORLDS / "a1-black-marsh-walls.png"
    plains_layout_path = WORLDS / "a1-cold-plains-walls.json"
    plains_atlas_path = WORLDS / "a1-cold-plains-walls.png"

    layout = json.loads(marsh_layout_path.read_text(encoding="utf-8"))
    plains = json.loads(plains_layout_path.read_text(encoding="utf-8"))
    atlas = Image.open(marsh_atlas_path).convert("RGBA")
    plains_atlas = Image.open(plains_atlas_path).convert("RGBA")

    house = [
        instance
        for instance in plains["instances"]
        if (instance.get("roof") and instance.get("hut") == 0)
        or (6600 < instance["x"] < 7350 and 4450 < instance["y"] < 4950
            and not instance.get("roof"))
    ]
    if len(house) != 30:
        raise SystemExit(f"expected 30 Cold Plains house sprites, found {len(house)}")

    # Remove every old marsh house piece in the house's box, including the
    # teal placeholder and the stray 1x1 speck under the roof.
    kept = [
        instance
        for instance in layout["instances"]
        if not (
            instance.get("hut") == 0
            or (6700 < instance["x"] < 7320 and 1920 < instance["y"] < 2320)
        )
    ]
    removed = len(layout["instances"]) - len(kept)

    # Append the complete Cold Plains house sprites to the marsh atlas so the
    # added walls and hatched roof keep their original pixels.
    atlas_width = max(atlas.width, max(instance["w"] for instance in house))
    new_height = atlas.height
    sprite_positions = {}
    cursor_x = 0
    cursor_y = atlas.height
    row_height = 0
    for instance in sorted(
        house,
        key=lambda item: (-item["h"], -item["w"], item["sx"], item["sy"]),
    ):
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        if key in sprite_positions:
            continue
        if cursor_x + instance["w"] > atlas_width:
            cursor_x = 0
            cursor_y += row_height
            row_height = 0
        sprite_positions[key] = (cursor_x, cursor_y)
        cursor_x += instance["w"]
        row_height = max(row_height, instance["h"])
    new_height = cursor_y + row_height
    expanded = Image.new("RGBA", (atlas_width, new_height), (0, 0, 0, 0))
    expanded.alpha_composite(atlas, (0, 0))
    for (sx, sy, width, height), (atlas_x, atlas_y) in sprite_positions.items():
        sprite = plains_atlas.crop((sx, sy, sx + width, sy + height))
        expanded.alpha_composite(sprite, (atlas_x, atlas_y))
    expanded.save(marsh_atlas_path, optimize=True)

    # Copy the complete house with the marsh shift, keeping its relative draw
    # order and interior roof-core flags.
    added = []
    for instance in house:
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        atlas_x, atlas_y = sprite_positions[key]
        copy = dict(instance)
        copy["y"] = instance["y"] + HOUSE_Y_SHIFT
        copy["depth"] = instance["depth"] + HOUSE_Y_SHIFT
        copy["sx"] = atlas_x
        copy["sy"] = atlas_y
        # Keep the Cold Plains order between the old marsh house orders 138-176.
        copy["order"] = round(138 + (instance["order"] - 973) * 0.25, 4)
        if "hy" in copy:
            copy["hy"] = copy["hy"] + HOUSE_Y_SHIFT
        added.append(copy)
    layout["instances"] = kept + added
    layout["instances"].sort(key=lambda instance: instance["order"])
    layout["atlasWidth"] = atlas_width
    layout["atlasHeight"] = new_height
    layout["huts"] = [HOUSE_PLOT]

    marsh_layout_path.write_text(
        json.dumps(layout, separators=(",", ":")), encoding="utf-8"
    )
    print(
        f"a1-black-marsh: replaced {removed} partial house sprites with "
        f"{len(added)} complete house sprites; atlas {atlas_width}x{new_height}"
    )


def main() -> int:
    repair_art()
    collision_tool.open_house("a1-black-marsh", DOORWAY)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
