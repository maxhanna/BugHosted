from pathlib import Path
import json
import struct
import zlib

import numpy as np
from PIL import Image

root = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
layout = json.loads((root / "a3-kurast-docks-walls.json").read_text(encoding="utf-8"))
width = int(layout["backdropWidth"])
height = int(layout["backdropHeight"])
ground = Image.open(root / "a3-kurast-docks-ground.png").convert("RGBA").resize((width, height), Image.Resampling.LANCZOS)
atlas = Image.open(root / "a3-kurast-docks-walls.png").convert("RGBA")
scene = ground
for inst in layout.get("instances", []):
    sprite = atlas.crop((inst["sx"], inst["sy"], inst["sx"] + inst["w"], inst["sy"] + inst["h"]))
    scene.alpha_composite(sprite, (inst["x"], inst["y"]))

blob = (root / "a3-kurast-docks-walls-collision.bin").read_bytes()
mask_w, mask_h = struct.unpack_from("<II", blob, 0)
bits = np.unpackbits(np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8), bitorder="little")[: mask_w * mask_h]
blocked = bits.reshape(mask_h, mask_w).astype(bool)
print("mask", mask_w, mask_h, "blocked", int(blocked.sum()))

ix, iy = 5338, 1985
box = (ix - 300, iy - 300, ix + 300, iy + 300)
crop = scene.crop(box).convert("RGBA")
mask = Image.fromarray((blocked[box[1]:box[3], box[0]:box[2]] * 255).astype(np.uint8), "L")
red = Image.new("RGBA", crop.size, (255, 0, 0, 0))
red.putalpha(mask.point(lambda value: 120 if value else 0))
crop.alpha_composite(red)
crop.convert("RGB").save("kurast-collision-overlay.png")
print("saved overlay")
