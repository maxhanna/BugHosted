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
    bu = (u & 1) != 0
    cell_grid = bu[: (bu.shape[0] // 5) * 5, : (bu.shape[1] // 5) * 5].reshape(bu.shape[0] // 5, 5, bu.shape[1] // 5, 5).mean(axis=(1, 3)) > 0.5
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    w, h = layout["imageWidth"], layout["imageHeight"]
    ground = Image.open(WORLDS / f"{slug}-ground.png").convert("RGBA")
    galpha = np.array(ground.getchannel("A").resize((w, h), Image.Resampling.BILINEAR)) > 200
    ox, oy = layout["cellOrigin"]["x"], layout["cellOrigin"]["y"]
    floor_cell = np.zeros((rows, cols), dtype=bool)
    for r in range(rows):
        for c in range(cols):
            x = int(round(ox + (c - r) * 80)); y = int(round(oy + (c + r) * 40))
            if 0 <= x < w and 0 <= y < h:
                floor_cell[r, c] = galpha[y, x] or galpha[max(0, y-10), x] or galpha[min(h-1, y+10), x] or galpha[y, max(0, x-20)] or galpha[y, min(w-1, x+20)]
    raw_cell = cell_grid[:rows, :cols]
    best = []
    for T in (False, True):
        for fx in (False, True):
            for fy in (False, True):
                rc0 = raw_cell.T if T else raw_cell
                if rc0.shape != (rows, cols):
                    continue
                rc = rc0[::-1, :] if fy else rc0
                rc = rc[:, ::-1] if fx else rc
                for dy in range(-10, 11):
                    for dx in range(-10, 11):
                        shifted = np.zeros_like(rc)
                        ys0 = max(0, -dy); ys1 = min(rows, rows - dy)
                        xs0 = max(0, -dx); xs1 = min(cols, cols - dx)
                        shifted[ys0+dy:ys1+dy, xs0+dx:xs1+dx] = rc[ys0:ys1, xs0:xs1]
                        # score: open raw & floor matches, blocked raw & floor penalized, open raw & void penalized
                        score = ((~shifted) & floor_cell).sum() - 0.5 * (shifted & floor_cell).sum() - 0.5 * ((~shifted) & ~floor_cell).sum()
                        best.append((score, T, fx, fy, dx, dy, int(((~shifted) & floor_cell).sum()), int((shifted & floor_cell).sum()), int(floor_cell.sum())))
    best.sort(reverse=True)
    print(name, "raw open", round(1-raw_cell.mean(),2), "floor", round(floor_cell.mean(),2))
    for b in best[:5]:
        print("  ", b)
