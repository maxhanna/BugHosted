import json, struct, zlib, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
slug = sys.argv[1] if len(sys.argv) > 1 else "a1-jail-level-1"
box = tuple(int(v) for v in sys.argv[2:6]) if len(sys.argv) >= 6 else (2400, 2400, 4200, 3500)

layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
blob = (WORLDS / f"{slug}-walls-collision.bin").read_bytes()
w, h = struct.unpack_from("<II", blob, 0)
bits = zlib.decompress(blob[8:])
blocked = np.unpackbits(np.frombuffer(bits, dtype=np.uint8), bitorder="little")[: w * h].reshape(h, w).astype(bool)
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
base = Image.new("RGBA", (w, h), (20, 20, 20, 255))
base.alpha_composite(ground.resize((w, h), Image.Resampling.LANCZOS))
raw = np.array(base.convert("RGB")).astype(np.float32)
arr = raw.copy()
# yellow = layout wall art; red = blocked
arr[wall] = arr[wall] * 0.35 + np.array([255, 210, 0]) * 0.65
arr[blocked] = arr[blocked] * 0.35 + np.array([255, 0, 0]) * 0.65
x0, y0, x1, y1 = box
crop_raw = Image.fromarray(raw[y0:y1, x0:x1].astype(np.uint8))
crop = Image.fromarray(arr[y0:y1, x0:x1].astype(np.uint8))
factor = min(2, 1000 / max(1, x1 - x0))
size = (round((x1 - x0) * factor), round((y1 - y0) * factor))
crop_raw.resize(size, Image.Resampling.LANCZOS).save(ROOT / ".tmp_jail_crop_raw.jpg", quality=85)
crop.resize(size, Image.Resampling.LANCZOS).save(ROOT / ".tmp_jail_crop_overlay.jpg", quality=85)
print("box", box, "size", size)
