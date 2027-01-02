"""Build the druid vine summon sheet from the original Diablo II vine art.

A vine is not a walking monster. In Diablo II the three corpse vines (Poison
Creeper, Carrion Vine, Solar Creeper) run on the ``vinecreature`` driver, and the
body the player sees is the vine beast's own art:

    global/missiles/expansion/pod_walk_1.dcc   8 views, 31 frames
    global/missiles/expansion/pod_attack_1.dcc 4 views, 51 frames
    global/missiles/expansion/pod_neutral_1.dcc 1 view, 31 frames

``pod_walk_1`` is the whole underground-to-surface cycle in one clip: the first
frames are the vine pushing up out of the soil, the middle ones the body arched
over the ground, and the last ones it sinking back under. ``pod_attack_1`` is the
vine reared up and lashing over. ``pod_neutral_1`` is the ground swirl the vine
idles in: frames 0-10 build it, 11-22 are one full rotation, and 23-30 let it
fade. Together they are the states the summon runs on, which is why this sheet
is cut into bands instead of a walk/attack pair:

* columns 0-30   ``pod_walk_1``: frames 0-11 rise, 12-23 stood up, 24-30 sink
* columns 31-56  ``pod_attack_1``, every other frame of the lash
* columns 57-68  ``pod_neutral_1`` frames 11-22, the seamless ground swirl loop

``pod_attack_1`` only ships four views against the sprawl's eight and each of
them arches to screen-right, so ``POD_ATTACK_ROWS`` maps every facing row onto
the beast view that matches it, mirrored when the row faces the other way.

Every cel of a row is bottom-centre anchored on one shared floor line inside a
uniform cell, so the vine grows out of the same patch of ground whichever frame
it is on and never wobbles between cels.

Usage:
    python tools/import_d2_creeper_atlas.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUT_PATH = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "models" / "druid" / "animations" / "poison-creeper.png"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-creeper.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
POD_WALK = Path("global/missiles/expansion/pod_walk_1.dcc")
POD_ATTACK = Path("global/missiles/expansion/pod_attack_1.dcc")
POD_NEUTRAL = Path("global/missiles/expansion/pod_neutral_1.dcc")
ROWS = 8
CELL_PADDING = 2
# Every other frame of the lash: the full fifty-one run at 60ms a frame, which is
# three seconds of whip for one bite.
POD_ATTACK_STEP = 2
# The frames of `pod_walk_1` that make up each state of the lifecycle.
RISE_FRAMES = (0, 11)
STAND_FRAMES = (12, 23)
SINK_FRAMES = (24, 30)
# One full turn of the ground swirl in `pod_neutral_1`; the later frames have
# already started to fade the swirl out, so the idle loop ends at 22.
IDLE_FRAMES = (11, 22)
# Sprite row -> (beast view, mirrored).  Rows run left, up-left, up, up-right,
# right, down-right, down, down-left (see `druidDirection`).  The narrow upright
# view is the beast seen end-on, so it carries the up and down rows.  Of the
# three side views two arch to screen-right (0 and 1) and one to screen-left
# (3), which is why the two lower-right rows take 3 flipped rather than plain.
POD_ATTACK_ROWS: tuple[tuple[int, bool], ...] = (
    (0, True),   # left
    (1, True),   # up-left
    (2, False),  # up
    (1, False),  # up-right
    (0, False),  # right
    (3, True),   # down-right
    (2, True),   # down
    (3, False),  # down-left
)


def authored_cels(direction: dict, palette: list[tuple[int, int, int]]) -> list[Image.Image]:
    """Every frame of one direction, painted at the offset its cel declares."""
    xmin, ymin, width, height = direction["box"]
    cels: list[Image.Image] = []
    for frame, bitmap in zip(direction["frames"], direction["bitmaps"]):
        canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        cel = dcc.frame_image(bitmap, frame["width"], frame["height"], palette)
        canvas.alpha_composite(cel, (frame["xmin"] - xmin, frame["ymin"] - ymin))
        cels.append(canvas)
    return cels


def main() -> int:
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SOURCE
    walk_path = source / POD_WALK
    attack_path = source / POD_ATTACK
    neutral_path = source / POD_NEUTRAL
    for path in (walk_path, attack_path, neutral_path):
        if not path.is_file():
            raise SystemExit(f"vine art not found: {path}")
    # `units/pal.dat` stores BGR triples, so the channels are corrected before
    # the cels are painted; without the swap the vines come out blue-grey.
    palette = [(red, green, blue) for blue, green, red in dcc.load_palette(
        source / "global" / "palette" / "units" / "pal.dat",
    )]

    walk = dcc.parse(walk_path.read_bytes())
    attack = dcc.parse(attack_path.read_bytes())
    neutral = dcc.parse(neutral_path.read_bytes())
    if walk["directions"] < ROWS:
        raise SystemExit(f"expected {ROWS} walk views, got {walk['directions']}")
    if attack["directions"] < 4:
        raise SystemExit(f"expected 4 lash views, got {attack['directions']}")
    if neutral["directions"] < 1 or neutral["frames_per_dir"] <= IDLE_FRAMES[1]:
        raise SystemExit("neutral swirl clip is missing its idle frames")
    walk_rows = [authored_cels(walk["dirs"][row], palette) for row in range(ROWS)]
    attack_rows = [authored_cels(direction, palette) for direction in attack["dirs"][:4]]
    idle_cels = authored_cels(neutral["dirs"][0], palette)[IDLE_FRAMES[0]:IDLE_FRAMES[1] + 1]
    walk_frames = walk["frames_per_dir"]
    attack_keys = list(range(0, attack["frames_per_dir"], POD_ATTACK_STEP))

    # The lash is the bigger export, so the cell is cut to hold it and the walk
    # cels sit inside at their own size: both are the same world scale.
    cell_width = max(
        max(cel.width for cel in cels) for cels in walk_rows
    )
    cell_height = max(
        max(cel.height for cel in cels) for cels in walk_rows
    )
    for cels in attack_rows:
        for cel in cels:
            cell_width = max(cell_width, cel.width)
            cell_height = max(cell_height, cel.height)
    for cel in idle_cels:
        cell_width = max(cell_width, cel.width)
        cell_height = max(cell_height, cel.height)
    cell_width += CELL_PADDING
    cell_height += CELL_PADDING
    columns = walk_frames + len(attack_keys) + len(idle_cels)
    sheet = Image.new("RGBA", (columns * cell_width, ROWS * cell_height), (0, 0, 0, 0))

    def put(cel: Image.Image, column: int, row: int) -> None:
        # Bottom-centre: the vine stands on one floor line in every state.
        sheet.alpha_composite(
            cel,
            (column * cell_width + (cell_width - cel.width) // 2,
             row * cell_height + cell_height - cel.height - CELL_PADDING // 2),
        )

    for row, cels in enumerate(walk_rows):
        for column, cel in enumerate(cels):
            put(cel, column, row)
    for row, (view, mirrored) in enumerate(POD_ATTACK_ROWS):
        for offset, index in enumerate(attack_keys):
            cel = attack_rows[view][index]
            if mirrored:
                cel = cel.transpose(Image.FLIP_LEFT_RIGHT)
            put(cel, walk_frames + offset, row)
    idle_start = walk_frames + len(attack_keys)
    # The neutral swirl has one view, so it lives in row 0 and the renderer
    # draws row 0 while the vine idles.
    for offset, cel in enumerate(idle_cels):
        put(cel, idle_start + offset, 0)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT_PATH)

    record = {
        "path": "assets/d2survivors/models/druid/animations/poison-creeper.png",
        "columns": columns,
        "rows": ROWS,
        "cellWidth": cell_width,
        "cellHeight": cell_height,
        "walkStart": 0,
        "walkFrames": walk_frames,
        "attackStart": walk_frames,
        "attackFrames": len(attack_keys),
        "riseStart": RISE_FRAMES[0],
        "riseFrames": RISE_FRAMES[1] - RISE_FRAMES[0] + 1,
        "standStart": STAND_FRAMES[0],
        "standFrames": STAND_FRAMES[1] - STAND_FRAMES[0] + 1,
        "sinkStart": SINK_FRAMES[0],
        "sinkFrames": SINK_FRAMES[1] - SINK_FRAMES[0] + 1,
        "idleStart": idle_start,
        "idleFrames": len(idle_cels),
    }
    lines = [
        "/* Generated by tools/import_d2_creeper_atlas.py. Do not edit by hand. */",
        "",
        "export interface CreeperArt {",
    ]
    lines += [f"  {key}: number;" for key in record if key != "path"]
    lines += [
        "  path: string;",
        "}",
        "",
        "export const D2_CREEPER_ART: CreeperArt = {",
    ]
    lines += [f"  {key}: {json.dumps(value)}," if isinstance(value, str) else f"  {key}: {value},"
              for key, value in record.items()]
    lines += ["};", ""]
    METADATA.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {OUT_PATH.relative_to(PROJECT_ROOT)} {sheet.width}x{sheet.height} "
          f"({columns} x {ROWS} cells of {cell_width}x{cell_height})")
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
