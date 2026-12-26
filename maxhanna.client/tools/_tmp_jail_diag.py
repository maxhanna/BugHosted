import json, struct, zlib, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"

def load_mask(slug):
    blob = (WORLDS / f"{slug}-walls-collision.bin").read_bytes()
    w, h = struct.unpack_from("<II", blob, 0)
    bits = zlib.decompress(blob[8:])
    arr = np.unpackbits(np.frombuffer(bits, dtype=np.uint8), bitorder="little")[: w * h].reshape(h, w).astype(bool)
    return arr

for n in (1, 2, 3):
    slug = f"a1-jail-level-{n}"
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    blocked = load_mask(slug)
    h, w = blocked.shape
    walls = Image.open(WORLDS / f"{slug}-walls.png").convert("RGBA")
    walls = walls.resize((w, h), Image.Resampling.NEAREST)
    wall_alpha = np.array(walls.getchannel("A")) > 20
    ground = Image.open(WORLDS / f"{slug}-ground.png").convert("RGBA")
    galpha = np.array(ground.getchannel("A").resize((w, h), Image.Resampling.BILINEAR))
    floor = galpha > 200
    # invisible wall: blocked, floor painted, no wall art pixel there
    invisible = blocked & floor & ~wall_alpha
    # visible wall: blocked & wall art
    visible = blocked & wall_alpha
    print(slug, "size", w, h, "blocked", int(blocked.sum()), "blocked&floor", int((blocked & floor).sum()),
          "invisible(blocked floor no wall art)", int(invisible.sum()), "visible", int(visible.sum()))
    # connected components of invisible above threshold
    from collections import deque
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
        if size > 50:
            comps.append((size, x0*4, y0*4, x1*4, y1*4))
    comps.sort(reverse=True)
    print("  invisible comps >50:", comps[:12])
    # overlay: red = blocked&floor no wall (invisible), yellow = blocked wall art
    base = Image.new("RGBA", (w, h), (15, 15, 15, 255))
    base.alpha_composite(Image.open(WORLDS / f"{slug}-ground.png").convert("RGBA").resize((w, h), Image.Resampling.BILINEAR))
    arr = np.array(base.convert("RGB")).astype(np.float32)
    arr[visible] = arr[visible] * 0.45 + np.array([255, 210, 0]) * 0.55
    arr[invisible] = arr[invisible] * 0.15 + np.array([255, 0, 0]) * 0.85
    img = Image.fromarray(arr.astype(np.uint8))
    factor = min(1, 1400 / max(1, w))
    img.resize((round(w * factor), round(h * factor)), Image.Resampling.LANCZOS).save(ROOT / f".tmp_jail{n}_overlay.jpg", quality=82)
    print("  wrote overlay", ROOT / f".tmp_jail{n}_overlay.jpg")
