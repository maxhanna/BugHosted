"""Locate the waypoint each town map already paints, for the run to stand on.

Every town is one authored DS1 preset, and that preset places its own waypoint
object on the pad the tiles draw.  The run used to drop its stone a couple of
tiles off the hero's spawn instead, so a town showed two waypoints: the painted
one the map carries and the run's own small one beside it.

The object's placement is read from the town's DS1 exactly the way the world
builder reads it.  The pad's own middle and footprint sit a little off that
anchor, because the braziers flank the pad, so both were measured on each
town's exported ground art and are stored here beside the area: the client
stands its stone on that middle and sizes its own cut pad over the painted one,
so the map's pad never shows around the run's.

The measurements are of the visible paint - the stone the town draws - read off
each exported ground image: the pad's outer pixels along the row and column
through its middle.  Rogue Encampment, Kurast Docks and Harrogath are stone
pads, Lut Gholein a small raised sunstone, and the Pandemonium Fortress only
draws the pale ring glyph on its grate - there the footprint is the bright
strokes themselves (alpha threshold on the art, 160 of 255) - so the pads are
very different sizes.

Each middle is then checked twice: it must sit near the object the town places
(MAX_DRIFT), and the step from that object to the pad must match the step the
act's own outdoor waypoint room uses (ROOM_OFFSET, from
import_d2r_waypoint_bases.py).  Both catch a footprint measured off the wrong
pad.

Usage:
    python tools/import_d2r_town_waypoints.py
"""

from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_d2_worlds as worlds  # noqa: E402
import render_d2r_tristram as tristram  # noqa: E402

SOURCE = worlds.DEFAULT_SOURCE
ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / "src" / "app" / "d2survivors" / "d2-town-waypoints.generated.ts"


@dataclass(frozen=True)
class TownSpec:
    area: str
    chunk: str
    act: int
    #: Middle of the painted pad, in the town's exported ground-image pixels,
    #: measured on that art (the DS1 anchor sits a little off it).
    centre: tuple[int, int]
    #: The painted pad's footprint in those same pixels, so the run can size its
    #: own pad to cover it instead of leaving the baked one showing around it.
    pad: tuple[int, int]
    #: How far the pad's middle sits from the town's waypoint object, as the act's
    #: outdoor waypoint room places the same pad.  The town and that room draw the
    #: same tile art, so a measurement may drift from it but not far.
    room_offset: tuple[int, int]


TOWNS: tuple[TownSpec, ...] = (
    # The seed 1337 town is the south-facing preset (its CampExit tell is "S",
    # and the exit sits on the level's south edge), so the pad is measured on
    # TownS1's art: its waypoint object at column 28.8, row 27.2 puts the pad's
    # middle at 3662,1972.
    TownSpec("Rogue Encampment", "global/tiles/act1/town/towns1.ds1", 1,
             (3662, 1972), (230, 106), (62, 12)),
    TownSpec("Lut Gholein", "global/tiles/act2/town/lutn.ds1", 2,
             (4317, 1490), (109, 64), (56, 10)),
    TownSpec("Kurast Docks", "global/tiles/act3/docktown/docktown3.ds1", 3,
             (5686, 1946), (131, 111), (86, 5)),
    TownSpec("Pandemonium Fortress", "global/tiles/act4/fort/fortress.ds1", 4,
             (2400, 780), (122, 68), (71, 5)),
    TownSpec("Harrogath", "global/tiles/expansion/town/townwest.ds1", 5,
             (3985, 1728), (160, 81), (71, 15)),
)
#: How far the DS1 anchor may sit from the measured pad middle before the two
#: disagree about which pad the town paints.
MAX_DRIFT = 120
#: How far the measured object-to-pad step may differ from the outdoor room's.
OFFSET_SLACK = 30


def town_waypoint(spec: TownSpec) -> tuple[int, int]:
    """The measured pad middle, checked against the object the town places."""
    scene = tristram.read_scene(SOURCE / spec.chunk)
    left, top, _width, _height = worlds.crop_origin(scene)
    presets, _tokens = tristram.load_object_mappings(SOURCE)
    for obj in scene.objects:
        if obj.kind != 2:
            continue
        if presets.get((spec.act, obj.object_id), "").lower().startswith("waypoint"):
            position = tristram.object_screen_position(scene, obj)
            anchor = (position[0] - left, position[1] - top)
            drift = max(abs(anchor[0] - spec.centre[0]), abs(anchor[1] - spec.centre[1]))
            if drift > MAX_DRIFT:
                raise SystemExit(
                    f"{spec.area}'s waypoint object is {drift}px from the measured pad")
            step = (spec.centre[0] - anchor[0], spec.centre[1] - anchor[1])
            off = max(abs(step[0] - spec.room_offset[0]), abs(step[1] - spec.room_offset[1]))
            if off > OFFSET_SLACK:
                raise SystemExit(
                    f"{spec.area}'s pad sits {step} from its waypoint object, "
                    f"not the act's {spec.room_offset}")
            print(f"   {spec.area}: object {anchor}, pad step {step} (act {spec.room_offset})")
            return spec.centre
    raise SystemExit(f"{spec.area} has no waypoint object in {spec.chunk}")


def main() -> int:
    lines = [
        "/* Generated by tools/import_d2r_town_waypoints.py - do not edit by hand. */",
        "",
        "export interface D2TownWaypoint {",
        "  /** The painted waypoint pad's middle, in the town's ground-image pixels. */",
        "  x: number;",
        "  y: number;",
        "  /** The painted pad's footprint there, so the run can cover it with its own. */",
        "  padWidth: number;",
        "  padHeight: number;",
        "}",
        "",
        "/** The waypoint every town map already paints, by area name. */",
        "export const D2_TOWN_WAYPOINTS: Readonly<Record<string, D2TownWaypoint>> = {",
    ]
    for spec in TOWNS:
        x, y = town_waypoint(spec)
        pad_width, pad_height = spec.pad
        lines.append(f'  {spec.area!r}: {{ x: {x}, y: {y}, padWidth: {pad_width}, padHeight: {pad_height} }},'
                     .replace("'", '"'))
        print(f"{spec.area}: ({x}, {y})")
    lines.extend(["};", ""])
    MANIFEST.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {MANIFEST}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
