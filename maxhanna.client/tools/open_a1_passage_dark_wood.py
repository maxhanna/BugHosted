"""Open the invisible floor wall by the Dark Wood way in Underground Passage 1.

The lower shelf around map pixel (3601, 5222) draws open cave floor, but the
generated collision mask blocks a wide diagonal band across it.  The hero
stands at that edge and cannot walk toward the Dark Wood way.  This tool
clears only the blocked pixels the cave floor tiles paint inside that patch,
so rock and cliff art stays solid, and keeps the inspection PNG and the packed
collision mask in step.

Usage:
    python tools/open_a1_passage_dark_wood.py [--source D:/d2r extract/data]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_d2_worlds as world_tool
import render_d2r_tristram as tristram

ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
GENERATED = ROOT / "src" / "app" / "d2survivors" / "d2-worlds.generated.ts"
AREA = "Underground Passage Level 1"
SLUG = "a1-underground-passage-level-1"
# Open floor patch on the lower shelf, below the rock ridge and stairs.
OPENING = (3300, 5070, 4060, 5320)
# Keep visible wall props and their edge shading solid.
PROP_MARGIN = 10
# The cave.dt1 floor tiles use main index 5; the higher main indices paint
# cliff, rock and wall art in the floor layer.
FLOOR_TILE_MAIN = 5


def decode_mask(path: Path) -> tuple[int, int, np.ndarray]:
    blob = path.read_bytes()
    width, height = struct.unpack_from("<II", blob, 0)
    bits = np.unpackbits(
        np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8), bitorder="little",
    )
    return width, height, bits[: width * height].reshape(height, width).astype(bool)


def floor_art_mask(source: Path, size: tuple[int, int]) -> np.ndarray:
    """Pixels whose topmost floor-layer art is a walkable cave floor tile."""
    spec = next(spec for spec in world_tool.WORLDS[1] if spec.area == AREA)
    palette = world_tool.load_palette(source, spec.act)
    scene, catalogue, _ = world_tool.assemble(spec, source, {}, palette)
    left, top, width, height = world_tool.crop_origin(scene)
    origin_x = scene.height * 80
    origin_y = 512
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    floor_palette = [(0, 0, 0, 0)] + [(255, 255, 255, 255)] * 255
    rock_palette = [(0, 0, 0, 0)] + [(0, 0, 0, 255)] * 255
    for layer in scene.layers:
        if layer.kind != "floor":
            continue
        for index, cell in enumerate(layer.cells):
            if cell & 0x80000000 or cell & 0xFF == 0:
                continue
            tile = catalogue.get(tristram.cell_key(cell, 0))
            if tile is None or not tile.blocks:
                continue
            column, row = index % scene.width, index // scene.width
            tile_x = origin_x + (column - row) * 80 - left
            tile_y = origin_y + (column + row) * 40 - top
            tristram.draw_tile(
                canvas, tile, tile_x, tile_y,
                floor_palette if tile.main == FLOOR_TILE_MAIN else rock_palette,
            )
    pixels = np.asarray(canvas)
    mask = (pixels[:, :, 3] > 0) & (pixels[:, :, 0] > 127)
    if mask.shape != (size[1], size[0]):
        raise SystemExit(f"{SLUG}: floor mask {mask.shape[::-1]} does not match {size}")
    return mask


def open_passage(source: Path, slug: str = SLUG) -> None:
    packed_path = WORLDS / f"{slug}-walls-collision.bin"
    png_path = WORLDS / f"{slug}-walls-collision.png"
    layout = json.loads((WORLDS / f"{slug}-walls.json").read_text(encoding="utf-8"))
    width, height, blocked = decode_mask(packed_path)

    ground = Image.open(WORLDS / f"{slug}-ground.png").convert("RGBA")
    alpha = np.asarray(ground.resize((width, height), Image.Resampling.BILINEAR))[:, :, 3]
    floor_art = floor_art_mask(source, (width, height))

    x0, y0, x1, y1 = OPENING
    clear = np.zeros_like(blocked)
    clear[y0:y1, x0:x1] = True
    for wall in layout.get("instances", ()):
        wx, wy, ww, wh = wall["x"], wall["y"], wall["w"], wall["h"]
        clear[max(0, wy - PROP_MARGIN):wy + wh + PROP_MARGIN,
              max(0, wx - PROP_MARGIN):wx + ww + PROP_MARGIN] = False
    # Clear only blocked walkable floor pixels, never the rock or cliff art.
    clear &= floor_art & (alpha > 32)

    removed = clear & blocked
    blocked[removed] = False
    print(f"{slug}: opened {int(removed.sum())} blocked floor pixels at the Dark Wood floor")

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


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=world_tool.DEFAULT_SOURCE)
    args = parser.parse_args()
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")
    open_passage(args.source)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
