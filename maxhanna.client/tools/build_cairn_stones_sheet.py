"""Build the Cairn Stones' sprite sheet for the Stony Field.

Diablo II paints the Cairn Stones as map objects, not as sprites, and the
extract carries no cel of them: the ring's stones are stamped into the field's
own tileset. So the stone itself comes from the one standing-stone picture in
``objects/cairn-stone-source.jpg``, and the sheet is built from it here.

Five stones carry a glyph, and the sixth, the one that stands apart, carries
none. Each stone has two looks: unlit, and lit with its glyph burning cyan the
way the game lights a stone the hero has touched.

Outputs:

* ``assets/d2survivors/objects/cairn-stones.png`` - six columns, two rows: the
  unlit look on the top row, the lit look under it;
* ``src/app/d2survivors/d2-cairn-stones-assets.generated.ts`` - its path, cell
  size, frame count and the stone's anchor within a cell.

Usage:
    python tools/build_cairn_stones_sheet.py
"""

from __future__ import annotations

from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SOURCE = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "objects" / "cairn-stone-source.jpg"
ASSET_PATH = Path("assets/d2survivors/objects/cairn-stones.png")
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-cairn-stones-assets.generated.ts"

#: The cell every stone is drawn in, and the stone's own height inside it.
CELL_WIDTH = 128
CELL_HEIGHT = 224
STONE_HEIGHT = 186
STONE_WIDTH = 132
#: The field's own art is painted dark; the stone is brought down to it.
STONE_BRIGHTNESS = 0.62
STONE_SATURATION = 0.82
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


def key_out_magenta(image: Image.Image) -> Image.Image:
    """Remove the chroma-key background, and the shadow it was cast on."""
    image = image.convert("RGBA")
    pixels = image.load()
    width, height = image.size

    def magenta(x: int, y: int) -> bool:
        red, green, blue, _ = pixels[x, y]
        return red > 90 and blue > 90 and green < min(red, blue) * 0.72

    outside = bytearray(width * height)
    queue: deque[tuple[int, int]] = deque()
    for x in range(width):
        for y in (0, height - 1):
            if magenta(x, y) and not outside[y * width + x]:
                outside[y * width + x] = 1
                queue.append((x, y))
    for y in range(height):
        for x in (0, width - 1):
            if magenta(x, y) and not outside[y * width + x]:
                outside[y * width + x] = 1
                queue.append((x, y))
    while queue:
        x, y = queue.popleft()
        for next_x, next_y in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if not (0 <= next_x < width and 0 <= next_y < height):
                continue
            index = next_y * width + next_x
            if outside[index] or not magenta(next_x, next_y):
                continue
            outside[index] = 1
            queue.append((next_x, next_y))

    for index in range(width * height):
        if outside[index]:
            pixels[index % width, index // width] = (0, 0, 0, 0)
    return image


def fit_stone(image: Image.Image) -> Image.Image:
    """The stone alone, scaled to the cell and standing on the cell's floor."""
    box = image.getbbox()
    if not box:
        raise SystemExit("the source picture is empty after keying")
    stone = image.crop(box)
    scale = min(STONE_WIDTH / stone.width, STONE_HEIGHT / stone.height)
    size = (max(1, round(stone.width * scale)), max(1, round(stone.height * scale)))
    stone = stone.resize(size, Image.LANCZOS)
    stone = ImageEnhance.Brightness(stone).enhance(STONE_BRIGHTNESS)
    stone = ImageEnhance.Color(stone).enhance(STONE_SATURATION)
    stone.putalpha(stone.getchannel("A"))
    return stone


def draw_glyph(
    cell: Image.Image,
    glyph: tuple[tuple[tuple[int, int], tuple[int, int]], ...],
    lit: bool,
) -> None:
    """Cut one glyph into the stone's face, and light it once the stone burns."""
    left = (cell.width - 40) // 2
    top = round(cell.height * 0.26)
    if not lit:
        # The glyph is carved whether the stone burns or not: a dark cut in the
        # granite, so a hero can read which stone is which before touching it.
        carved = Image.new("RGBA", cell.size, (0, 0, 0, 0))
        draw = ImageDraw.Draw(carved)
        for start, end in glyph:
            draw.line(
                (left + start[0], top + start[1], left + end[0], top + end[1]),
                fill=CARVED_COLOUR + (255,),
                width=2,
            )
        cell.alpha_composite(carved)
        return
    glow = Image.new("RGBA", cell.size, (0, 0, 0, 0))
    sharp = Image.new("RGBA", cell.size, (0, 0, 0, 0))
    for layer, colour, width in ((glow, GLYPH_GLOW, 5), (sharp, GLYPH_COLOUR, 2)):
        draw = ImageDraw.Draw(layer)
        for start, end in glyph:
            draw.line(
                (left + start[0], top + start[1], left + end[0], top + end[1]),
                fill=colour + (255,),
                width=width,
            )
    cell.alpha_composite(glow.filter(ImageFilter.GaussianBlur(5)))
    cell.alpha_composite(glow.filter(ImageFilter.GaussianBlur(2)))
    cell.alpha_composite(sharp)


def main() -> int:
    stone = fit_stone(key_out_magenta(Image.open(SOURCE)))
    sheet = Image.new("RGBA", (CELL_WIDTH * STONES, CELL_HEIGHT * 2), (0, 0, 0, 0))
    for column in range(STONES):
        glyph = GLYPHS[column] if column < len(GLYPHS) else None
        unlit = Image.new("RGBA", (CELL_WIDTH, CELL_HEIGHT), (0, 0, 0, 0))
        unlit.alpha_composite(stone, ((CELL_WIDTH - stone.width) // 2, CELL_HEIGHT - stone.height))
        if glyph:
            draw_glyph(unlit, glyph, False)
        sheet.alpha_composite(unlit, (column * CELL_WIDTH, 0))
        lit = Image.new("RGBA", (CELL_WIDTH, CELL_HEIGHT), (0, 0, 0, 0))
        # The stone takes the colour of its own light once it burns.
        tinted = Image.blend(stone, Image.new("RGBA", stone.size, (70, 150, 210, 255)), 0.16)
        tinted.putalpha(stone.getchannel("A"))
        lit.alpha_composite(tinted, ((CELL_WIDTH - stone.width) // 2, CELL_HEIGHT - stone.height))
        if glyph:
            draw_glyph(lit, glyph, True)
        sheet.alpha_composite(lit, (column * CELL_WIDTH, CELL_HEIGHT))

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
