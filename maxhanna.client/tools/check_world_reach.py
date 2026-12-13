"""Check that a generated world is one reachable floor (temporary tool check).

Usage:
    python tools/check_world_reach.py <slug>

Reads either collision export: the compressed one-bit mask (``.bin``) or the
image the client samples, where a red pixel above 127 is blocked (``.png``).
"""

import json
import os
import struct
import sys
import zlib
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"


def load_blocked(slug: str) -> np.ndarray:
    packed = WORLDS / f"{slug}-walls-collision.bin"
    if packed.exists():
        blob = packed.read_bytes()
        width, height = struct.unpack_from("<II", blob, 0)
        bits = zlib.decompress(blob[8:])
        blocked = np.unpackbits(np.frombuffer(bits, dtype=np.uint8), bitorder="little")
        return blocked[: width * height].reshape(height, width).astype(bool)
    image = np.asarray(Image.open(WORLDS / f"{slug}-walls-collision.png").convert("RGBA"))
    return image[:, :, 0] > 127


def main(slug: str) -> None:
    blocked = load_blocked(slug)
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    spawn = layout["spawn"]
    # Sample the mask on a short stride, so the walk is cheap and still tells
    # whether the rooms are one piece.
    stride = 4
    small = blocked[::stride, ::stride]
    start = (min(small.shape[0] - 1, int(spawn["y"]) // stride),
             min(small.shape[1] - 1, int(spawn["x"]) // stride))
    if small[start]:
        print(f"spawn {start} is blocked; looking for the nearest floor")
        floor = np.argwhere(~small)
        if not len(floor):
            raise SystemExit("no walkable pixels at all")
        start = tuple(floor[np.argmin(((floor - np.array(start)) ** 2).sum(axis=1))])
    seen = np.zeros_like(small)
    queue = deque([start])
    seen[start] = True
    while queue:
        y, x = queue.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < small.shape[0] and 0 <= nx < small.shape[1] and not small[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                queue.append((ny, nx))
    walkable = int((~small).sum())
    reached = int(seen.sum())
    # The largest body of floor, wherever the arrival point sits: a level is one
    # walk when nearly all of its floor is in one piece.
    visited = np.zeros_like(small)
    largest = 0
    for start_y, start_x in np.argwhere(~small):
        if visited[start_y, start_x]:
            continue
        region = 0
        queue = deque([(start_y, start_x)])
        visited[start_y, start_x] = True
        while queue:
            y, x = queue.popleft()
            region += 1
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < small.shape[0] and 0 <= nx < small.shape[1] and not small[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    queue.append((ny, nx))
        largest = max(largest, region)
    print(f"{slug}: walkable {walkable}, reached from arrival {reached} ({reached / max(1, walkable) * 100:.1f}%), "
          f"largest body {largest} ({largest / max(1, walkable) * 100:.1f}%)")


if __name__ == "__main__":
    main(sys.argv[1])
