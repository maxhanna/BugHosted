"""Widen the walkable lanes of an exported world's collision mask.

The Kurast Docks planks are narrow in the source preset.  The collision mask
matches them exactly, so a keyboard or mouse walker catches the invisible water
wall at the edge of every plank.  This tool grows the open (walkable) pixels
outward by a fixed radius, which widens every dock and path on the map without
touching the drawn art.

Both files are written: the compressed one-bit ``.bin`` the client loads and the
``-collision.png`` beside it, kept in step for inspection and later patches.

Usage:
    python tools/widen_d2_world_collision.py a3-kurast-docks
    python tools/widen_d2_world_collision.py a3-kurast-docks --radius 28
"""

from __future__ import annotations

import argparse
import struct
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"


def load_mask(packed_path: Path, png_path: Path) -> tuple[Image.Image, bool]:
    if packed_path.is_file():
        blob = packed_path.read_bytes()
        if len(blob) < 8:
            raise SystemExit(f"truncated collision mask: {packed_path}")
        width, height = struct.unpack_from("<II", blob, 0)
        bits = np.unpackbits(
            np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8),
            bitorder="little",
        )[: width * height]
        return Image.fromarray(
            (bits.reshape(height, width).astype(np.uint8) * 255), "L"
        ), True
    if png_path.is_file():
        return Image.open(png_path).convert("L"), False
    raise SystemExit(f"missing collision mask for {packed_path.stem}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("slug", help="World slug, e.g. a3-kurast-docks")
    parser.add_argument("--radius", type=int, default=28, help="Pixels to add on each side (default 28)")
    args = parser.parse_args()
    if args.radius < 1:
        raise SystemExit("radius must be at least 1")

    png_path = ASSET_ROOT / f"{args.slug}-walls-collision.png"
    packed_path = ASSET_ROOT / f"{args.slug}-walls-collision.bin"
    mask, _ = load_mask(packed_path, png_path)
    before = int((np.asarray(mask) > 127).sum())

    # White is blocked. Invert, grow the open ground, then invert back.
    open_ground = ImageOps.invert(mask)
    widened = ImageOps.invert(
        open_ground.filter(ImageFilter.MaxFilter(args.radius * 2 + 1))
    )

    widened.save(png_path, "PNG", optimize=True)
    bits = np.packbits(
        (np.asarray(widened, dtype=np.uint8).reshape(-1) > 127),
        bitorder="little",
    ).tobytes()
    packed_path.write_bytes(
        struct.pack("<II", widened.width, widened.height) + zlib.compress(bits, level=9)
    )

    after = int((np.asarray(widened) > 127).sum())
    print(
        f"{args.slug}: widened walkable ground by {args.radius}px "
        f"({before} -> {after} blocked of {widened.width * widened.height})"
    )
    print(f"  wrote {png_path.name} and {packed_path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
