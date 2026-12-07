"""Import the Diablo II: Resurrected quest-log panel art.

D2R draws the quest log (the book a player opens with Q) on one large panel
sprite, with a tab sprite for the act the book is open on, and a strip of six
little icons the HUD uses for quest kinds. They ship as uncompressed red-first
RGBA sprites, like the Horadric Cube art.

Outputs:

* `assets/d2survivors/items/questlog-bg.webp` (the panel the book is drawn on;
  WebP because the painted stone of the PNG runs past four megabytes)
* `assets/d2survivors/items/questlog-icon-0..5.png` (the six quest seals, 72x72)

Usage:
    python tools/import_d2r_quest_log.py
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

#: The panel sprite and the file it is written to.
PANEL_SPRITE = "hd/global/ui/controller/panel/questlog/v2/questlogbg.sprite"
PANEL_OUTPUT = "questlog-bg.webp"

#: The HUD sheet is six 72px quest seals side by side, one per quest kind.
QUEST_ICON_SHEET = "hd/global/ui/panel/hud_02/questlog.sprite"
QUEST_ICON_SIZE = 72
QUEST_ICON_COUNT = 6


def load_sprite(path: Path) -> Image.Image:
    """One D2R UI sprite: the row count comes from the payload's own length."""
    data = path.read_bytes()
    if len(data) < SPRITE_HEADER.size:
        raise ValueError(f"{path.name} is too short for a D2R sprite")
    (
        magic, pixel_format, _height, width, _frame_height, _reserved0,
        _frame_count, _reserved1, _reserved2, byte_count, bytes_per_pixel,
    ) = SPRITE_HEADER.unpack_from(data)
    if magic != b"SpA1":
        raise ValueError(f"{path.name} has unexpected sprite magic {magic!r}")
    if pixel_format != 31 or bytes_per_pixel != 4:
        raise ValueError(f"{path.name} is not an uncompressed 32-bit sprite")
    pixels = data[SPRITE_HEADER.size:]
    rows = len(pixels) // (width * bytes_per_pixel)
    if byte_count != len(pixels) or byte_count != width * rows * bytes_per_pixel:
        raise ValueError(f"{path.name} has an inconsistent pixel payload")
    # Red-first, like every other HD UI sprite.
    image = Image.frombytes("RGBA", (width, rows), pixels, "raw", "RGBA")
    if image.getbbox() is None:
        raise ValueError(f"{path.name} has no visible pixels")
    return image


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extracted data directory")
    args = parser.parse_args()

    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    panel = load_sprite(args.source / PANEL_SPRITE)
    panel.save(ASSET_ROOT / PANEL_OUTPUT, "WEBP", quality=88, method=6)
    print(f"imported {PANEL_OUTPUT} from {PANEL_SPRITE} ({panel.width}x{panel.height})")

    seals = load_sprite(args.source / QUEST_ICON_SHEET)
    if seals.height != QUEST_ICON_SIZE or seals.width < QUEST_ICON_SIZE * QUEST_ICON_COUNT:
        raise ValueError(f"{QUEST_ICON_SHEET} is not a strip of {QUEST_ICON_COUNT} seals")
    for index in range(QUEST_ICON_COUNT):
        seal = seals.crop((index * QUEST_ICON_SIZE, 0,
                           (index + 1) * QUEST_ICON_SIZE, QUEST_ICON_SIZE))
        seal.save(ASSET_ROOT / f"questlog-icon-{index}.png", "PNG", optimize=True)
    print(f"imported {QUEST_ICON_COUNT} quest seals from {QUEST_ICON_SHEET}")


if __name__ == "__main__":
    main()
