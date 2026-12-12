"""Build the single shrine sprite sheet from the shipped Diablo II: Resurrected art.

Every act of Diablo II dresses its shrines as its own object: the Forest Altar
in the Act I woods, the desert shrines across Act II, the inner-hell shrine of
Kurast, the Shrine Altar of the hells and the deer shrine of the expansion.
The extract keeps those object layers as DCC animations under
``global/objects/<token>/tr``; this tool reads the unlit stone and the lit
flame loop from each one, and lays them out in one sheet.

Layout: five columns, one per act. The top row holds the spent, unlit stone.
The rows under it hold ``LIT_FRAMES`` frames of the lit flame loop, in play
order. Every frame of an act is cut with the same box, so the stone neither
jumps nor changes size while the flame plays.

Outputs:

* ``assets/d2survivors/objects/shrines.png``
* ``src/app/d2survivors/d2-shrine-assets.generated.ts``

Usage:
    python tools/build_shrines_sheet.py
    python tools/build_shrines_sheet.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
ASSET_PATH = Path("assets/d2survivors/objects/shrines.png")
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-shrine-assets.generated.ts"

CELL_WIDTH = 160
CELL_HEIGHT = 256
UNLIT_ROW = 0
LIT_ROW_START = 1
#: Frames of the lit loop kept per act: enough for a moving flame, few enough
#: to keep the sheet small.
LIT_FRAMES = 8
#: Milliseconds a lit frame holds before the next one shows.
LIT_FRAME_MS = 90

#: Act -> the object token whose art dresses that act's shrines.
ACT_TOKENS = {
    1: "af",
    2: "zd",
    3: "iv",
    4: "sh",
    5: "sf",
}

#: Lit look DCC suffixes, best first. The last one carries the full flame loop;
#: an act that lacks it falls back to the static lit look.
LIT_SUFFIXES = ("litophth", "litonhth")


def load_units_palette(path: Path) -> list[tuple[int, int, int]]:
    """Read the D2 units palette as RGB; the file stores BGR triples."""
    return [(red, green, blue) for blue, green, red in dcc.load_palette(path)]


def object_frames(path: Path, palette: list[tuple[int, int, int]]) -> list[Image.Image]:
    """Every frame of an object DCC's first direction, each on the direction canvas."""
    animation = dcc.parse(path.read_bytes())
    direction = animation["dirs"][0]
    xmin, ymin, _, _ = direction["box"]
    frames: list[Image.Image] = []
    for frame, bitmap in zip(direction["frames"], direction["bitmaps"]):
        canvas = Image.new("RGBA", (direction["box"][2], direction["box"][3]), (0, 0, 0, 0))
        canvas.alpha_composite(
            dcc.frame_image(bitmap, frame["width"], frame["height"], palette),
            (frame["xmin"] - xmin, frame["ymin"] - ymin),
        )
        frames.append(canvas)
    return frames


def union_box(frames: list[Image.Image]) -> tuple[int, int, int, int]:
    """One visible box that holds every frame, so the frames never move apart."""
    box: tuple[int, int, int, int] | None = None
    for frame in frames:
        part = frame.getbbox()
        if not part:
            continue
        box = part if box is None else (
            min(box[0], part[0]), min(box[1], part[1]),
            max(box[2], part[2]), max(box[3], part[3]),
        )
    if not box:
        raise SystemExit("a shrine frame draws no visible pixels")
    return box


def sample(frames: list[Image.Image], count: int) -> list[Image.Image]:
    """Evenly spaced frames of a loop, padded by holding the last frame."""
    if not frames:
        raise SystemExit("a shrine animation has no frames")
    if len(frames) == 1:
        return frames * count
    step = (len(frames) - 1) / (count - 1)
    return [frames[min(len(frames) - 1, round(index * step))] for index in range(count)]


