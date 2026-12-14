"""Build the life- and mana-leech glow sheets from the D2R overlay extraction.

Diablo II draws a short overlay around the hero when a blow steals life or mana:
``overlay.txt`` rows ``vampiresteal`` (VampiricHitHealth) and ``stealmana``
(VampiricHitMana). Both are one-direction DCCs, play once at 16 frames a second,
and use additive blending (Trans 3). Their palette entries are very dark because
the game adds them over the scene, so this importer scales each animation's
brightest pixel to full brightness before it bakes the sheet.

The runtime anchors the character's feet to ``originX`` / ``originY`` inside the
shared crop, then plays the strip once when a hit leeches.

Usage:
    python tools/import_d2r_leech_glows.py
    python tools/import_d2r_leech_glows.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "effects" / "leech"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-leech-glow.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

# D2's overlay.txt plays these at 16 frames a second.
FRAME_RATE = 16

# An additive overlay is a full rectangle of near-black with the glow laid on
# it: the game adds the rectangle and nobody sees it. A sheet drawn plainly
# shows it as a grey slab, so the empty ground is keyed out of the sheet. The
# ground is grey (equal channels) and dark, and every glow pixel is tinted, so
# the two are told apart by their colour spread.
BLACK_PEAK = 32
BLACK_SPREAD = 6

# key, overlay filename, output slug.
OVERLAYS = (
    ("life", "global/overlays/vampirichithealth.dcc", "leech-life"),
    ("mana", "global/overlays/vampirichitmana.dcc", "leech-mana"),
)


def brighten(image: Image.Image) -> None:
    """Scale the animation's brightest pixel to 255.

    The DCC palette is written for additive blending, so a direct render is
    almost black. Scaling keeps the red and blue tints and makes the glow show
    over the game's lit ground.
    """
    pixels = image.load()
    peak = 0
    for y in range(image.height):
        for x in range(image.width):
            red, green, blue, alpha = pixels[x, y]
            if alpha:
                peak = max(peak, red, green, blue)
    if peak <= 0:
        return
    gain = 255 / peak
    for y in range(image.height):
        for x in range(image.width):
            red, green, blue, alpha = pixels[x, y]
            if not alpha:
                continue
            pixels[x, y] = (
                min(255, round(red * gain)),
                min(255, round(green * gain)),
                min(255, round(blue * gain)),
                alpha,
            )


def key_black(image: Image.Image) -> None:
    """Makes the overlay's near-black ground transparent.

    The DCC fills its whole rectangle, so the sheet carried a slab of dark grey
    around the glow. Those pixels are grey and barely lit; the glow itself is
    always tinted red or blue. Keying the ground leaves the glow alone.
    """
    pixels = image.load()
    for y in range(image.height):
        for x in range(image.width):
            red, green, blue, alpha = pixels[x, y]
            if not alpha:
                continue
            peak = max(red, green, blue)
            if peak <= BLACK_PEAK and peak - min(red, green, blue) <= BLACK_SPREAD:
                pixels[x, y] = (0, 0, 0, 0)


def build_overlay(source: Path, relative: str, slug: str,
                  palette: list[tuple[int, int, int]]) -> dict:
    animation = dcc.parse((source / relative).read_bytes())
    direction = animation["dirs"][0]
    frames = direction["frames"]
    bitmaps = direction["bitmaps"]
    if not frames:
        raise ValueError(f"{relative}: no frames")

    left = min(frame["xmin"] for frame in frames)
    right = max(frame["xmin"] + frame["width"] for frame in frames)
    top = min(frame["ymin"] for frame in frames)
    bottom = max(frame["ymin"] + frame["height"] for frame in frames)
    cell_width = right - left
    cell_height = bottom - top

    sheet = Image.new("RGBA", (cell_width * len(frames), cell_height), (0, 0, 0, 0))
    for index, (frame, bitmap) in enumerate(zip(frames, bitmaps)):
        cel = dcc.frame_image(bitmap, frame["width"], frame["height"], palette)
        sheet.alpha_composite(
            cel,
            (index * cell_width + frame["xmin"] - left, frame["ymin"] - top),
        )
    brighten(sheet)
    key_black(sheet)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    sheet.save(OUTPUT_DIR / f"{slug}.png", optimize=True)
    print(f"{slug:12} {sheet.width:4}x{sheet.height:<4} {len(frames):2} frames, "
          f"cell {cell_width}x{cell_height}")
    return {
        "path": f"assets/d2survivors/effects/leech/{slug}.png",
        "columns": len(frames),
        "frameRate": FRAME_RATE,
        "cellWidth": cell_width,
        "cellHeight": cell_height,
        "originX": -left,
        "originY": -top,
    }


def write_metadata(records: dict[str, dict]) -> None:
    lines = [
        "/* Generated by tools/import_d2r_leech_glows.py. Do not edit by hand. */",
        "",
        "export interface D2LeechGlowArt {",
        "  path: string;",
        "  columns: number;",
        "  frameRate: number;",
        "  cellWidth: number;",
        "  cellHeight: number;",
        "  /** Pixels from the left of the shared crop to the character's feet. */",
        "  originX: number;",
        "  /** Pixels from the top of the shared crop to the character's feet. */",
        "  originY: number;",
        "}",
        "",
        "export const D2_LEECH_GLOW_ART: Record<\"life\" | \"mana\", D2LeechGlowArt> = {",
    ]
    for key in ("life", "mana"):
        record = records[key]
        lines.append(
            f"  {key}: {{ path: {json.dumps(record['path'])}, columns: {record['columns']}, "
            f"frameRate: {record['frameRate']}, cellWidth: {record['cellWidth']}, "
            f"cellHeight: {record['cellHeight']}, originX: {record['originX']}, "
            f"originY: {record['originY']} }},"
        )
    lines.append("};")
    lines.append("")
    METADATA.parent.mkdir(parents=True, exist_ok=True)
    METADATA.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")


def build(source: Path) -> None:
    # units/pal.dat stores BGR triples.
    palette = [(red, green, blue) for blue, green, red in
               dcc.load_palette(source / "global" / "palette" / "units" / "pal.dat")]
    records = {}
    for key, relative, slug in OVERLAYS:
        records[key] = build_overlay(source, relative, slug, palette)
    write_metadata(records)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args(argv)
    if not (args.source / "global" / "overlays").is_dir():
        print(f"missing overlay extraction: {args.source / 'global' / 'overlays'}")
        return 1
    build(args.source)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
