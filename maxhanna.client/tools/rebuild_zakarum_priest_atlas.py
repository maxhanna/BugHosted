"""Rebuild the Zakarum Priest atlas with idle and death bands.

The shared sheet serves both the Zakarum Priest and The Hierophant.  The old
two-band 112x160 sheet held walk and attack only, so a standing priest held one
frame and a corpse vanished.  Its loose cells also made the runtime shrink and
re-stretch every cel, which looked soft.

This tool repacks the existing walk and attack art at its native pixels into
176x112 cells and adds two bands:

    rows 0-7    walk
    rows 8-15   attack
    rows 16-23  idle (neutral recovery poses from the attack clip)
    rows 24-31  death (the standing pose tips over and settles on the ground)

The source D2R extraction is not needed.  Re-running keeps the first two bands
and replaces the idle and death bands.
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

CLIENT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = CLIENT_ROOT / "src" / "assets" / "d2survivors" / "enemies" / "animated"
SHEET_PATH = ASSET_ROOT / "zakarum-priest.png"

OLD_CELL_WIDTH = 112
OLD_CELL_HEIGHT = 160
COLUMNS = 16
DIRECTIONS = 8
NEW_CELL_WIDTH = 176
NEW_CELL_HEIGHT = 112
# The old cell's centre maps to the new cell's centre, so every pose keeps its
# offset from the foot point.
SHIFT_X = (NEW_CELL_WIDTH - OLD_CELL_WIDTH) // 2
SHIFT_Y = NEW_CELL_HEIGHT - OLD_CELL_HEIGHT

# Attack frames 14, 15, 0, 1 and 2 stay in the neutral wind-up without the blue
# spell glow that arrives on frame 3.  Looping them forward and back gives a
# calm breathing sway.
IDLE_SOURCE_FRAMES = (14, 15, 0, 1, 2, 1, 0, 15)
DEATH_SOURCE_FRAME = 15
DEATH_ANGLES = (0, 3, 10, 22, 38, 56, 72, 84, 91, 94, 90, 90, 90, 90, 90, 90)


def source_cell(sheet: Image.Image, row: int, column: int) -> Image.Image:
    return sheet.crop((
        column * OLD_CELL_WIDTH,
        row * OLD_CELL_HEIGHT,
        (column + 1) * OLD_CELL_WIDTH,
        (row + 1) * OLD_CELL_HEIGHT,
    ))


def paste_shifted(target: Image.Image, source: Image.Image, column: int, row: int) -> None:
    target.alpha_composite(source, (column * NEW_CELL_WIDTH + SHIFT_X,
                                    row * NEW_CELL_HEIGHT + SHIFT_Y))


def death_cel(source: Image.Image, angle: float) -> Image.Image:
    """Rotate one standing cel clockwise around its feet into a new cell."""
    alpha = source.getchannel("A").point(lambda value: 255 if value > 8 else 0)
    box = alpha.getbbox()
    if not box:
        return Image.new("RGBA", (NEW_CELL_WIDTH, NEW_CELL_HEIGHT), (0, 0, 0, 0))
    pivot = ((box[0] + box[2]) / 2 + SHIFT_X, box[3] + SHIFT_Y)
    cel = Image.new("RGBA", (NEW_CELL_WIDTH, NEW_CELL_HEIGHT), (0, 0, 0, 0))
    cel.alpha_composite(source, (SHIFT_X, SHIFT_Y))
    if angle:
        cel = cel.rotate(-angle, resample=Image.BICUBIC, center=pivot)
    return cel


def main() -> int:
    if not SHEET_PATH.is_file():
        print(f"missing {SHEET_PATH}")
        return 1
    original = Image.open(SHEET_PATH).convert("RGBA")
    if original.width != COLUMNS * OLD_CELL_WIDTH or original.height < 16 * OLD_CELL_HEIGHT:
        print(f"unexpected sheet size {original.size}")
        return 1

    sheet = Image.new("RGBA", (COLUMNS * NEW_CELL_WIDTH, 32 * NEW_CELL_HEIGHT), (0, 0, 0, 0))

    # Keep the walk and attack bands at their native pixels.
    for row in range(16):
        for column in range(COLUMNS):
            paste_shifted(sheet, source_cell(original, row, column), column, row)

    # Idle band: a neutral sway from both ends of the attack wind-up.
    for direction in range(DIRECTIONS):
        for column, frame in enumerate(IDLE_SOURCE_FRAMES):
            cel = source_cell(original, 8 + direction, frame)
            paste_shifted(sheet, cel, column, 16 + direction)

    # Death band: tip over to the side and hold the settled corpse.
    for direction in range(DIRECTIONS):
        standing = source_cell(original, 8 + direction, DEATH_SOURCE_FRAME)
        for column, angle in enumerate(DEATH_ANGLES):
            sheet.alpha_composite(death_cel(standing, angle),
                                  (column * NEW_CELL_WIDTH,
                                   (24 + direction) * NEW_CELL_HEIGHT))

    palette = sheet.quantize(colors=256, method=Image.FASTOCTREE)
    palette.save(SHEET_PATH, format="PNG", optimize=True)
    print(f"{SHEET_PATH.relative_to(CLIENT_ROOT)}: {sheet.size} "
          f"cell {NEW_CELL_WIDTH}x{NEW_CELL_HEIGHT}, 32 rows "
          f"({SHEET_PATH.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
