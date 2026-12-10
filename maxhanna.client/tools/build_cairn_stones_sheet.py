"""Build the Cairn Stones' sprite sheet for the Stony Field.

Diablo II ships the Cairn Stones as objects, not as map tiles: the extract's
``global/objects/s1`` .. ``s6`` hold the five marked standing stones and the
unmarked sixth (``StoneAlpha`` .. ``StoneTheta`` in ``objects.txt``). Their
``trlitnuhth`` / ``trlitonhth`` DCCs are the game's own stone art, and this tool
crops those cels into the sheet.

Five stones carry a glyph, and the sixth, the one that stands apart, carries
none. The object art itself has no rune, so the glyph and its cyan glow are
drawn here the way the game lights a stone the hero has touched. Each stone
has two looks: unlit, and lit with its glyph burning.

Outputs:

* ``assets/d2survivors/objects/cairn-stones.png`` - six columns, two rows: the
  unlit look on the top row, the lit look under it;
* ``src/app/d2survivors/d2-cairn-stones-assets.generated.ts`` - its path, cell
  size, frame count and the stone's anchor within a cell.

Usage:
    python tools/build_cairn_stones_sheet.py
    python tools/build_cairn_stones_sheet.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
ASSET_PATH = Path("assets/d2survivors/objects/cairn-stones.png")
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-cairn-stones-assets.generated.ts"

#: The cell every stone is drawn in.
CELL_WIDTH = 128
CELL_HEIGHT = 224
#: The unlit row, then the lit row under it.
LIT_ROW = 1
STONES = 6

GLYPH_COLOUR = (126, 236, 255)
GLYPH_GLOW = (56, 168, 226)
#: The cut of a glyph on a stone that has not been touched yet.
CARVED_COLOUR = (26, 28, 24)

#: The five glyphs, each a list of strokes in a 40 x 60 box on the stone's face.
GLYPHS: tuple[tuple[tuple[tuple[int, int], tuple[int, int]], ...], ...] = (
    # A rune of three strokes: the upright and two arms.
    (((20, 4), (20, 56)), ((20, 18), (6, 34)), ((20, 18), (34, 34))),
    # A closed diamond with a bar through it.
    (((20, 4), (34, 30)), ((34, 30), (20, 56)), ((20, 56), (6, 30)),
     ((6, 30), (20, 4)), ((8, 30), (32, 30))),
    # A lightning stroke between two bars.
    (((8, 6), (32, 6)), ((32, 6), (14, 30)), ((14, 30), (32, 30)),
     ((32, 30), (8, 54)), ((8, 54), (32, 54))),
    # A cup over a cross.
    (((6, 8), (34, 8)), ((6, 8), (6, 26)), ((34, 8), (34, 26)),
     ((6, 26), (34, 26)), ((20, 26), (20, 56)), ((10, 44), (30, 44))),
    # An hourglass with a foot.
    (((8, 6), (32, 6)), ((8, 6), (32, 28)), ((32, 28), (8, 28)),
     ((8, 28), (32, 52)), ((32, 52), (8, 52)), ((20, 52), (20, 60))),
)


def load_units_palette(path: Path) -> list[tuple[int, int, int]]:
    """Read the D2 units palette as RGB; the file stores BGR triples."""
    return [(red, green, blue) for blue, green, red in dcc.load_palette(path)]


def stone_cel(path: Path, palette: list[tuple[int, int, int]]) -> Image.Image:
    """One standing stone's first frame, cropped to its visible pixels."""
    animation = dcc.parse(path.read_bytes())
    direction = animation["dirs"][0]
    frame = direction["frames"][0]
    xmin, ymin, _, _ = direction["box"]
    canvas = Image.new("RGBA", (direction["box"][2], direction["box"][3]), (0, 0, 0, 0))
    canvas.alpha_composite(
        dcc.frame_image(direction["bitmaps"][0], frame["width"], frame["height"], palette),
        (frame["xmin"] - xmin, frame["ymin"] - ymin),
    )
    # Keep only this frame, but inside the direction canvas so the offsets hold.
    mask = Image.new("L", canvas.size, 0)
    mask.paste(255, (frame["xmin"] - xmin, frame["ymin"] - ymin,
                     frame["xmin"] - xmin + frame["width"], frame["ymin"] - ymin + frame["height"]))
    canvas.putalpha(Image.composite(canvas.getchannel("A"), Image.new("L", canvas.size, 0), mask))
    box = canvas.getbbox()
    if not box:
        raise SystemExit(f"{path} is empty")
    return canvas.crop(box)