def cell_frame(sprite: Image.Image, box: tuple[int, int, int, int], scale: float) -> Image.Image:
    """Cut one frame to the shared box and fit it into the shared cell."""
    cut = sprite.crop(box)
    width = max(1, round(cut.width * scale))
    height = max(1, round(cut.height * scale))
    if scale != 1.0:
        cut = cut.resize((width, height), Image.LANCZOS)
    cell = Image.new("RGBA", (CELL_WIDTH, CELL_HEIGHT), (0, 0, 0, 0))
    cell.alpha_composite(cut, ((CELL_WIDTH - width) // 2, CELL_HEIGHT - height))
    return cell


def fit_scale(box: tuple[int, int, int, int]) -> float:
    """One scale for every frame of an act, so nothing changes size mid-loop."""
    return min(1.0, CELL_WIDTH / (box[2] - box[0]), CELL_HEIGHT / (box[3] - box[1]))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="the D2R extract's data folder")
    args = parser.parse_args()
    palette = load_units_palette(args.source / "global" / "palette" / "units" / "pal.dat")

    acts = sorted(ACT_TOKENS)
    rows = 1 + LIT_FRAMES
    sheet = Image.new("RGBA", (CELL_WIDTH * len(acts), CELL_HEIGHT * rows), (0, 0, 0, 0))
    for column, act in enumerate(acts):
        token = ACT_TOKENS[act]
        folder = args.source / "global" / "objects" / token / "tr"
        unlit_path = folder / f"{token}trlitnuhth.dcc"
        if not unlit_path.is_file():
            raise SystemExit(f"act {act} ({token}) has no unlit DCC at {unlit_path}")
        lit_path = next(
            (folder / f"{token}tr{suffix}.dcc" for suffix in LIT_SUFFIXES
             if (folder / f"{token}tr{suffix}.dcc").is_file()),
            unlit_path,
        )

        unlit = object_frames(unlit_path, palette)[0]
        lit = sample(object_frames(lit_path, palette), LIT_FRAMES)
        box = union_box([unlit, *lit])
        scale = fit_scale(box)

        sheet.alpha_composite(cell_frame(unlit, box, scale), (column * CELL_WIDTH, UNLIT_ROW * CELL_HEIGHT))
        for index, frame in enumerate(lit):
            row = LIT_ROW_START + index
            sheet.alpha_composite(cell_frame(frame, box, scale), (column * CELL_WIDTH, row * CELL_HEIGHT))
        print(f"act {act} {token}: box {box[2] - box[0]}x{box[3] - box[1]}, "
              f"scale {scale:.2f}, lit loop {lit_path.name} ({LIT_FRAMES} frames)")

    output = PROJECT_ROOT / "src" / ASSET_PATH
    output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output, "PNG", optimize=True)

    lines = [
        "// Generated by tools/build_shrines_sheet.py. Do not edit by hand.",
        "// One column per act: the spent stone on top, the lit flame loop under it.",
        "",
        "export const D2_SHRINE_ART = {",
        f'  path: "{ASSET_PATH.as_posix()}",',
        f"  frameWidth: {CELL_WIDTH},",
        f"  frameHeight: {CELL_HEIGHT},",
        f"  acts: {len(acts)},",
        f"  unlitRow: {UNLIT_ROW},",
        f"  litRowStart: {LIT_ROW_START},",
        f"  litFrames: {LIT_FRAMES},",
        f"  litFrameMs: {LIT_FRAME_MS},",
        f"  anchorX: {CELL_WIDTH // 2},",
        f"  anchorY: {CELL_HEIGHT},",
        "} as const;",
        "",
    ]
    GENERATED.write_text("\n".join(lines), encoding="utf-8")

    print(f"shrine sheet: {len(acts)} acts, 1 unlit + {LIT_FRAMES} lit frames each, "
          f"{CELL_WIDTH}x{CELL_HEIGHT} cells -> {ASSET_PATH.as_posix()} "
          f"({sheet.width}x{sheet.height}, {output.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
