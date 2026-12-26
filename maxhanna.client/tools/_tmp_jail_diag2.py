import json, struct, zlib
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"

def load_mask(slug):
    blob = (WORLDS / f"{slug}-walls-collision.bin").read_bytes()
    w, h = struct.unpack_from("<II", blob, 0)
    bits = zlib.decompress(blob[8:])
    return np.unpackbits(np.frombuffer(bits, dtype=np.uint8), bitorder="little")[: w * h].reshape(h, w).astype(bool)

for n in (1, 2, 3):
    slug = f"a1-jail-level-{n}"
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    blocked = load_mask(slug)
    h, w = blocked.shape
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
        src = aalpha[sy + (y0 - y): sy + (y1 - y), sx + (x0 - x): sx + (x1 - x)]
        wall[y0:y1, x0:x1] |= src
    ground = Image.open(WORLDS / f"{slug}-ground.png").convert("RGBA")
    galpha = np.array(ground.getchannel("A").resize((w, h), Image.Resampling.BILINEAR))
    floor = galpha > 200
    invisible = blocked & floor & ~wall
    visible = blocked & wall
    print(slug, "blocked", int(blocked.sum()), "blocked&floor", int((blocked & floor).sum()),
          "invisible(blocked floor no wall art)", int(invisible.sum()), "visible", int(visible.sum()))
    small = invisible[::4, ::4]
    seen = np.zeros_like(small)
    comps = []
    for y, x in zip(*np.where(small)):
        if seen[y, x]:
            continue
        sh = small.shape
        seen[y, x] = True
        q = deque([(y, x)])
        size = 0
        x0 = x1 = x; y0 = y1 = y
        while q:
            cy, cx = q.popleft()
            size += 1
            x0 = min(x0, cx); x1 = max(x1, cx); y0 = min(y0, cy); y1 = max(y1, cy)
            for dy, dx in ((1,0),(-1,0),(0,1),(0,-1)):
                ny, nx = cy+dy, cx+dx
                if 0 <= ny < sh[0] and 0 <= nx < sh[1] and small[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    q.append((ny, nx))
        if size > 20:
            comps.append((size, int(x0*4), int(y0*4), int(x1*4), int(y1*4)))
    comps.sort(reverse=True)
    print("  invisible comps >20:", comps[:15])
    # overlay
    base = Image.new("RGBA", (w, h), (15, 15, 15, 255))
    base.alpha_composite(ground.resize((w, h), Image.Resampling.BILINEAR))
    arr = np.array(base.convert("RGB")).astype(np.float32)
    arr[visible] = arr[visible] * 0.45 + np.array([255, 210, 0]) * 0.55
    arr[invisible] = arr[invisible] * 0.15 + np.array([255, 0, 0]) * 0.85
    img = Image.fromarray(arr.astype(np.uint8))
    factor = min(1, 1400 / max(1, w))
    img.resize((round(w * factor), round(h * factor)), Image.Resampling.LANCZOS).save(ROOT / f".tmp_jail{n}_overlay.jpg", quality=82)
    print("  wrote overlay")