def draw_glyph(
    cell: Image.Image,
    stone: Image.Image,
    origin: tuple[int, int],
    glyph: tuple[tuple[tuple[int, int], tuple[int, int]], ...],
    lit: bool,
) -> None:
    """Cut one glyph into the stone's face, and light it once the stone burns."""
    # The glyph is sized to the stone's own face, so it reads as carved into
    # this stone and never spills past its silhouette.
    box_width = max(12, round(stone.width * 0.55))
    scale = box_width / 40
    box_height = round(60 * scale)
    left = origin[0] + (stone.width - box_width) // 2
    top = origin[1] + round(stone.height * 0.18)
    mask = Image.new("L", cell.size, 0)
    mask.paste(stone.getchannel("A"), origin)

    def strokes(layer: Image.Image, colour: tuple[int, int, int], width: int) -> None:
        draw = ImageDraw.Draw(layer)
        for start, end in glyph:
            draw.line(
                (left + round(start[0] * scale), top + round(start[1] * scale),
                 left + round(end[0] * scale), top + round(end[1] * scale)),
                fill=colour + (255,),
                width=max(2, round(width * scale)),
            )
        layer.putalpha(Image.composite(layer.getchannel("A"), Image.new("L", cell.size, 0), mask))

    if not lit:
        # The glyph is carved whether the stone burns or not: a dark cut in the
        # granite, so a hero can read which stone is which before touching it.
        carved = Image.new("RGBA", cell.size, (0, 0, 0, 0))
        strokes(carved, CARVED_COLOUR, 2)
        cell.alpha_composite(carved)
        return
    glow = Image.new("RGBA", cell.size, (0, 0, 0, 0))
    sharp = Image.new("RGBA", cell.size, (0, 0, 0, 0))
    strokes(glow, GLYPH_GLOW, 5)
    strokes(sharp, GLYPH_COLOUR, 2)
    cell.alpha_composite(glow.filter(ImageFilter.GaussianBlur(5)))
    cell.alpha_composite(glow.filter(ImageFilter.GaussianBlur(2)))
    cell.alpha_composite(sharp)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="the D2R extract's data folder")
    args = parser.parse_args()
    palette = load_units_palette(args.source / "global" / "palette" / "units" / "pal.dat")

    sheet = Image.new("RGBA", (CELL_WIDTH * STONES, CELL_HEIGHT * 2), (0, 0, 0, 0))
    for index in range(STONES):
        number = index + 1
        folder = args.source / "global" / "objects" / f"s{number}" / "tr"
        unlit_stone = stone_cel(folder / f"s{number}trlitnuhth.dcc", palette)
        lit_stone = stone_cel(folder / f"s{number}trlitonhth.dcc", palette)
        if unlit_stone.width > CELL_WIDTH or unlit_stone.height > CELL_HEIGHT:
            raise SystemExit(f"s{number} is larger than its cell: {unlit_stone.size}")
        glyph = GLYPHS[index] if index < len(GLYPHS) else None
        unlit_origin = ((CELL_WIDTH - unlit_stone.width) // 2, CELL_HEIGHT - unlit_stone.height)

        unlit = Image.new("RGBA", (CELL_WIDTH, CELL_HEIGHT), (0, 0, 0, 0))
        unlit.alpha_composite(unlit_stone, unlit_origin)
        if glyph:
            draw_glyph(unlit, unlit_stone, unlit_origin, glyph, False)
        sheet.alpha_composite(unlit, (index * CELL_WIDTH, 0))

        lit_origin = ((CELL_WIDTH - lit_stone.width) // 2, CELL_HEIGHT - lit_stone.height)
        lit = Image.new("RGBA", (CELL_WIDTH, CELL_HEIGHT), (0, 0, 0, 0))
        # The stone takes the colour of its own light once it burns.
        tinted = Image.blend(lit_stone, Image.new("RGBA", lit_stone.size, (70, 150, 210, 255)), 0.16)
        tinted.putalpha(lit_stone.getchannel("A"))
        lit.alpha_composite(tinted, lit_origin)
        if glyph:
            draw_glyph(lit, tinted, lit_origin, glyph, True)
        sheet.alpha_composite(lit, (index * CELL_WIDTH, CELL_HEIGHT))

    output = PROJECT_ROOT / "src" / ASSET_PATH
    output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output, "PNG", optimize=True)

    lines = [
        "// Generated by tools/build_cairn_stones_sheet.py. Do not edit by hand.",
        "// The Cairn Stones of the Stony Field: five marked stones and the unmarked",
        "// sixth, each unlit on the top row and lit with its glyph burning below.",
        "",
        "export const D2_CAIRN_STONES_ART = {",
        f'  path: "{ASSET_PATH.as_posix()}",',
        f"  frameWidth: {CELL_WIDTH},",
        f"  frameHeight: {CELL_HEIGHT},",
        f"  stones: {STONES},",
        f"  litRow: {LIT_ROW},",
        f"  anchorX: {CELL_WIDTH // 2},",
        f"  anchorY: {CELL_HEIGHT},",
        "} as const;",
        "",
    ]
    GENERATED.write_text("\n".join(lines), encoding="utf-8")
    print(f"cairn stones: {STONES} stones, 2 looks each, {CELL_WIDTH}x{CELL_HEIGHT} cells"
          f" -> {ASSET_PATH.as_posix()} ({sheet.width}x{sheet.height})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
