import json
from collections import Counter
from pathlib import Path

from PIL import Image, ImageDraw

import render_d2r_tristram as tristram

ROOT = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
SLUG = "a3-kurast-docks"
source = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
scene = tristram.read_scene(source / "global/tiles/act3/docktown/docktown3.ds1")
catalogue = tristram.build_catalogue(scene, source)
palette = tristram.load_palette(source / "global" / "palette" / "act3" / "pal.dat")
layout = json.loads((ROOT / f"{SLUG}-walls.json").read_text())
walls = Image.open(ROOT / f"{SLUG}-walls.png").convert("RGBA")
ground = Image.open(ROOT / f"{SLUG}-ground.png").convert("RGBA")


def thatch_score(key):
    sprite, _ = tristram.render_wall_sprite(catalogue[key], palette)
    pixels = [p for p in sprite.getdata() if p[3] > 80]
    if not pixels:
        return 0
    thatch = sum(1 for r, g, b, a in pixels
                 if 70 <= r <= 230 and 50 <= g <= 190 and 15 <= b <= 140
                 and r > g + 4 and g > b + 8 and r - b > 25)
    return thatch / len(pixels)


NON_ROOF = {(2, 13, 32), (2, 13, 33), (2, 13, 34), (2, 13, 38), (2, 13, 39),
            (2, 13, 29), (12, 3, 3), (5, 10, 0)}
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
        if not tile or not tile.blocks:
            continue
        column, row = index % scene.width, index // scene.width
        placements.append((float(row + column), float(column), key, column, row))
placements.sort(key=lambda entry: entry[:2])
scores = {key: thatch_score(key) for key in {entry[2] for entry in placements}}
roof_keys = {key for key, score in scores.items() if score >= 0.18 and key not in NON_ROOF and key[0] != 14}
print("roof keys", len(roof_keys))
for key in sorted(roof_keys):
    print(key, f"{scores[key]:.2f}", Counter(entry[2] for entry in placements)[key])

roof_cells = {(entry[3], entry[4]) for entry in placements if entry[2] in roof_keys}
hut_of = {}
hut_cells = {}
for cell in sorted(roof_cells):
    if cell in hut_of:
        continue
    hut = len(hut_cells)
    hut_cells[hut] = []
    stack = [cell]
    hut_of[cell] = hut
    while stack:
        column, row = stack.pop()
        hut_cells[hut].append((column, row))
        for neighbour in ((column - 1, row), (column + 1, row), (column, row - 1), (column, row + 1)):
            if neighbour in roof_cells and neighbour not in hut_of:
                hut_of[neighbour] = hut
                stack.append(neighbour)
print("clusters", len(hut_cells))
for hut, cells in hut_cells.items():
    columns = [c[0] for c in cells]
    rows = [c[1] for c in cells]
    print("hut", hut, "cells", len(cells), "box", min(columns), min(rows), max(columns), max(rows),
          "keys", Counter(entry[2] for entry in placements if (entry[3], entry[4]) in set(cells) and entry[2] in roof_keys).most_common(6))

# Preview the map with candidate roofs hidden.
SCALE = 0.25
canvas = Image.new("RGBA", (int(layout["backdropWidth"] * SCALE), int(layout["backdropHeight"] * SCALE)), (20, 24, 24, 255))
canvas.alpha_composite(ground.resize(canvas.size, Image.Resampling.LANCZOS))
for index, instance in enumerate(layout["instances"][:len(placements)]):
    key = placements[index][2]
    if key in roof_keys:
        continue
    crop = walls.crop((instance["sx"], instance["sy"], instance["sx"] + instance["w"], instance["sy"] + instance["h"]))
    crop = crop.resize((max(1, int(instance["w"] * SCALE)), max(1, int(instance["h"] * SCALE))), Image.Resampling.LANCZOS)
    canvas.alpha_composite(crop, (int(instance["x"] * SCALE), int(instance["y"] * SCALE)))
canvas.convert("RGB").resize((1600, 845), Image.Resampling.LANCZOS).save("docks-roof-test.jpg", quality=80)
print("preview", canvas.size)
