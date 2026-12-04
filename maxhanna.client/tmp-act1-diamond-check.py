import glob
import json
import os

from PIL import Image

BASE = "src/assets/d2survivors/maps/worlds"
for path in sorted(glob.glob(os.path.join(BASE, "a1-*-walls.json"))):
    data = json.load(open(path))
    walk = data["walkable"]
    spawn = data["spawn"]
    image = Image.open(path.replace("-walls.json", "-walls-collision.png")).convert("L")
    width, height = image.size
    pixels = image.load()
    min_x, min_y, max_x, max_y = width, height, -1, -1
    for y in range(0, height, 8):
        for x in range(0, width, 8):
            if pixels[x, y] <= 127:
                min_x = min(min_x, x)
                max_x = max(max_x, x)
                min_y = min(min_y, y)
                max_y = max(max_y, y)
    name = os.path.basename(path)[:24]
    print(
        f"{name:26s} img {width}x{height} walk ({walk['x']:.0f},{walk['y']:.0f}) "
        f"half ({walk['halfWidth']:.0f},{walk['halfHeight']:.0f}) dy {walk['y'] - height / 2:+.0f} "
        f"spawn ({spawn['x']:.0f},{spawn['y']:.0f}) floor x[{min_x},{max_x}] y[{min_y},{max_y}]"
    )
