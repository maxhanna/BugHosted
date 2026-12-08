import json
import struct
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw

WORLDS = Path("src/assets/d2survivors/maps/worlds")
SLUG = "a1-rogue-encampment"

layout = json.loads((WORLDS / f"{SLUG}-walls.json").read_text(encoding="utf-8"))
atlas = Image.open(WORLDS / f"{SLUG}-walls.png").convert("RGBA")
mask_png = Image.open(WORLDS / f"{SLUG}-walls-collision.png").convert("L")

blob = (WORLDS / f"{SLUG}-walls-collision.bin").read_bytes()
w, h = struct.unpack_from("<II", blob, 0)
bits = zlib.decompress(blob[8:])
blocked = np.unpackbits(np.frombuffer(bits, dtype=np.uint8), bitorder="little")[: w * h]
mask_bin = Image.fromarray((blocked.reshape(h, w) * 255).astype(np.uint8), "L")

print("size", w, h, "bin blocked", int((blocked > 0).sum()))
print("png blocked", int(np.array(mask_png).astype(bool).sum()))
same = np.array_equal(np.array(mask_bin) > 127, np.array(mask_png) > 127)
print("bin == png:", same)

full = Image.new("L", mask_bin.size, 0)
walls_only = Image.new("L", mask_bin.size, 0)
for inst in layout["instances"]:
    sprite = atlas.crop((inst["sx"], inst["sy"], inst["sx"] + inst["w"], inst["sy"] + inst["h"]))
    alpha = sprite.getchannel("A").point(lambda v: 255 if v > 0 else 0)
    if alpha.getbbox() is None:
        continue
    full.paste(255, (inst["x"], inst["y"]), alpha)
    if not inst.get("roof"):
        walls_only.paste(255, (inst["x"], inst["y"]), alpha)

bin_arr = np.array(mask_bin) > 127
full_arr = np.array(full) > 127
walls_arr = np.array(walls_only) > 127
print("instances", len(layout["instances"]), "roofs", sum(1 for i in layout["instances"] if i.get("roof")))
print("art pixels: all", int(full_arr.sum()), "no roofs", int(walls_arr.sum()))
print("bin pixels covered by art (all):", int((bin_arr & full_arr).sum()))
print("bin pixels outside art (rim/water/etc):", int((bin_arr & ~full_arr).sum()))
print("art pixels not blocked in bin:", int((full_arr & ~bin_arr).sum()))

# ---- cell-clip stamps -------------------------------------------------------
diamond = Image.new("L", (160, 80), 0)
ImageDraw.Draw(diamond).polygon([(80, 2), (158, 40), (80, 78), (2, 40)], fill=255)
dia = np.array(diamond) > 0

CELL_LEFT0 = 3200  # cell (0,0) box left, from cellOrigin.x - 80
keys = {}
residues = {}
for inst in layout["instances"]:
    if inst.get("roof"):
        continue
    key = (inst["sx"], inst["sy"], inst["w"], inst["h"])
    residues.setdefault(key, set()).add((inst["x"] - CELL_LEFT0) % 80)

offsets = {}
ambiguous = 0
unsolved = []
for key, res in residues.items():
    wdt = key[2]
    options = [x0 for x0 in range(0, 161) if x0 % 80 in res and 0 <= x0 <= 160 - wdt]
    if len(options) == 1:
        offsets[key] = options[0]
    elif options:
        offsets[key] = options[0]
        ambiguous += 1
    else:
        unsolved.append((key, res))
print("sprite keys", len(residues), "ambiguous", ambiguous, "unsolved", len(unsolved))
if unsolved[:5]:
    print("  e.g. unsolved", unsolved[:5])

cell = Image.new("L", mask_bin.size, 0)
for inst in layout["instances"]:
    if inst.get("roof"):
        continue
    key = (inst["sx"], inst["sy"], inst["w"], inst["h"])
    x0 = offsets.get(key)
    if x0 is None:
        continue
    sprite = atlas.crop((inst["sx"], inst["sy"], inst["sx"] + inst["w"], inst["sy"] + inst["h"]))
    alpha = sprite.getchannel("A").point(lambda v: 255 if v > 0 else 0)
    cell_left = inst["x"] - x0
    cell_top = inst["depth"] - 80
    in_cell = Image.new("L", (160, 80), 0)
    in_cell.paste(alpha, (inst["x"] - cell_left, inst["y"] - cell_top), alpha)
    clipped = ImageChops.multiply(in_cell, diamond)
    cell.paste(255, (cell_left, cell_top), clipped)

cell_arr = np.array(cell) > 127
print("cell-clipped art pixels:", int(cell_arr.sum()), "of art", int(walls_arr.sum()))

base_arr = bin_arr & ~full_arr
print("base (bin minus all art):", int(base_arr.sum()))
new_arr = base_arr | cell_arr
print("new mask blocked:", int(new_arr.sum()), "opened", int((bin_arr & ~new_arr).sum()),
      "added", int((new_arr & ~bin_arr).sum()))

Image.fromarray((new_arr * 255).astype(np.uint8), "L").save(".tmp-camp-new.png")
Image.fromarray((bin_arr * 255).astype(np.uint8), "L").save(".tmp-camp-old.png")
