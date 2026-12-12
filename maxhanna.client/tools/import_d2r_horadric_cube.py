"""Import the HD Diablo II: Resurrected Horadric Cube art.

The cube ships in D2R as five UI sprites: the inventory icon the player picks
up, the panel that opens when the cube is used, the little cover the additional
stash tab draws over a stashed cube, and the panel's two buttons. They are
uncompressed red-first sprites, like the charm icons and the skill-icon sheets.

Outputs:

* `assets/d2survivors/items/horadric-cube.png` (inventory icon)
* `assets/d2survivors/items/horadric-cube-panel.png` (panel background)
* `assets/d2survivors/items/horadric-cube-stash-cover.png` (stash cover)
* `assets/d2survivors/items/horadric-cube-transmute.png` (transmute button, 3 frames)
* `assets/d2survivors/items/horadric-cube-close.png` (close button, 4 frames)

The two buttons keep every frame side by side, left to right, so the page can
step through them with `background-position`.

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

# Sprites whose frames are kept: the transmute button has three (rest, lit,
# pressed) and the close button four, all in one row, so the page picks a frame.
FRAME_SPRITES = {
    "horadric-cube-transmute.png": "hd/global/ui/panel/horadric_cube/transmutebutton.sprite",
    "horadric-cube-close.png": "hd/global/ui/panel/closebtn_4x.sprite",
}


def load_sprite(path: Path) -> tuple[Image.Image, int]:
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
    pixels = data[SPRITE_HEADER.size:]
    # A tall sprite keeps the cell width in `height` and its true height in
    # `frame_height`, and the two can differ by a pixel either way, so the
    # payload length says which one the pixels were written with.
    image_height = next((
        candidate for candidate in (max(height, frame_height), height, frame_height)
        if byte_count == width * candidate * bytes_per_pixel
    ), None)
    if image_height is None or byte_count != len(pixels):
        raise ValueError(f"{path.name} has an inconsistent pixel payload")
    # Red-first, like every other HD UI sprite: a blue-first read swaps red and
    # blue and turns the cube's gold trim into a cold blue.
    image = Image.frombytes("RGBA", (width, image_height), pixels, "raw", "RGBA")
    if image.getbbox() is None:
        raise ValueError(f"{path.name} has no visible pixels")
    return image, frame_count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extracted data directory")
    args = parser.parse_args()

    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    for filename, sprite_name in SPRITES.items():
        image, frame_count = load_sprite(args.source / sprite_name)
        if frame_count != 1:
            raise ValueError(f"{sprite_name} is not a single-frame sprite")
        image.save(ASSET_ROOT / filename, "PNG", optimize=True)
        print(f"imported {filename} from {sprite_name} ({image.width}x{image.height})")
    for filename, sprite_name in FRAME_SPRITES.items():
        image, frame_count = load_sprite(args.source / sprite_name)
        if not frame_count or image.width % frame_count:
            raise ValueError(f"{sprite_name} holds {frame_count} frames that do not divide its width")
        image.save(ASSET_ROOT / filename, "PNG", optimize=True)
        print(f"imported {filename} from {sprite_name} ({frame_count} frames of "
              f"{image.width // frame_count}x{image.height})")

