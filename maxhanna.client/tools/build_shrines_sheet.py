"""Build one shrine sprite sheet per act from the shipped Diablo II: Resurrected art.

Every act of Diablo II dresses its shrines as its own object: the Forest Altar
in the Act I woods, the desert shrines across Act II, the inner-hell shrine of
Kurast, the Shrine Altar of the hells and the deer shrine of the expansion.
The extract keeps those object layers as DCC animations under
``global/objects/<token>/tr``; this tool reads the unlit stone and the lit
flame loop from each one, and lays each act's frames out on a sheet of its own
so a run only ever loads the act it stands in.

Layout: one column. The top row holds the spent, unlit stone. The rows under
it hold the fire alone, in play order, drawn over that stone with additive
light. The lit look the extract ships also lights the stone's own face, and
its palette noise makes the whole stone crawl from frame to frame; cutting
that face out leaves one still stone and one moving flame. An act whose loop
repeats a picture keeps only the frames that show a new one, so no sheet
carries the same row twice. Every frame of an act is cut with the same box, so
the stone neither jumps nor changes size while the flame plays.

Outputs:

* ``assets/d2survivors/objects/shrine-act1.png`` .. ``shrine-act5.png``
* ``src/app/d2survivors/d2-shrine-assets.generated.ts``

Usage:
    python tools/build_shrines_sheet.py
    python tools/build_shrines_sheet.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
ASSET_DIR = Path("assets/d2survivors/objects")
ASSET_NAME = "shrine-act{act}.png"
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-shrine-assets.generated.ts"

CELL_WIDTH = 160
CELL_HEIGHT = 256
UNLIT_ROW = 0
LIT_ROW_START = 1
#: Frames of the lit loop sampled per act: enough for a moving flame, few
#: enough to keep the sheet small.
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


def real_frames(frames: list[Image.Image]) -> list[Image.Image]:
    """The frames that show a new picture, in play order.

    A loop that repeats a picture, like the Act II stone whose flame rises,
    holds, and falls from one still, needs that picture once.
    """
    kept: list[Image.Image] = []
    previous: bytes | None = None
    for frame in frames:
        pixels = frame.tobytes()
        if pixels == previous:
            continue
        kept.append(frame)
        previous = pixels
    return kept or frames[:1]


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


def flame_layer(stone: Image.Image, lit: Image.Image) -> Image.Image:
    """Only what the flame adds to the spent stone: fire and the light it throws.

    The extract's lit look is the whole stone lit again, palette noise and all,
    so playing those rows made the stone crawl. This keeps the pixels that are
    brighter than the stone, and drops the stone's own face, which the client
    draws as one still picture under the fire.
    """
    stone_pixels = np.asarray(stone, dtype=np.int16)
    lit_pixels = np.asarray(lit, dtype=np.int16)
    stone_alpha = stone_pixels[:, :, 3]
    lit_alpha = lit_pixels[:, :, 3]
    added = np.clip(lit_pixels[:, :, :3] - stone_pixels[:, :, :3], 0, 255)
    # A pixel the stone does not cover is the fire beyond its edge: keep it whole.
    outside = stone_alpha == 0
    added[outside] = np.clip(lit_pixels[:, :, :3][outside], 0, 255)
    alpha = np.where(outside, lit_alpha, np.where(added.max(axis=2) > 0, 255, 0))
    layer = np.dstack([added, alpha]).astype(np.uint8)
    return Image.fromarray(layer, "RGBA")


def fit_scale(box: tuple[int, int, int, int]) -> float:
    """One scale for every frame of an act, so nothing changes size mid-loop."""
    return min(1.0, CELL_WIDTH / (box[2] - box[0]), CELL_HEIGHT / (box[3] - box[1]))


def build_act(act: int, source: Path, palette: list[tuple[int, int, int]]):
    """One act's unlit stone and its real lit frames, cut and fitted."""
    token = ACT_TOKENS[act]
    folder = source / "global" / "objects" / token / "tr"
    unlit_path = folder / f"{token}trlitnuhth.dcc"
    if not unlit_path.is_file():
        raise SystemExit(f"act {act} ({token}) has no unlit DCC at {unlit_path}")
    lit_path = next(
        (folder / f"{token}tr{suffix}.dcc" for suffix in LIT_SUFFIXES
         if (folder / f"{token}tr{suffix}.dcc").is_file()),
        unlit_path,
    )

    unlit = object_frames(unlit_path, palette)[0]
    sampled = sample(object_frames(lit_path, palette), LIT_FRAMES)
    lit = real_frames(sampled)
    # A lit look that is the spent stone and nothing more adds no row at all.
    if len(lit) == 1 and lit[0].tobytes() == unlit.tobytes():
        lit = []
    box = union_box([unlit, *lit])
    scale = fit_scale(box)
    sheet = Image.new("RGBA", (CELL_WIDTH, CELL_HEIGHT * (1 + len(lit))), (0, 0, 0, 0))
    stone = cell_frame(unlit, box, scale)
    sheet.alpha_composite(stone, (0, UNLIT_ROW * CELL_HEIGHT))
    for index, frame in enumerate(lit):
        # The stone stays one picture; only the fire moves over it.
        sheet.alpha_composite(
            flame_layer(stone, cell_frame(frame, box, scale)),
            (0, (LIT_ROW_START + index) * CELL_HEIGHT),
        )
    print(f"act {act} {token}: box {box[2] - box[0]}x{box[3] - box[1]}, "
          f"scale {scale:.2f}, lit loop {lit_path.name} "
          f"({len(lit)} real frames of {LIT_FRAMES} sampled)")
    return sheet, len(lit)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="the D2R extract's data folder")
    args = parser.parse_args()
    palette = load_units_palette(args.source / "global" / "palette" / "units" / "pal.dat")

    output_dir = PROJECT_ROOT / "src" / ASSET_DIR
    output_dir.mkdir(parents=True, exist_ok=True)
    entries: list[tuple[int, str, int, int]] = []
    for act in sorted(ACT_TOKENS):
        sheet, lit_frames = build_act(act, args.source, palette)
        name = ASSET_NAME.format(act=act)
        output = output_dir / name
        sheet.save(output, "PNG", optimize=True)
        entries.append((act, f"{ASSET_DIR.as_posix()}/{name}", lit_frames, output.stat().st_size))
        print(f"act {act} sheet: {sheet.width}x{sheet.height} -> {name} ({output.stat().st_size} bytes)")

    # The old five-column sheet is gone: each act loads only its own art.
    legacy = output_dir / "shrines.png"
    if legacy.is_file():
        legacy.unlink()
        print("removed the old combined sheet shrines.png")

    lines = [
        "// Generated by tools/build_shrines_sheet.py. Do not edit by hand.",
        "// One sheet per act: the spent stone on top, the fire alone under it,",
        "// drawn over that stone as light.",
        "",
        "export interface D2ShrineArt {",
        "  readonly path: string;",
        "  readonly unlitRow: number;",
        "  readonly litRowStart: number;",
        f"  /** Fire frames drawn over the stone as light; 0 when it has no fire. */",
        "  readonly litFrames: number;",
        "  readonly litFrameMs: number;",
        "}",
        "",
        "export const D2_SHRINE_FRAME = {",
        f"  width: {CELL_WIDTH},",
        f"  height: {CELL_HEIGHT},",
        "} as const;",
        "",
        "export const D2_SHRINE_ART: Readonly<Record<number, D2ShrineArt>> = {",
    ]
    for act, path, lit_frames, _ in entries:
        lines.append(f'  {act}: {{')
        lines.append(f'    path: "{path}",')
        lines.append(f"    unlitRow: {UNLIT_ROW},")
        lines.append(f"    litRowStart: {LIT_ROW_START},")
        lines.append(f"    litFrames: {lit_frames},")
        lines.append(f"    litFrameMs: {LIT_FRAME_MS},")
        lines.append("  },")
    lines.append("};")
    lines.append("")
    GENERATED.write_text("\n".join(lines), encoding="utf-8")

    total = sum(size for _, _, _, size in entries)
    print(f"shrine sheets: {len(entries)} acts, {CELL_WIDTH}x{CELL_HEIGHT} cells, "
          f"{total} bytes in all -> {ASSET_DIR.as_posix()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
