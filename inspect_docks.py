from pathlib import Path
import struct
import zlib

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
slug = "a3-kurast-docks"
blob = (ROOT / f"{slug}-walls-collision.bin").read_bytes()
width, height = struct.unpack_from("<II", blob, 0)
bits = np.unpackbits(np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8), bitorder="little")[: width * height]
mask = Image.fromarray((bits.reshape(height, width) * 255).astype(np.uint8), "L")
ground = Image.open(ROOT / f"{slug}-ground.png").convert("RGBA")
walls = Image.open(ROOT / f"{slug}-walls.png").convert("RGBA")

image_to_world = 60 / 160
chunk_w, chunk_h = 12 * 60, 8 * 60


def image_point(world_x, world_y):
    off_x = world_x - chunk_w / 2
    off_y = world_y - chunk_h / 2
    return (
        width / 2 + (off_x - off_y) / (2 * image_to_world),
        height / 2 + (off_x + off_y) / (4 * image_to_world),
    )


def crop_named(name, ix, iy):
    box = (int(ix) - 800, int(iy) - 600, int(ix) + 800, int(iy) + 600)
    box = (max(0, box[0]), max(0, box[1]), min(width, box[2]), min(height, box[3]))
    g = ground.crop(box)
    m = mask.crop(box)
    checker = Image.new("RGBA", g.size, (60, 70, 70, 255))
    draw = ImageDraw.Draw(checker)
    for y in range(0, g.height, 32):
        for x in range(0, g.width, 32):
            if (x // 32 + y // 32) % 2 == 0:
                draw.rectangle((x, y, x + 31, y + 31), fill=(85, 95, 95, 255))
    base = checker.copy()
    base.alpha_composite(g)
    base.save(f"docks-ground-{name}.png")
    overlay = base.copy()
    red = Image.new("RGBA", g.size, (255, 0, 0, 0))
    red.putalpha(m)
    overlay.alpha_composite(red)
    draw = ImageDraw.Draw(overlay)
    draw.line((g.width / 2 - 20, g.height / 2, g.width / 2 + 20, g.height / 2), fill=(0, 255, 0, 255), width=3)
    draw.line((g.width / 2, g.height / 2 - 20, g.width / 2, g.height / 2 + 20), fill=(0, 255, 0, 255), width=3)
    overlay.save(f"docks-collision-{name}.png")
    print(name, box)


crop_named("world", *image_point(116, 481))
crop_named("local", *image_point(116, 481 + 480))
