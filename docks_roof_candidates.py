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
        if tile and tile.blocks:
            placements.append(key)
counts = Counter(placements)


def thatch_score(key):
    sprite, _ = tristram.render_wall_sprite(catalogue[key], palette)
    pixels = [p for p in sprite.getdata() if p[3] > 80]
    if not pixels:
        return 0
    thatch = sum(1 for r, g, b, a in pixels
                 if 70 <= r <= 230 and 50 <= g <= 190 and 15 <= b <= 140
                 and r > g + 4 and g > b + 8 and r - b > 25)
    return thatch / len(pixels)


rows = []
for key, count in counts.items():
    score = thatch_score(key)
    if score >= 0.20 and key[0] != 14:
        rows.append((score, key, count))
rows.sort(reverse=True)
print(len(rows))
cell_w, cell_h = 200, 270
cols = 8
sheet = Image.new("RGBA", (cols * cell_w, ((len(rows) + cols - 1) // cols) * cell_h), (35, 35, 35, 255))
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default()
for slot, (score, key, count) in enumerate(rows):
    sprite, _ = tristram.render_wall_sprite(catalogue[key], palette)
    fit = min((cell_w - 12) / sprite.width, (cell_h - 36) / sprite.height, 1)
    sprite = sprite.resize((max(1, int(sprite.width * fit)), max(1, int(sprite.height * fit))), Image.Resampling.LANCZOS)
    left = (slot % cols) * cell_w + (cell_w - sprite.width) // 2
    top = (slot // cols) * cell_h + 30
    sheet.alpha_composite(sprite, (left, top))
    draw.text(((slot % cols) * cell_w + 5, (slot // cols) * cell_h + 3),
              f"{score:.2f} {key[0]}:{key[1]}:{key[2]} x{count}", fill=(255, 220, 120, 255), font=font)
sheet.convert("RGB").save("docks-roof-candidates.jpg", quality=82)
print("sheet", sheet.size)
