"""Open the roofed huts in Cold Plains, Stony Field and Dark Wood.

Each field's collision mask seals the whole hut footprint, including the floor
under the roof and the doorway its wall art paints open.  This tool rebuilds the
hut's blocked footprint from the wall sprites (clipped to their own cells, so
the roof is not collision and the doorway stays open) and writes both the packed
.bin and the inspection .png.

Usage:
    python tools/open_a1_cold_plains_house.py [slug ...]

With no slug, every roofed field house is opened.
"""

from __future__ import annotations

import json
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
import patch_d2_world_wall_collision as wall_tool

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
TILE_WIDTH = 160
TILE_HEIGHT = 80
# Doorway centre in each map's image pixels.  All three field huts use the same
# house art, shifted by whole cells: Cold Plains (7173, 4854); Stony Field is
# 16 columns/rows west and north (-1280 y); Dark Wood is 8 columns east and 16
# rows south of Cold Plains (+1920 x, -1600 y).
HOUSES: dict[str, tuple[tuple[int, int, int, int], ...]] = {
    "a1-cold-plains": ((0, 7173, 4854, 14),),
    "a1-stony-field": ((0, 7173, 3574, 14),),
    "a1-dark-wood": ((0, 9093, 3254, 14),),
    "a1-black-marsh": ((0, 7173, 2294, 14),),
}


def draw_diamond(draw: ImageDraw.ImageDraw, tile_x: int, tile_y: int) -> None:
    """Fill one isometric cell footprint in a mask's pixel space."""
    draw.polygon([
        (tile_x + TILE_WIDTH // 2, tile_y),
        (tile_x + TILE_WIDTH, tile_y + TILE_HEIGHT // 2),
        (tile_x + TILE_WIDTH // 2, tile_y + TILE_HEIGHT),
        (tile_x, tile_y + TILE_HEIGHT // 2),
    ], fill=255)


def open_house(slug: str, huts: tuple[tuple[int, int, int, int], ...]) -> None:
    layout = json.loads(
        (WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8")
    )
    atlas = Image.open(WORLDS / f"{slug}-walls.png").convert("RGBA")
    packed_path = WORLDS / f"{slug}-walls-collision.bin"
    png_path = WORLDS / f"{slug}-walls-collision.png"

    blob = packed_path.read_bytes()
    width, height = struct.unpack_from("<II", blob, 0)
    bits = np.unpackbits(
        np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8), bitorder="little"
    )[: width * height]
    current = (bits.reshape(height, width) != 0)
    opened = current.copy()

    origin = layout["cellOrigin"]
    plots = {plot["hut"]: plot for plot in layout.get("huts", ())}
    # Clear the plot cells plus a one-cell rim, so the old sealed footprint and
    # roof overhang disappear from the mask.
    region_image = Image.new("L", (width, height), 0)
    region_draw = ImageDraw.Draw(region_image)
    for hut, _, _, _ in huts:
        plot = plots.get(hut)
        if plot is None:
            raise SystemExit(f"{slug}: no hut plot {hut} to open")
        for column in range(plot["column0"] - 1, plot["column1"] + 2):
            for row in range(plot["row0"] - 1, plot["row1"] + 2):
                centre_x = origin["x"] + (column - row) * TILE_WIDTH // 2
                centre_y = origin["y"] + (column + row) * TILE_HEIGHT // 2
                draw_diamond(region_draw, centre_x - TILE_WIDTH // 2,
                             centre_y - TILE_HEIGHT // 2)
    region = np.asarray(region_image) > 127
    opened &= ~region

    # Stamp the hut's non-roof wall sprites, clipped to their own cells, just
    # as patch_d2_world_wall_collision does for other worlds.  The transparent
    # gap the doorway's art leaves stays open for the hero's body probes.
    offsets = wall_tool.sprite_offsets(layout)
    diamond = wall_tool.cell_diamond()
    ys, xs = np.where(region)
    left, right = int(xs.min()), int(xs.max())
    top, bottom = int(ys.min()), int(ys.max())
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

    opened |= walls & region
    # Clear the body's footprint in the doorway the wall art paints open, so
    # the hero can stand on the marked door point and step through it.
    yy, xx = np.ogrid[:height, :width]
    for _, door_x, door_y, door_radius in huts:
        doorway = ((xx - door_x) ** 2 + (yy - door_y) ** 2
                   <= door_radius ** 2)
        opened &= ~doorway
    mask = Image.fromarray((opened.astype(np.uint8) * 255), "L")
    mask.save(png_path, "PNG", optimize=True)
    bits = np.packbits(opened.reshape(-1), bitorder="little").tobytes()
    packed_path.write_bytes(
        struct.pack("<II", width, height) + zlib.compress(bits, level=9)
    )
    print(
        f"{slug}: house collision rebuilt from wall art"
        f" ({int(current.sum())} -> {int(opened.sum())} blocked pixels)"
    )


def main() -> int:
    slugs = sys.argv[1:] or list(HOUSES)
    for slug in slugs:
        if slug not in HOUSES:
            raise SystemExit(f"unknown roofed house world: {slug}")
        open_house(slug, HOUSES[slug])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
