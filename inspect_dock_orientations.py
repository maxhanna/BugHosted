from collections import Counter
from pathlib import Path

import render_d2r_tristram as tristram

source = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
path = source / "global/tiles/act3/docktown/docktown3.ds1"
scene = tristram.read_scene(path)
print("size", scene.width, scene.height, "layers", len(scene.layers))
for layer_index, layer in enumerate(scene.layers):
    if layer.kind != "wall":
        print(layer_index, layer.kind, "no orientations")
        continue
    counts = Counter()
    present = 0
    for cell, orientation in zip(layer.cells, layer.orientations):
        if cell and not cell & 0x80000000 and cell & 0xFF:
            present += 1
            counts[orientation & 0xFF] += 1
    print(layer_index, "wall", "cells", present, "orientations", counts.most_common())
