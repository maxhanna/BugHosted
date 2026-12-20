"""Open the invisible floor wall by the Dark Wood way in Underground Passage 1.

The lower shelf around map pixel (3601, 5222) draws open cave floor, but the
generated collision mask blocks a wide diagonal band across it.  The hero
stands at that edge and cannot walk toward the Dark Wood way.  This tool
clears the blocked pixels in that floor patch, keeping wall props and the
transparent void outside the floor art solid, and keeps the inspection PNG
and the packed collision mask in step.

Usage:
    python tools/open_a1_passage_dark_wood.py
"""

from __future__ import annotations

import hashlib
import json
import re
import struct
import zlib
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
GENERATED = ROOT / "src" / "app" / "d2survivors" / "d2-worlds.generated.ts"
SLUG = "a1-underground-passage-level-1"
# Open floor patch on the lower shelf, below the rock ridge and stairs.
OPENING = (3300, 5070, 4060, 5320)
# Keep visible wall props and their edge shading solid.
PROP_MARGIN = 10


def decode_mask(path: Path) -> tuple[int, int, np.ndarray]:
    blob = path.read_bytes()
    width, height = struct.unpack_from("<II", blob, 0)
    bits = np.unpackbits(
        np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8), bitorder="little",
    )
    return width, height, bits[: width * height].reshape(height, width).astype(bool)


def open_passage(slug: str = SLUG) -> None:
    packed_path = WORLDS / f"{slug}-walls-collision.bin"
    png_path = WORLDS / f"{slug}-walls-collision.png"
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    width, height, blocked = decode_mask(packed_path)

    ground = Image.open(WORLDS / f"{slug}-ground.png").convert("RGBA")
    alpha = np.asarray(ground.resize((width, height), Image.Resampling.BILINEAR))[:, :, 3]

    x0, y0, x1, y1 = OPENING
    clear = np.zeros_like(blocked)
    clear[y0:y1, x0:x1] = True
    for wall in layout.get("instances", ()):
        wx, wy, ww, wh = wall["x"], wall["y"], wall["w"], wall["h"]
        clear[max(0, wy - PROP_MARGIN):wy + wh + PROP_MARGIN,
              max(0, wx - PROP_MARGIN):wx + ww + PROP_MARGIN] = False
    # Never open the transparent rock or void outside the painted floor.
    clear &= alpha > 32

    removed = clear & blocked
    blocked[removed] = False
    print(f"{slug}: opened {int(removed.sum())} blocked pixels at the Dark Wood floor")

    mask = Image.fromarray((blocked * 255).astype(np.uint8), "L")
    mask.save(png_path, optimize=True)
    bits = np.packbits(blocked.reshape(-1), bitorder="little").tobytes()
    packed_path.write_bytes(struct.pack("<II", width, height)
                            + zlib.compress(bits, level=9))

    digest = hashlib.sha1(packed_path.read_bytes()).hexdigest()[:10]
    if GENERATED.is_file():
        text = GENERATED.read_text(encoding="utf-8")
        updated = re.sub(
            rf"({re.escape(slug)}-walls-collision\.bin\?v=)[0-9a-f]+",
            rf"\g<1>{digest}",
            text,
        )
        if updated != text:
            GENERATED.write_text(updated, encoding="utf-8")
            print(f"{slug}: updated collision cache key to {digest}")


if __name__ == "__main__":
    open_passage()
