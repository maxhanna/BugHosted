from pathlib import Path
import struct
import zlib

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
slug = "a3-kurast-docks"
blob = (ROOT / f"{slug}-walls-collision.bin").read_bytes()
width, height = struct.unpack_from("<II", blob, 0)
bits = np.unpackbits(np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8), bitorder="little")[: width * height]
mask = Image.fromarray((bits.reshape(height, width) * 255).astype(np.uint8), "L")

RADIUS = 28
# White is blocked. Invert, dilate the open (white) ground, invert back.
widened = ImageOps.invert(
    ImageOps.invert(mask).filter(ImageFilter.MaxFilter(RADIUS * 2 + 1))
)
widened.save("docks-widened-mask.png")
widened.resize((1100, 581), Image.Resampling.NEAREST).save("docks-widened-mask-small.png")

# The exact crop from the reported world point.
image_to_world = 60 / 160
world_x, world_y = 116, 481
off_x = world_x - 12 * 60 / 2
off_y = world_y - 8 * 60 / 2
ix = width / 2 + (off_x - off_y) / (2 * image_to_world)
iy = height / 2 + (off_x + off_y) / (4 * image_to_world)
box = (int(ix) - 800, int(iy) - 600, int(ix) + 800, int(iy) + 600)
box = (max(0, box[0]), max(0, box[1]), min(width, box[2]), min(height, box[3]))
g = Image.open(ROOT / f"{slug}-ground.png").convert("RGBA").crop(box)
checker = Image.new("RGBA", g.size, (60, 70, 70, 255))
draw = ImageDraw.Draw(checker)
for y in range(0, g.height, 32):
    for x in range(0, g.width, 32):
        if (x // 32 + y // 32) % 2 == 0:
            draw.rectangle((x, y, x + 31, y + 31), fill=(85, 95, 95, 255))
base = checker.copy()
base.alpha_composite(g)
red = Image.new("RGBA", g.size, (255, 0, 0, 0))
red.putalpha(widened.crop(box))
base.alpha_composite(red)
base.save("docks-widened-preview.png")
print("radius", RADIUS, "old blocked", int((np.array(mask) > 127).sum()), "new blocked", int((np.array(widened) > 127).sum()))
