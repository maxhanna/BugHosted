import json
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

NON_ROOF = {(2, 13, 32), (2, 13, 33), (2, 13, 34), (2, 13, 38), (2, 13, 39),
            (2, 13, 29), (12, 3, 3), (5, 10, 0)}
MERGE = 2


def score(key):
    sprite, _ = tristram.render_wall_sprite(catalogue[key], palette)
    pixels = [p for p in sprite.getdata() if p[3] > 80]
    if not pixels:
        return 0
    thatch = sum(1 for r, g, b, a in pixels
                 if 70 <= r <= 230 and 50 <= g <= 190 and 15 <= b <= 140
                 and r > g + 4 and g > b + 8 and r - b > 25)
    return thatch / len(pixels)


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
        placements.append((float((index // scene.width) + (index % scene.width)),
                           float(index % scene.width), key,
                           index % scene.width, index // scene.width))
placements.sort(key=lambda entry: entry[:2])
scores = {key: score(key) for key in {entry[2] for entry in placements}}
roof_keys = {key for key, value in scores.items() if value >= 0.24 and key not in NON_ROOF and key[0] != 14}
roof_cells = {(entry[3], entry[4]) for entry in placements if entry[2] in roof_keys}
cell_to_group = {}
groups = {}
for cell in sorted(roof_cells):
    if cell in cell_to_group:
        continue
    group = len(groups)
    groups[group] = []
    stack = [cell]
    cell_to_group[cell] = group
    while stack:
        column, row = stack.pop()
        groups[group].append((column, row))
        for dc in range(-MERGE, MERGE + 1):
            for dr in range(-MERGE, MERGE + 1):
                neighbour = (column + dc, row + dr)
                if neighbour in roof_cells and neighbour not in cell_to_group:
                    cell_to_group[neighbour] = group
                    stack.append(neighbour)
print("groups", len(groups))
for group, cells in groups.items():
    columns = [c[0] for c in cells]
    rows = [c[1] for c in cells]
    print(group, len(cells), (min(columns), min(rows), max(columns), max(rows)))

left, top, _, _ = __import__("build_d2_worlds").crop_origin(scene)
origin_x, origin_y = scene.height * tristram.TILE_WIDTH // 2, 512


def point(column, row):
    return (origin_x + (column - row) * tristram.TILE_WIDTH // 2 - left,
            origin_y + (column + row) * tristram.TILE_HEIGHT // 2 - top)


def render(crop_box, hide_group=None):
    x0, y0, x1, y1 = crop_box
    base = Image.new("RGBA", (x1 - x0, y1 - y0), (20, 24, 24, 255))
    base.alpha_composite(ground.crop(crop_box))
    for index, instance in enumerate(layout["instances"][:len(placements)]):
        if hide_group is not None and cell_to_group.get((placements[index][3], placements[index][4])) == hide_group:
            continue
        sprite = walls.crop((instance["sx"], instance["sy"], instance["sx"] + instance["w"], instance["sy"] + instance["h"]))
        base.alpha_composite(sprite, (instance["x"] - x0, instance["y"] - y0))
    return base


for group, cells in groups.items():
    if len(cells) < 4:
        continue
    xs = [point(column, row)[0] for column, row in cells]
    ys = [point(column, row)[1] for column, row in cells]
    cx, cy = (min(xs) + max(xs)) // 2, (min(ys) + max(ys)) // 2
    x0, y0 = max(0, cx - 700), max(0, cy - 560)
    x1, y1 = min(ground.width, cx + 700), min(ground.height, cy + 560)
    if x1 <= x0 or y1 <= y0:
        continue
    box = (x0, y0, x1, y1)
    before = render(box)
    after = render(box, hide_group=group)
    both = Image.new("RGBA", (before.width * 2 + 8, before.height), (0, 0, 0, 255))
    both.alpha_composite(before, (0, 0))
    both.alpha_composite(after, (before.width + 8, 0))
    draw = ImageDraw.Draw(both)
    draw.text((8, 8), f"group {group} before", fill=(255, 255, 255, 255))
    draw.text((before.width + 16, 8), f"group {group} roof hidden", fill=(255, 255, 255, 255))
    both.convert("RGB").resize((both.width // 2, both.height // 2), Image.Resampling.LANCZOS).save(
        f"docks-group-{group}.jpg", quality=82)
