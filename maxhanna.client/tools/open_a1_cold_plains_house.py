"""Open the roofed hut in Cold Plains so its doorway can be walked through.

The cold plains collision mask seals the whole hut footprint, including the
floor under the roof and the doorway its wall art paints open.  This tool
rebuilds the hut's blocked footprint from the wall sprites (clipped to their
own cells, so the roof is not collision and the doorway stays open) and writes
both the packed .bin and the inspection .png.

Usage:
    python tools/open_a1_cold_plains_house.py
"""

from __future__ import annotations

import json
import struct
import sys
import zlib
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops

sys.path.insert(0, str(Path(__file__).resolve().parent))
import patch_d2_world_wall_collision as wall_tool

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
SLUG = "a1-cold-plains"
TILE_WIDTH = 160
TILE_HEIGHT = 80
# The doorway's centre in Cold Plains image pixels (world X -4045, Y 2008).
DOORWAY = (7173, 4854)
DOORWAY_RADIUS = 14


def open_house() -> None:
    layout = json.loads(
        (WORLDS / f"{SLUG}-walls.json").read_text(encoding="utf-8")
    )
    atlas = Image.open(WORLDS / f"{SLUG}-walls.png").convert("RGBA")
    packed_path = WORLDS / f"{SLUG}-walls-collision.bin"
    png_path = WORLDS / f"{SLUG}-walls-collision.png"

    blob = packed_path.read_bytes()
    width, height = struct.unpack_from("<II", blob, 0)
    bits = np.unpackbits(
        np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8), bitorder="little"
    )[: width * height]
    current = (bits.reshape(height, width) != 0)

    # The hut's collision is the blocked blob under its roof; find it from the
    # middle of the hut's own cell plot.
    hut = next(
        (h for h in layout.get("huts", []) if h.get("hut") == 0), None
    )
    if hut is None:
        raise SystemExit(f"{SLUG}: no hut plot to open")
    middle_column = (hut["column0"] + hut["column1"]) / 2
    middle_row = (hut["row0"] + hut["row1"]) / 2
    origin = layout["cellOrigin"]
    seed_x = round(origin["x"] + (middle_column - middle_row) * (TILE_WIDTH // 2))
    seed_y = round(origin["y"] + (middle_column + middle_row) * (TILE_HEIGHT // 2))
    opened = current.copy()
    if current[seed_y, seed_x]:
        # First run: lift the blocked hut blob so only its wall art remains.
        component = {(seed_x, seed_y)}
        queue = deque([(seed_x, seed_y)])
        while queue:
            x, y = queue.popleft()
            for next_x, next_y in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if not (0 <= next_x < width and 0 <= next_y < height):
                    continue
                if not current[next_y, next_x] or (next_x, next_y) in component:
                    continue
                component.add((next_x, next_y))
                queue.append((next_x, next_y))
        for x, y in component:
            opened[y, x] = False
        xs = [point[0] for point in component]
        ys = [point[1] for point in component]
    else:
        xs = [seed_x]
        ys = [seed_y]
    left, right = min(xs) - 200, max(xs) + 200
    top, bottom = min(ys) - 200, max(ys) + 200

    # Stamp the hut's non-roof wall sprites, clipped to their own cells, just
    # as patch_d2_world_wall_collision does for other worlds.  The transparent
    # gap the doorway's art leaves stays open for the hero's body probes.
    offsets = wall_tool.sprite_offsets(layout)
    diamond = wall_tool.cell_diamond()
    walls = np.zeros_like(opened)
    for instance in layout["instances"]:
        if instance.get("roof"):
            continue
        if (instance["x"] + instance["w"] < left or instance["x"] > right
                or instance["y"] + instance["h"] < top or instance["y"] > bottom):
            continue
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        sprite = atlas.crop(
            (instance["sx"], instance["sy"],
             instance["sx"] + instance["w"], instance["sy"] + instance["h"])
        )
        alpha = sprite.getchannel("A").point(lambda value: 255 if value > 0 else 0)
        if alpha.getbbox() is None:
            continue
        cell_left = instance["x"] - offsets[key]
        cell_top = int(round(float(instance["depth"]))) - TILE_HEIGHT
        in_cell = Image.new("L", (TILE_WIDTH, TILE_HEIGHT), 0)
        in_cell.paste(alpha, (instance["x"] - cell_left, instance["y"] - cell_top), alpha)
        clipped = ImageChops.multiply(in_cell, diamond)
        if clipped.getbbox() is None:
            continue
        stamp = Image.new("L", (width, height), 0)
        stamp.paste(255, (cell_left, cell_top), clipped)
        walls |= (np.asarray(stamp) > 127)

    opened |= walls
    # Clear the body's footprint in the doorway the wall art paints open, so
    # the hero can stand on the marked door point and step through it.
    yy, xx = np.ogrid[:height, :width]
    doorway = (xx - DOORWAY[0]) ** 2 + (yy - DOORWAY[1]) ** 2 <= DOORWAY_RADIUS ** 2
    opened &= ~doorway
    mask = Image.fromarray((opened.astype(np.uint8) * 255), "L")
    mask.save(png_path, "PNG", optimize=True)
    bits = np.packbits(opened.reshape(-1), bitorder="little").tobytes()
    packed_path.write_bytes(
        struct.pack("<II", width, height) + zlib.compress(bits, level=9)
    )
    print(
        f"{SLUG}: house collision rebuilt from wall art"
        f" ({int(current.sum())} -> {int(opened.sum())} blocked pixels)"
    )


if __name__ == "__main__":
    open_house()
