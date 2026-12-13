from collections import Counter
from pathlib import Path

import render_d2r_tristram as tristram

source = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
scene = tristram.read_scene(source / "global/tiles/act3/docktown/docktown3.ds1")
catalogue = tristram.build_catalogue(scene, source)
rows = Counter()
for layer in scene.layers:
    if layer.kind != "wall":
        continue
    for cell, direction in zip(layer.cells, layer.orientations):
        if not cell or cell & 0x80000000 or cell & 0xFF == 0:
            continue
        direction &= 0xFF
        tile = catalogue.get(tristram.cell_key(cell, direction))
        if tile is None:
            rows[(direction, "missing", 0, 0)] += 1
            continue
        rows[(direction, tile.orientation, tile.roof_y, 1 if tile.blocks else 0)] += 1
for key, count in sorted(rows.items()):
    print(key, count)
