from collections import deque
from pathlib import Path
import struct
import zlib

import numpy as np
from PIL import Image

root = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
bin_path = root / "a3-kurast-docks-walls-collision.bin"
png_path = root / "a3-kurast-docks-walls-collision.png"

blob = bin_path.read_bytes()
width, height = struct.unpack_from("<II", blob, 0)
bits = np.unpackbits(
    np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8),
    bitorder="little",
)[: width * height]
blocked = bits.reshape(height, width).copy()
before = int(blocked.sum())

# Clear only the one blocked cell under the grass, not any wall beside it.
seed = (5338, 2055)
queue = deque([seed])
cell = {seed}
while queue:
    x, y = queue.popleft()
    for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
        if (nx, ny) in cell or not (0 <= nx < width and 0 <= ny < height):
            continue
        if not blocked[ny, nx]:
            continue
        cell.add((nx, ny))
        queue.append((nx, ny))
for x, y in cell:
    blocked[y, x] = False
removed = len(cell)

png = Image.fromarray((blocked * 255).astype(np.uint8), "L")
png.save(png_path, "PNG", optimize=True)
packed = np.packbits(blocked.reshape(-1), bitorder="little").tobytes()
bin_path.write_bytes(struct.pack("<II", width, height) + zlib.compress(packed, level=9))

print(f"cleared {removed} blocked pixels in ({x0},{y0})-({x1},{y1})")
print(f"mask blocked {before} -> {int(blocked.sum())}")
print("seed open:", not bool(blocked[2055, 5338]))
print("wrote", bin_path.name, "and", png_path.name)
