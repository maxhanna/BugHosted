"""Import the Arcane Sanctuary's glowing runes and its gold floor glyph.

The Summoner's platform in the original game is dressed with two things this
project's map does not paint: the gold rune star on the floor, and the glowing
blue runes that hang in the arches around it.

* The runes are the game's own ``ArcaneRune1..7`` objects (``objects.txt``
  tokens ``7a``..``7g``).  Each ships one lit, twenty frame loop, so the sheet
  is seven columns of twenty frames and the glow flickers in place.
* The gold star is not an object: it is a 3x3 block of floor tiles from
  ``sanctuary.dt1``, laid by the Summoner's own preset (``summe.ds1``).  The
  tool reads that preset, takes the cells whose floor tile is one of the
  glyph's own, and composes them into one picture.

Usage:
    python tools/import_d2r_arcane_platform_art.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

import render_d2r_tristram as tristram

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "objects"
GENERATED_TS = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-arcane-platform-assets.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

TILESET = "global/tiles/act2/arcane/sanctuary.dt1"
PRESET = "global/tiles/act2/arcane/summe.ds1"
RUNE_CODES = ("7a", "7b", "7c", "7d", "7e", "7f", "7g")
RUNE_CELL = 96
RUNE_FRAME_SECONDS = 0.08
TILE_WIDTH = tristram.TILE_WIDTH
TILE_HEIGHT = tristram.TILE_HEIGHT


def build_runes(source: Path, palette: list[tuple[int, int, int]]) -> tuple[Image.Image, int]:
    """Seven runes across, one frame a row: the lit loop of each, in step."""
    frames: list[list[Image.Image]] = []
    for code in RUNE_CODES:
        path = source / "global" / "objects" / code / "tr" / f"{code}trlitnuhth.dcc"
        if not path.is_file():
            raise SystemExit(f"The D2R extraction has no lit Arcane Rune {code} ({path.name})")
        animation = tristram.d2r_dcc.parse(path.read_bytes())
        direction = animation["dirs"][0]
        frames.append([
            tristram.d2r_dcc.frame_image(bitmap, frame["width"], frame["height"], palette)
            for frame, bitmap in zip(direction["frames"], direction["bitmaps"])
        ])
    rows = max(len(column) for column in frames)
    sheet = Image.new("RGBA", (RUNE_CELL * len(frames), RUNE_CELL * rows), (0, 0, 0, 0))
    for column, images in enumerate(frames):
        for row, image in enumerate(images):
            x = column * RUNE_CELL + (RUNE_CELL - image.width) // 2
            y = row * RUNE_CELL + (RUNE_CELL - image.height) // 2
            sheet.alpha_composite(image, (x, y))
    return sheet, rows


def build_glyph(source: Path, palette: list[tuple[int, int, int, int]]) -> Image.Image:
    """The gold star the Summoner's preset lays on its platform floor."""
    tiles = tristram.read_dt1(source / TILESET)
    catalogue = {(tile.orientation, tile.main, tile.sub): tile for tile in tiles}
    scene = tristram.read_scene(source / PRESET)
    cells: list[tuple[int, int, int, int]] = []
    for layer in scene.layers:
        if layer.kind != "floor":
            continue
        for index, cell in enumerate(layer.cells):
            if cell & 0x80000000 or cell & 0xFF == 0:
                continue
            orientation, main, sub = tristram.cell_key(cell, 0)
            # The glyph is the preset's own rune block: four floor tiles of the
            # rune family (subs 1..4) laid as one diamond.  The stairs are the
            # main-1 floor tiles and are not part of it.
            if main == 0 and 1 <= sub <= 4:
                cells.append((index % scene.width, index // scene.width, main, sub))
    if not cells:
        raise SystemExit("The Summoner's preset has no rune floor block")
    left = min((column - row) * TILE_WIDTH // 2 for column, row, _, _ in cells)
    top = min((column + row) * TILE_HEIGHT // 2 for column, row, _, _ in cells)
    right = max((column - row) * TILE_WIDTH // 2 for column, row, _, _ in cells) + TILE_WIDTH
    bottom = max((column + row) * TILE_HEIGHT // 2 for column, row, _, _ in cells) + TILE_HEIGHT
    image = Image.new("RGBA", (right - left, bottom - top), (0, 0, 0, 0))
    for column, row, main, sub in cells:
        tile = catalogue.get((0, main, sub))
        if not tile or not tile.blocks:
            continue
        x = (column - row) * TILE_WIDTH // 2 - left
        y = (column + row) * TILE_HEIGHT // 2 - top
        tristram.draw_tile(image, tile, x, y, palette, 0)
    box = image.getbbox()
    return image.crop(box) if box else image


def main(argv: list[str]) -> int:
    source = Path(argv[1]) if len(argv) > 1 else DEFAULT_SOURCE
    if not source.is_dir():
        raise SystemExit(f"The D2R extraction is not at {source}")
    act_palette = tristram.load_palette(source / "global" / "palette" / "act2" / "pal.dat")
    object_palette = tristram.load_object_palette(source, act_palette)

    runes, rows = build_runes(source, object_palette)
    runes.save(ASSET_ROOT / "arcane-runes.png", optimize=True)
    glyph = build_glyph(source, act_palette)
    glyph.save(ASSET_ROOT / "arcane-glyph.png", optimize=True)
    print(f"arcane runes {runes.width}x{runes.height} ({len(RUNE_CODES)} runes, {rows} frames)")
    print(f"arcane glyph {glyph.width}x{glyph.height}")

    GENERATED_TS.write_text(
        "// Generated by tools/import_d2r_arcane_platform_art.py. Do not edit by hand.\n"
        "// The Arcane Sanctuary's own dressing: the glowing runes that hang in the\n"
        "// Summoner's arches (objects.txt tokens 7a..7g, one lit loop each) and the\n"
        "// gold rune star the Summoner's preset lays on the platform floor.\n"
        "\n"
        "export const D2_ARCANE_PLATFORM_ART = {\n"
        "  runes: {\n"
        '    path: "assets/d2survivors/objects/arcane-runes.png",\n'
        f"    cell: {RUNE_CELL},\n"
        f"    columns: {len(RUNE_CODES)},\n"
        f"    rows: {rows},\n"
        f"    frameSeconds: {RUNE_FRAME_SECONDS},\n"
        "  },\n"
        "  glyph: {\n"
        '    path: "assets/d2survivors/objects/arcane-glyph.png",\n'
        f"    width: {glyph.width},\n"
        f"    height: {glyph.height},\n"
        "  },\n"
        "} as const;\n",
        encoding="utf-8",
    )
    print("wrote", GENERATED_TS)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
