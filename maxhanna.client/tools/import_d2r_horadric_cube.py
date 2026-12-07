"""Import the HD Diablo II: Resurrected Horadric Cube art.

The cube ships in D2R as three UI sprites: the inventory icon the player picks
up, the panel that opens when the cube is used, and the little cover the
additional stash tab draws over a stashed cube. They are uncompressed
red-first sprites, like the charm icons and the skill-icon sheets.

Outputs:

* `assets/d2survivors/items/horadric-cube.png` (inventory icon)
* `assets/d2survivors/items/horadric-cube-panel.png` (panel background)

Usage:
    python tools/import_d2r_horadric_cube.py
"""

from __future__ import annotations

import argparse
import struct
from pathlib import Path

from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "items"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
SPRITE_HEADER = struct.Struct("<4sHHIIIIIIII")

SPRITES = {
    "horadric-cube.png": "hd/global/ui/items/misc/quest/horadric_cube.sprite",
    "horadric-cube-panel.png": "hd/global/ui/panel/horadric_cube/horadriccube_bg.sprite",
    "horadric-cube-stash-cover.png": "hd/global/ui/panel/stash/additionalstash/horadriccubecover.sprite",
}


def load_sprite(path: Path) -> Image.Image:
    data = path.read_bytes()
    if len(data) < SPRITE_HEADER.size:
        raise ValueError(f"{path.name} is too short for a D2R sprite")
    (
        magic, pixel_format, height, width, frame_height, _reserved0,
        frame_count, _reserved1, _reserved2, byte_count, bytes_per_pixel,
    ) = SPRITE_HEADER.unpack_from(data)
    if magic != b"SpA1":
        raise ValueError(f"{path.name} has unexpected sprite magic {magic!r}")
    if pixel_format != 31 or bytes_per_pixel != 4:
        raise ValueError(f"{path.name} is not an uncompressed 32-bit sprite")
    if frame_count != 1:
        raise ValueError(f"{path.name} is not a single-frame sprite")
    pixels = data[SPRITE_HEADER.size:]
    # A tall sprite keeps the cell width in `height` and its true height in
    # `frame_height`; the payload length disambiguates the two.
    image_height = max(height, frame_height)
    if byte_count != len(pixels) or byte_count != width * image_height * bytes_per_pixel:
        raise ValueError(f"{path.name} has an inconsistent pixel payload")
    # Red-first, like every other HD UI sprite: a blue-first read swaps red and
    # blue and turns the cube's gold trim into a cold blue.
    image = Image.frombytes("RGBA", (width, image_height), pixels, "raw", "RGBA")
    if image.getbbox() is None:
        raise ValueError(f"{path.name} has no visible pixels")
    return image


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extracted data directory")
    args = parser.parse_args()

    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    for filename, sprite_name in SPRITES.items():
        image = load_sprite(args.source / sprite_name)
        image.save(ASSET_ROOT / filename, "PNG", optimize=True)
        print(f"imported {filename} from {sprite_name} ({image.width}x{image.height})")


if __name__ == "__main__":
    main()
