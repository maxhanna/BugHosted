import json
from collections import Counter
from pathlib import Path

from PIL import Image

import render_d2r_tristram as tristram

ROOT = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
source = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
scene = tristram.read_scene(source / "global/tiles/act3/docktown/docktown3.ds1")
catalogue = tristram.build_catalogue(scene, source)
palette = tristram.load_palette(source / "global" / "palette" / "act3" / "pal.dat")
placements = []
for layer in scene.layers:
    if layer.kind != "wall" or not layer.orientations:
        continue
    for index, cell in enumerate(layer.cells):
        if cell & 0x80000000 or cell & 0xFF == 0:
            continue
        orientation = layer.orientations[index] & 0xFF
        if orientation >= 16:
            continue
        key = tristram.cell_key(cell, orientation)
        tile = catalogue.get(key)
        if tile and tile.blocks:
            placements.append(key)
counts = Counter(placements)


def scores(key):
    sprite, _ = tristram.render_wall_sprite(catalogue[key], palette)
    pixels = [p for p in sprite.getdata() if p[3] > 80]
    if not pixels:
        return 0, 0, 0
    thatch = sum(1 for r, g, b, a in pixels
                 if 70 <= r <= 230 and 50 <= g <= 190 and 15 <= b <= 140
                 and r > g + 4 and g > b + 8 and r - b > 25)
    bright = sum(1 for r, g, b, a in pixels if r + g + b > 210)
    return thatch / len(pixels), len(pixels), bright / len(pixels)


rows = []
for key, count in counts.items():
    thatch, opaque, bright = scores(key)
    rows.append((thatch, key, count, opaque, bright, catalogue[key].width, -catalogue[key].height))
for thatch, key, count, opaque, bright, width, height in sorted(rows, reverse=True):
    print(f"{thatch:5.2f} {key[0]:2d}:{key[1]:2d}:{key[2]:2d} x{count:3d} opaque={opaque:6d} bright={bright:4.2f} size={width}x{height}")
