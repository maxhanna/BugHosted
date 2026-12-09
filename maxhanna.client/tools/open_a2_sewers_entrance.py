"""Open the wall that seals the Sewers' arrival room off from the rest of the map.

The generated Sewers map leaves a doorway in its north wall, but the wall ends
overlap in the collision mask and shut it: the hero and the waypoint stone end
up in a closed room.  This tool carves the passage through the doorway, in the
mask only - the wall art already paints it open - and keeps the mask beside it
in step.

Usage:
    python tools/open_a2_sewers_entrance.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
SLUG = "a2-sewers"
# The doorway's own gap in the north wall of the room the hero arrives in.
DOORWAY = ((4546, 1988), (4592, 1912))
DOORWAY_RADIUS = 30


def open_entrance(slug: str = SLUG) -> None:
    mask_path = WORLDS / f"{slug}-walls-collision.png"
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    mask = Image.open(mask_path).convert("L")
    before = int((np.asarray(mask) > 127).sum())

    # The passage runs between the two wall ends the map already draws apart:
    # a round-ended corridor leaves their footing whole on either side.
    draw = ImageDraw.Draw(mask)
    draw.line([DOORWAY[0], DOORWAY[1]], fill=0, width=DOORWAY_RADIUS * 2)
    for x, y in DOORWAY:
        draw.ellipse((x - DOORWAY_RADIUS, y - DOORWAY_RADIUS,
                      x + DOORWAY_RADIUS, y + DOORWAY_RADIUS), fill=0)
    mask.save(mask_path, optimize=True)

    after = int((np.asarray(mask) > 127).sum())
    print(f"{slug}: opened {before - after} blocked pixels at the north doorway")

    # The packed mask is the one the client reads wherever it exists.
    packed_path = WORLDS / f"{slug}-walls-collision.bin"
    if packed_path.is_file():
        import struct
        import zlib

        width, height = mask.size
        bits = np.packbits((np.asarray(mask) > 127).reshape(-1), bitorder="little").tobytes()
        packed_path.write_bytes(struct.pack("<II", width, height)
                                + zlib.compress(bits, level=9))
        print(f"{slug}: rewrote {packed_path.name}")


if __name__ == "__main__":
    open_entrance()
