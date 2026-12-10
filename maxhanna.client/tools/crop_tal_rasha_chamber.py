"""Cut Tal Rasha's Chamber out of the true tomb's own map.

Duriel's chamber is a single room of the 3 by 3 tomb, not the whole tomb: the
room around the north dais already carries its walls, floor and doorway in the
tomb's exported ground, wall instances and collision mask.  This script crops
that room into its own small world and closes the cut edges with rock, so the
chamber is one room the hero enters through its red portal.

Outputs, beside the tomb's own world files:

* assets/d2survivors/maps/worlds/a2-tal-rashas-chamber-ground.png
* assets/d2survivors/maps/worlds/a2-tal-rashas-chamber-walls.png
* assets/d2survivors/maps/worlds/a2-tal-rashas-chamber-walls.json
* assets/d2survivors/maps/worlds/a2-tal-rashas-chamber-walls-collision.png

Usage:
    python tools/crop_tal_rasha_chamber.py
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw

PROJECT_ROOT = Path(__file__).resolve().parents[1]
WORLD_DIR = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
TOMB = "a2-tal-rashas-tomb"
CHAMBER = "a2-tal-rashas-chamber"

# The room around the north dais: its floor, the walls on three sides and the
# mouth at its south end.  The cut is padded so the tall wall sprites above the
# room are kept whole.
LEFT, TOP, RIGHT, BOTTOM = 3550, 430, 4580, 1280
EDGE_ROCK = 28
TILE_WIDTH, TILE_HEIGHT = 160, 80


def nearest_floor(mask: Image.Image, x: int, y: int) -> tuple[int, int]:
    """The closest pixel the collision mask leaves open."""
    pixels = mask.load()
    for radius in range(0, 80):
        for dx in range(-radius, radius + 1):
            for dy in (-radius, radius):
                nx, ny = x + dx, y + dy
                if 0 <= nx < mask.width and 0 <= ny < mask.height and pixels[nx, ny] < 128:
                    return nx, ny
        for dy in range(-radius, radius + 1):
            for dx in (-radius, radius):
                nx, ny = x + dx, y + dy
                if 0 <= nx < mask.width and 0 <= ny < mask.height and pixels[nx, ny] < 128:
                    return nx, ny
    return x, y


def main() -> int:
    ground = Image.open(WORLD_DIR / f"{TOMB}-ground.png").convert("RGBA")
    walls_atlas = Image.open(WORLD_DIR / f"{TOMB}-walls.png").convert("RGBA")
    collision = Image.open(WORLD_DIR / f"{TOMB}-walls-collision.png").convert("L")
    layout = json.loads((WORLD_DIR / f"{TOMB}-walls.json").read_text(encoding="utf-8"))

    width, height = RIGHT - LEFT, BOTTOM - TOP
    room_ground = ground.crop((LEFT, TOP, RIGHT, BOTTOM))
    room_collision = collision.crop((LEFT, TOP, RIGHT, BOTTOM))

    # Close the cut edges with rock.  The room's own south mouth is inside the
    # crop, so the chamber keeps the doorway it was built with.
    draw = ImageDraw.Draw(room_collision)
    draw.rectangle((0, 0, width - 1, EDGE_ROCK - 1), fill=255)
    draw.rectangle((0, height - EDGE_ROCK, width - 1, height - 1), fill=255)
    draw.rectangle((0, 0, EDGE_ROCK - 1, height - 1), fill=255)
    draw.rectangle((width - EDGE_ROCK, 0, width - 1, height - 1), fill=255)

    instances = []
    for instance in layout["instances"]:
        if instance["x"] + instance["w"] <= LEFT or instance["x"] >= RIGHT:
            continue
        if instance["y"] + instance["h"] <= TOP or instance["y"] >= BOTTOM:
            continue
        moved = dict(instance)
        moved["x"] = instance["x"] - LEFT
        moved["y"] = instance["y"] - TOP
        # Depth is the instance's ground line in the old backdrop's pixels: it
        # moves with the crop, or the chamber's walls sort against a room that
        # is no longer there.
        if "depth" in moved:
            moved["depth"] = instance["depth"] - TOP
        instances.append(moved)
    instances.sort(key=lambda item: item["order"])

    spawn_x, spawn_y = width // 2, height - EDGE_ROCK - 96
    spawn_x, spawn_y = nearest_floor(room_collision, spawn_x, spawn_y)

    room_layout = {
        "atlasWidth": layout["atlasWidth"],
        "atlasHeight": layout["atlasHeight"],
        "backdropWidth": width,
        "backdropHeight": height,
        "imageWidth": width,
        "imageHeight": height,
        "tileWidth": TILE_WIDTH,
        "tileHeight": TILE_HEIGHT,
        "walkable": {"x": width / 2, "y": height / 2, "halfWidth": width / 2, "halfHeight": height / 2},
        "spawn": {"x": spawn_x, "y": spawn_y},
        "instances": instances,
    }

    room_ground.save(WORLD_DIR / f"{CHAMBER}-ground.png", optimize=True)
    walls_atlas.save(WORLD_DIR / f"{CHAMBER}-walls.png", optimize=True)
    room_collision.save(WORLD_DIR / f"{CHAMBER}-walls-collision.png", optimize=True)
    (WORLD_DIR / f"{CHAMBER}-walls.json").write_text(
        json.dumps(room_layout, separators=(",", ":")), encoding="utf-8"
    )
    print(f"{CHAMBER}: {width}x{height}, {len(instances)} wall strips, spawn {spawn_x},{spawn_y}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
