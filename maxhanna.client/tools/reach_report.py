"""Report how much of a generated world's floor is one walk from its spawn.

Reads `<slug>-walls-collision.bin` and `<slug>-walls.json`, floods the walkable
pixels from the spawn on a 4-pixel stride, and prints the share of the floor the
hero can reach plus how many separate pieces the floor is broken into. A world
whose rooms are sealed boxes says so here in one line, without opening the game.

Usage:
    python tools/reach_report.py a2-halls-of-the-dead [a2-maggot-lair ...]
"""

from __future__ import annotations

import json
import struct
import sys
import zlib
from collections import deque
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
STRIDE = 4


def report(slug: str) -> None:
    blob = (WORLDS / f"{slug}-walls-collision.bin").read_bytes()
    width, height = struct.unpack_from("<II", blob, 0)
    bits = zlib.decompress(blob[8:])
    blocked = np.unpackbits(np.frombuffer(bits, dtype=np.uint8), bitorder="little")
    blocked = blocked[: width * height].reshape(height, width).astype(bool)
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    spawn = layout["spawn"]
    small = blocked[::STRIDE, ::STRIDE]
    open_floor = ~small
    # Everything outside the level's walkable diamond is unpainted mask, not
    # floor: fence it off so the report talks about the level's own ground.
    walkable = layout.get("walkable") or {}
    if walkable:
        ys, xs = np.mgrid[0:small.shape[0], 0:small.shape[1]]
        px = xs * STRIDE
        py = ys * STRIDE
        inside = (np.abs(px - walkable["x"]) / walkable["halfWidth"]
                  + np.abs(py - walkable["y"]) / walkable["halfHeight"]) <= 1.02
        open_floor &= inside
    total = int(open_floor.sum())
    start = (min(small.shape[0] - 1, int(spawn["y"]) // STRIDE),
             min(small.shape[1] - 1, int(spawn["x"]) // STRIDE))
    if small[start]:
        floor = np.argwhere(open_floor)
        start = tuple(floor[np.argmin(((floor - np.array(start)) ** 2).sum(axis=1))])
    seen = np.zeros_like(small)
    seen[start] = True
    queue = deque([start])
    while queue:
        y, x = queue.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < small.shape[0] and 0 <= nx < small.shape[1] and open_floor[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                queue.append((ny, nx))
    reached = int(seen.sum())
    # The pieces the floor falls into, largest first: one big piece is a level,
    # several room-sized pieces are sealed rooms.
    unvisited = open_floor & ~seen
    sizes: list[int] = []
    while unvisited.any():
        y, x = map(int, np.argwhere(unvisited)[0])
        size = 0
        queue = deque([(y, x)])
        unvisited[y, x] = False
        while queue:
            cy, cx = queue.popleft()
            size += 1
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < small.shape[0] and 0 <= nx < small.shape[1] and unvisited[ny, nx]:
                    unvisited[ny, nx] = False
                    queue.append((ny, nx))
        if size > 200:
            sizes.append(size)
    sizes.sort(reverse=True)
    print(f"{slug}: floor {total} sampled, spawn reaches {reached} ({reached / max(1, total) * 100:.1f}%), "
          f"other pieces over 200 samples: {sizes[:6] or 'none'}")


def main(names: list[str]) -> int:
    for name in names:
        report(name)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
