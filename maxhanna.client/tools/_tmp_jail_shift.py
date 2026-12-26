import json, base64, zlib
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
dump = json.loads((ROOT / "tools/d2-levels/seed1337-act1-normal.json").read_text(encoding="latin-1"), strict=False)
plans = json.loads((ROOT / "tools/d2-levels/act1-seed1337-rooms.json").read_text(encoding="utf-8"))

for lvno, name in ((29, "Jail Level 1"), (30, "Jail Level 2"), (31, "Jail Level 3")):
    n = int(name.split()[-1])
    slug = f"a1-jail-level-{n}"
    lv = [x for x in dump["levels"] if x.get("levelNo") == lvno][0]
    raw = zlib.decompress(base64.b64decode(lv["collisionDeflateB64"]))
    u = np.frombuffer(raw, dtype="<u2").reshape(lv["collisionHeight"], lv["collisionWidth"])
    a = [x for x in plans["areas"] if x["name"] == name][0]
    cols, rows = a["size"]
    blocked_units = (u & 1) != 0
    unit_rows, unit_cols = blocked_units.shape
    # raw cells grid over whole 200x200 cells: cell blocked if majority units
    cells_u = blocked_units[: (unit_rows // 5) * 5, : (unit_cols // 5) * 5]
    cell_grid = cells_u.reshape(cells_u.shape[0] // 5, 5, cells_u.shape[1] // 5, 5).mean(axis=(1, 3)) > 0.5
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
    origin = layout["cellOrigin"]
    cx0, cy0 = origin["x"], origin["y"]
    # compute wall coverage per cell diamond (approx by sampling cell center +/- 15/30 box)
    wall_cell = np.zeros((rows, cols), dtype=bool)
    for r in range(rows):
        for c in range(cols):
            x = int(round(cx0 + (c - r) * 80))
            y = int(round(cy0 + (c + r) * 40))
            # sample small diamond: center and few points
            cnt = 0
            for dx, dy in ((0,0),(0,-20),(0,20),(-30,0),(30,0),(-15,-10),(15,-10),(-15,10),(15,10)):
                xx, yy = x+dx, y+dy
                if 0 <= xx < w and 0 <= yy < h and wall[yy, xx]:
                    cnt += 1
            wall_cell[r, c] = cnt >= 3
    raw_cell = cell_grid[:rows, :cols]
    best = []
    for t in range(8):
        for flip_name, rc0 in (("id", raw_cell), ("T", raw_cell.T)):
            if rc0.shape != (rows, cols):
                continue
            for fx in (False, True):
                for fy in (False, True):
                    rc = rc0[::-1, :] if fy else rc0
                    rc = rc[:, ::-1] if fx else rc
                    for dy in range(-8, 9):
                        for dx in range(-8, 9):
                            shifted = np.zeros_like(rc)
                            ys0 = max(0, -dy); ys1 = min(rows, rows - dy)
                            xs0 = max(0, -dx); xs1 = min(cols, cols - dx)
                            shifted[ys0+dy:ys1+dy, xs0+dx:xs1+dx] = rc[ys0:ys1, xs0:xs1]
                            inter = (shifted & wall_cell).sum()
                            score = inter - 0.5 * (shifted & ~wall_cell).sum()
                            best.append((score, flip_name, fx, fy, dx, dy, inter, shifted.sum() if False else 0))
    best.sort(reverse=True)
    print(name, "raw_cell", raw_cell.mean().round(2), "wall_cell", wall_cell.mean().round(2))
    for b in best[:5]:
        print("  ", b)
