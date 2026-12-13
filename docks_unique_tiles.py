import json
from collections import Counter
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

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
        if not tile or not tile.blocks:
            continue
        placements.append(key)
counts = Counter(placements)
keys = sorted(counts)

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
    draw.text(((slot % cols) * cell_w + 6, (slot // cols) * cell_h + 5),
              f"{key[0]}:{key[1]}:{key[2]} x{counts[key]}", fill=(255, 220, 120, 255), font=font)
sheet.convert("RGB").save("docks-unique-tiles.jpg", quality=82)
print("unique", len(keys), sheet.size)
