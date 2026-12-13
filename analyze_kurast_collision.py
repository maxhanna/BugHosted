from pathlib import Path
import json

root = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
layout = json.loads((root / "a3-kurast-docks-walls.json").read_text(encoding="utf-8"))
x0, y0, x1, y1 = 5260, 1960, 5500, 2140
for i, inst in enumerate(layout.get("instances", [])):
    ix, iy, w, h = inst["x"], inst["y"], inst["w"], inst["h"]
    if ix > x1 or iy > y1 or ix + w < x0 or iy + h < y0:
        continue
    print(i, "rect", (ix, iy, w, h), "sprite", (inst["sx"], inst["sy"]),
          "depth", inst.get("depth"), "roof", inst.get("roof"))
