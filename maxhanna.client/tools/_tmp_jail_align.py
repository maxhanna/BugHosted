import json, struct, zlib, base64
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
dump = json.loads((ROOT / "tools/d2-levels/seed1337-act1-normal.json").read_text(encoding="latin-1"), strict=False)
plans = json.loads((ROOT / "tools/d2-levels/act1-seed1337-rooms.json").read_text(encoding="utf-8"))

for lvno, name in ((29, "Jail Level 1"), (30, "Jail Level 2"), (31, "Jail Level 3")):
    slug = f"a1-jail-level-{name.split()[-1]}"
    n = int(name.split()[-1])
    slug = f"a1-jail-level-{n}"
    lv = [x for x in dump["levels"] if x.get("levelNo") == lvno][0]
    raw = zlib.decompress(base64.b64decode(lv["collisionDeflateB64"]))
    u = np.frombuffer(raw, dtype="<u2").reshape(lv["collisionHeight"], lv["collisionWidth"])
    a = [x for x in plans["areas"] if x["name"] == name][0]
    cols, rows = a["size"]
    blocked_units = np.ones((rows * 5, cols * 5), dtype=bool)
    blocked_units[: (rows * 5), : (cols * 5)] = (u[: rows * 5, : cols * 5] & 1) != 0
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    w, h = layout["imageWidth"], layout["imageHeight"]
    atlas = Image.open(WORLDS / f"{slug}-walls.png").convert("RGBA")
    aalpha = np.array(atlas.getchannel("A")) > 20
    wall = np.zeros((h, w), dtype=bool)
    for inst in layout["instances"]:
        sx, sy, iw, ih = inst["sx"], inst["sy"], inst["w"], inst["h"]
        x, y = inst["x"], inst["y"]
        x0, y0 = max(0, x), max(0, y)
        x1, y1 = min(w, x + iw), min(h, y + ih)
        if x1 <= x0 or y1 <= y0:
            continue
        wall[y0:y1, x0:x1] |= aalpha[sy + (y0 - y): sy + (y1 - y), sx + (x0 - x): sx + (x1 - x)]
    ground = Image.open(WORLDS / f"{slug}-ground.png").convert("RGBA")
    galpha = np.array(ground.getchannel("A").resize((w, h), Image.Resampling.BILINEAR)) > 200
    # cell centers: origin cell (0,0) diamond top-left? compute cell centers from crop_origin formula
    # width = (cols+rows)*80, height=(cols+rows)*40+416? TOP_MARGIN unknown; derive from layout cellOrigin? layout has cellOrigin
    origin = layout.get("cellOrigin")
    # map unit grid to pixel space by sampling each cell center through expected pixel mapping from raw_grid_mask:
    # cell_x/unit: origin_x = scene.height*80? Actually use layout cellOrigin: origin pixel of cell (0,0) center approx?
    # easier: cell centers from polygon: first tile origin_x - left = ? use origin
    # We can get cell pixel centers by using layout cellOrigin: x = cellOrigin.x + (col-row)*80? derive:
    # From raw_grid_mask: pixel = cell origin; let's find with known cellOrigin in layout: probably cell (0,0) tile top-left.
    cx0, cy0 = origin["x"], origin["y"]
    # compute each cell's diamond center: raw_grid_mask maps unit center to pixel using:
    # column = floor(dx/step_x + dy/step_y + 2.5), row=floor(dy/step_y - dx/step_x+2.5)
    # where cell_x = origin_x - left + 80, cell_y = origin_y - top + 40. We can invert via cellOrigin maybe.
    # Instead sample blocked at layout image cells using formula from build: first cell pixel center is (origin_x-left+80, origin_y-top+40). Let's derive left/top from scene:
    # Use layout imageWidth=(cols+rows)*80; origin_x = rows*80; left = origin_x - (rows-1)*80 = 80; top = 512-TOP_MARGIN; height=(cols+rows)*40+TOP_MARGIN -> TOP_MARGIN=height-(cols+rows)*40
    TOP_MARGIN = h - (cols + rows) * 40
    left = 80
    top = 512 - TOP_MARGIN
    origin_x = rows * 80
    origin_y = 512
    cell_x = origin_x - left + 40  # per raw_grid_mask uses +TILE_WIDTH//2? It did *scale and used cell_x = origin_x-left+TILE_WIDTH//2=+80? check code: + TILE_WIDTH // 2 -> 80
    cell_x = origin_x - left + 80
    cell_y = origin_y - top + 40
    def cell_center(c, r):
        return int(round(cell_x + (c - r) * 80)), int(round(cell_y + (c + r) * 40))
    # aggregate raw units per cell
    raw_cell = np.zeros((rows, cols), dtype=bool)
    for r in range(rows):
        for c in range(cols):
            raw_cell[r, c] = blocked_units[r*5:(r+1)*5, c*5:(c+1)*5].mean() > 0.5
    # wall cell coverage
    wall_cell = np.zeros((rows, cols), dtype=bool)
    floor_cell = np.zeros((rows, cols), dtype=bool)
    for r in range(rows):
        for c in range(cols):
            x, y = cell_center(c, r)
            if 0 <= x < w and 0 <= y < h:
                wall_cell[r, c] = wall[max(0,y-15):y+16, max(0,x-30):x+31].mean() > 0.15
                floor_cell[r, c] = galpha[max(0,y-15):y+16, max(0,x-30):x+31].mean() > 0.8
    print(name, "cells", rows, cols, "raw blocked", round(raw_cell.mean(), 2), "wall cells", round(wall_cell.mean(), 2), "floor cells", round(floor_cell.mean(), 2))
    # overlap of raw with wall art
    inter = (raw_cell & wall_cell).sum()
    print("  identity: raw&wall", inter, "raw", raw_cell.sum(), "wall", wall_cell.sum(), "invisible raw blocked floor no wall", ((raw_cell & floor_cell & ~wall_cell).sum()))
    # test transforms of raw_cell against wall_cell
    best = []
    for t in range(8):
        rc = raw_cell
        if t & 1: rc = rc.T
        if t & 2: rc = rc[::-1, :]
        if t & 4: rc = rc[:, ::-1]
        if rc.shape == wall_cell.shape:
            sc = (rc & wall_cell).sum() - 0.5 * (rc & ~wall_cell).sum()
            best.append((sc, t, (rc & wall_cell).sum(), rc.sum()))
    print("  transforms:", sorted(best, reverse=True)[:4])
