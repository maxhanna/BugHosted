import json
from collections import Counter, defaultdict
from pathlib import Path

import render_d2r_tristram as tristram

ROOT = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
source = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
scene = tristram.read_scene(source / "global/tiles/act3/docktown/docktown3.ds1")
catalogue = tristram.build_catalogue(scene, source)
palette = tristram.load_palette(source / "global" / "palette" / "act3" / "pal.dat")
layout = json.loads((ROOT / "a3-kurast-docks-walls.json").read_text())

placements = []
for layer_index, layer in enumerate(scene.layers):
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
        placements.append((float(row + column), float(column), key, column, row, orientation == 15, layer_index))
placements.sort(key=lambda entry: entry[:2])
print("placements", len(placements), "layout", len(layout["instances"]))
by_orientation = defaultdict(list)
for index, (_, _, key, column, row, roof, layer_index) in enumerate(placements):
    orientation = key[0]
    tile = catalogue[key]
    by_orientation[orientation].append((index, column, row, tile.width, tile.height, layer_index))
for orientation, entries in sorted(by_orientation.items()):
    print("orientation", orientation, "count", len(entries), "size", Counter((e[3], e[4]) for e in entries).most_common(8))
    print("  indices", [e[0] for e in entries][:30])

# Contact sheet of each distinct orientation-14 source tile.
from PIL import Image, ImageDraw, ImageFont
keys = sorted({entry[2] for entry in placements if entry[2][0] == 14})
cell_w, cell_h = 200, 260
cols = 8
rows = (len(keys) + cols - 1) // cols
sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (35, 35, 35, 255))
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default()
for slot, key in enumerate(keys):
    sprite, bbox = tristram.render_wall_sprite(catalogue[key], palette)
    fit = min((cell_w - 12) / sprite.width, (cell_h - 30) / sprite.height, 1)
    sprite = sprite.resize((max(1, int(sprite.width * fit)), max(1, int(sprite.height * fit))), Image.Resampling.LANCZOS)
    left = (slot % cols) * cell_w + (cell_w - sprite.width) // 2
    top = (slot // cols) * cell_h + 24
    sheet.alpha_composite(sprite, (left, top))
    draw.text(((slot % cols) * cell_w + 6, (slot // cols) * cell_h + 5), f"{key[1]}:{key[2]}", fill=(255, 220, 120, 255), font=font)
sheet.convert("RGB").save("docks-orientation-14.jpg", quality=82)
print("orientation14 distinct", len(keys), sheet.size)
