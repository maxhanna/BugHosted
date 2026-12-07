"""Build Coldworm the Burrower's atlas from her own `MQ` monster clips.

Coldworm is the only monster in Diablo II that uses the Maggot Queen's (`MQ`)
model: a gargantuan, queen-like maggot half buried in the sand.  She never
walks and never swings, so her animations are the three the lair needs:

    rows 0-7    neutral   `nu`  (21 cels)   breathing in place
    rows 8-15   special 1 `s1`  (31 cels)   rearing and spawning maggots
    rows 16-23  death     `dd`  (1 cel)     the body spilled open

Unlike the other monsters the Queen's DCCs carry a single facing, which is
exactly right: she is rooted in her chamber, so all eight direction rows hold
the one drawing.  Frames keep the offset they have in the DCC direction box, so
the body stays planted while it breathes, rears and dies.

Usage:
    python tools/import_d2_coldworm_animations.py [--preview]
"""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "enemies" / "animated" / "coldworm.png"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

DIRECTIONS = 8
#: Wide and low, because the queen spreads out sideways into the sand.
CELL_OUT = (240, 144)
COLUMNS = 31
#: (sequence, band row block) in sheet order.
BANDS = (("nu", 0), ("s1", 1), ("dd", 2))


def clip_path(source: Path, sequence: str) -> Path:
    return source / "global" / "monsters" / "mq" / "tr" / f"mqtrlit{sequence}hth.dcc"


def frame_canvas(animation: dict, frame_index: int, box: tuple[int, int, int, int]) -> Image.Image:
    """One cel inside the shared direction box, anchored where the DCC puts it."""
    direction = animation["dirs"][0]
    xmin, ymin, _, _ = direction["box"]
    frame = direction["frames"][frame_index]
    canvas = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), (0, 0, 0, 0))
    canvas.alpha_composite(
        dcc.frame_image(direction["bitmaps"][frame_index], frame["width"], frame["height"], PALETTE),
        (frame["xmin"] - box[0], frame["ymin"] - box[1]),
    )
    return canvas


def fit_into(canvas: Image.Image, size: tuple[int, int]) -> Image.Image:
    scale = min(size[0] / canvas.width, size[1] / canvas.height)
    target = (max(1, round(canvas.width * scale)), max(1, round(canvas.height * scale)))
    return canvas.resize(target, Image.LANCZOS if scale < 1 else Image.NEAREST)


PALETTE: list[tuple[int, int, int]] = []


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extracted data directory")
    parser.add_argument("--preview", action="store_true", help="also write the first facing as a contact sheet")
    args = parser.parse_args()

    global PALETTE
    # `units/pal.dat` stores its triples BGR; read straight in, the queen comes
    # out cold blue instead of the rust-brown matriarch the game draws.
    PALETTE = [(blue, green, red) for red, green, blue in
               dcc.load_palette(args.source / "global" / "palette" / "units" / "pal.dat")]

    animations = {sequence: dcc.parse(clip_path(args.source, sequence).read_bytes()) for sequence, _ in BANDS}
    boxes = [animations[sequence]["dirs"][0]["box"] for sequence, _ in BANDS]
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes),
           max(b[2] for b in boxes), max(b[3] for b in boxes))

    sheet = Image.new("RGBA", (COLUMNS * CELL_OUT[0], len(BANDS) * DIRECTIONS * CELL_OUT[1]), (0, 0, 0, 0))
    counts = {}
    for sequence, band in BANDS:
        animation = animations[sequence]
        frames = animation["frames_per_dir"]
        counts[sequence] = frames
        for direction in range(DIRECTIONS):
            row = band * DIRECTIONS + direction
            for column in range(COLUMNS):
                cel = fit_into(frame_canvas(animation, column % frames, box), CELL_OUT)
                left = column * CELL_OUT[0] + (CELL_OUT[0] - cel.width) // 2
                top = row * CELL_OUT[1] + (CELL_OUT[1] - cel.height) // 2
                sheet.alpha_composite(cel, (left, top))

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUTPUT, optimize=True)
    print(f"{OUTPUT.name}: {sheet.width}x{sheet.height} cell {CELL_OUT[0]}x{CELL_OUT[1]} "
          f"neutral {counts['nu']}f special {counts['s1']}f death {counts['dd']}f")

    if args.preview:
        width, height = CELL_OUT
        contact = Image.new("RGBA", (6 * width, len(BANDS) * height), (18, 16, 12, 255))
        for band, (sequence, _) in enumerate(BANDS):
            for column in range(6):
                frame = min(counts[sequence] - 1, round(column * (counts[sequence] - 1) / 5))
                cel = fit_into(frame_canvas(animations[sequence], frame, box), CELL_OUT)
                contact.alpha_composite(cel, (column * width, band * height))
        preview = PROJECT_ROOT / "probe" / "coldworm-preview.png"
        preview.parent.mkdir(parents=True, exist_ok=True)
        contact.convert("RGB").save(preview)
        print(f"preview {preview}")


if __name__ == "__main__":
    main()
