"""Export the game's own stairway down into the Jail as a sprite.

The Jail's doorways are not arches: the map paints a stair dropping away below
a barred grate, the way the Barracks' stair down to Jail Level 1 does. This
reads that tile out of the Barracks tileset's ``exitdn.dt1`` - the open shaft
and the grate over it - and writes it as one transparent sprite, so a floor
that has no stair of its own can stand the game's stair on it.

Usage:
    python tools/import_d2_jail_stairs.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import render_d2r_tristram as tristram  # noqa: E402
from build_d2_worlds import DEFAULT_SOURCE, load_palette  # noqa: E402

PROJECT = Path(__file__).resolve().parent.parent
OUTPUT = PROJECT / "src" / "assets" / "d2survivors" / "objects" / "jail-stairs.png"
SOURCE_TILE = DEFAULT_SOURCE / "global" / "tiles" / "act1" / "barracks" / "exitdn.dt1"
#: The open shaft first, then the grate that hangs over its near half.
STAIR_TILE = 7
GRATE_TILE = 3
ACT = 1


def main() -> None:
    palette = load_palette(DEFAULT_SOURCE, ACT)
    tiles = tristram.read_dt1(SOURCE_TILE)
    if len(tiles) <= max(STAIR_TILE, GRATE_TILE):
        raise SystemExit(f"{SOURCE_TILE.name} holds {len(tiles)} tiles")
    stair = tiles[STAIR_TILE]
    grate = tiles[GRATE_TILE]
    width = max(stair.width, grate.width, 160)
    height = max(stair.height, grate.height, 128)
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    for tile in (stair, grate):
        tristram.draw_tile(image, tile, 0, 0, palette)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    image.save(OUTPUT)
    print(f"{OUTPUT.relative_to(PROJECT)}: {image.width}x{image.height}")


if __name__ == "__main__":
    main()
