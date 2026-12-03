"""Extract each act's waypoint stone pad from the D2R extract.

Every act's waypoint sits on its own ground: Act I's pentagram drawn on the
wilderness grass, Act II's raised sunstone pad on the desert sand, Act III's
carved stone ring in Kurast, Act IV's obsidian floor in the Pandemonium Fortress
and Act V's snow-covered stone in Harrogath. Those pads are map art, not part of
the waypoint object (its classic DCC only carries the two braziers), so they are
cut out of the waypoint room the game itself lays down:

    act 1  global/tiles/act1/outdoors/waypoint.ds1
    act 2  global/tiles/act2/outdoors/waypoint.ds1
    act 3  global/tiles/act3/kurast/burbs08x08_waypoint.ds1
    act 4  global/tiles/act4/fort/fortress.ds1          (Pandemonium Fortress)
    act 5  global/tiles/expansion/town/townwest.ds1     (Harrogath)

The room is rendered with the same DS1 builder the campaign worlds use, the
waypoint object in its object list marks the centre of the pad, and the pad is
cut out as a feathered diamond of tiles so it can be laid over whatever ground
the run happens to be standing on.

Usage:
    python tools/import_d2r_waypoint_bases.py
"""

from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_d2_worlds as worlds  # noqa: E402
import d2r_voice_encode as voices  # noqa: E402
import render_d2r_tristram as tristram  # noqa: E402

SOURCE = worlds.DEFAULT_SOURCE
ROOT = Path(__file__).resolve().parent.parent
ART_OUT = ROOT / "src" / "assets" / "d2survivors" / "world" / "waypoints"
MANIFEST = ROOT / "src" / "app" / "d2survivors" / "d2-waypoint-bases.generated.ts"
PREVIEW = ROOT / ".tmp-wp"
#: The stone's own ignition recording, encoded to the client's Ogg/Opus.
IGNITE_SOUND = "global/sfx/object/waypointignite2.flac"
IGNITE_OUT = ROOT / "src" / "assets" / "d2survivors" / "audio" / "ui" / "waypoint-ignite.ogg"

#: Tiles across the cut diamond; the pad art is drawn inside it.
TILE_WIDTH = tristram.TILE_WIDTH
TILE_HEIGHT = tristram.TILE_HEIGHT
#: Pixels of feather on the diamond's edge, so the pad blends into the ground.
#: The cut used to fade over 7px, which the run then drew at about a third of
#: that size: the pad ended on a hard diamond over the act's own floor tiles.
FEATHER = 46
#: Fraction of the crop's width the diamond gives up at its rim. The crop keeps
#: the room's ground around the stone, and that ground is not the act's campaign
#: tiles; pulling the rim in keeps the pad's visible footprint near the stone.
RIM_INSET = 0.13
#: How far past the stone a town's cut keeps fading, as a fraction of the crop's
#: width. A town's map already paints its own pad under the stone, so the cut that
#: goes there carries the stone alone: fading the room's ground in around it would
#: lay a hairline of somebody else's floor across the town's own.
TOWN_FADE = 0.20
#: How much of the pad's surrounding ground stays visible. Below 1 the run's own
#: floor tiles show through the pad, so a pad cut from one room cannot lay a
#: diamond of foreign grass, sand or dirt over a different area of the act.
GROUND_ALPHA = 0.55
#: Pixels of ground kept above and below the tile diamond, so a raised pad has
#: room and the cut never clips its own rim.
HEADROOM = 40


@dataclass(frozen=True)
class BaseSpec:
    act: int
    chunk: str
    object_name: str
    #: Width of the cut, in tiles.
    span: int
    #: Extra pixels above the diamond for pads that stand proud of the ground.
    lift: int = 0
    #: Pixels between the room's waypoint object and the middle of its pad. The
    #: two braziers are placed either side of it, so the object's own anchor sits
    #: a little off the ring's middle in every act.
    offset: tuple[int, int] = (0, 0)


BASES: tuple[BaseSpec, ...] = (
    # Act I's pentagram in the wilderness grass.
    BaseSpec(1, "global/tiles/act1/outdoors/waypoint.ds1", "waypointoutsideact1", 4, 0, (62, 12)),
    # Act II's raised sunstone pad on the desert sand.
    BaseSpec(2, "global/tiles/act2/outdoors/waypoint.ds1", "waypointact2", 4, 16, (56, 10)),
    # Act III's mossy ring on the jungle floor.
    BaseSpec(3, "global/tiles/act3/jungle/boge.ds1", "waypointact3", 4, 0, (86, 5)),
    # Act IV's obsidian pad on the lava mesa.
    BaseSpec(4, "global/tiles/act4/mesa/warplava.ds1", "waypointoutsideact4", 3, 0, (71, 5)),
    # Act V's stone slab in the snow.
    BaseSpec(5, "global/tiles/expansion/siege/snowwaypoint1.ds1", "waypointwilderness", 4, 0, (71, 15)),
)


def render_room(spec: BaseSpec) -> Image.Image:
    world = worlds.WorldSpec(area=f"act{spec.act}", slug=f"act{spec.act}", act=spec.act,
                             chunks=(spec.chunk,), columns=1, rows=1)
    image, _scene, _catalogue = worlds.render_world(world, SOURCE, worlds.load_palette(SOURCE, spec.act))
    return image


def waypoint_point(spec: BaseSpec) -> tuple[int, int]:
    """Where the room's own waypoint object stands, in rendered pixels.

    Read from the DS1 itself: the assembled world the renderer returns drops the
    object list, and the placement is what marks the middle of the pad.
    """
    scene = tristram.read_scene(SOURCE / spec.chunk)
    presets, _tokens = tristram.load_object_mappings(SOURCE)
    for obj in scene.objects:
        if obj.kind != 2:
            continue
        if presets.get((spec.act, obj.object_id), "").lower() == spec.object_name:
            return tristram.object_screen_position(scene, obj)
    raise SystemExit(f"{spec.object_name} is not placed in the act {spec.act} waypoint room")


def diamond_mask(width: int, height: int) -> Image.Image:
    """A feathered tile diamond: opaque in the middle, transparent at the rim."""
    # A tile diamond is twice as wide as it is tall; the crop keeps some ground
    # above and below it so raised pads keep their stone.
    shape = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(shape)
    half_w = width * (0.5 - RIM_INSET)
    half_h = width * (0.25 - RIM_INSET / 2)
    centre_y = height / 2
    draw.polygon(
        [
            (width / 2, centre_y - half_h),
            (width / 2 + half_w, centre_y),
            (width / 2, centre_y + half_h),
            (width / 2 - half_w, centre_y),
        ],
        fill=255,
    )
    return shape.filter(ImageFilter.GaussianBlur(FEATHER))


def ground_mask(width: int, height: int) -> Image.Image:
    """Opaque over the pad's stone, GROUND_ALPHA over the ground cut around it.

    The stone is what the object is; the ground in the same crop belongs to the
    room it was cut from, not to the area the run lays the pad in, so it is let
    through at a fraction and the run's own tiles complete the blend.
    """
    mask = Image.new("L", (width, height), round(GROUND_ALPHA * 255))
    draw = ImageDraw.Draw(mask)
    stone = width * 0.16
    edge = width * 0.24
    steps = 24
    # Outermost ring first and the solid stone last: each ellipse covers the one
    # before it, so drawing from the stone outwards left the whole mask at
    # GROUND_ALPHA - every pixel of the cut, the stone included, half see-through.
    for step in reversed(range(steps)):
        t = step / (steps - 1)
        radius = stone + (edge - stone) * t
        value = round(255 - (255 - GROUND_ALPHA * 255) * t)
        draw.ellipse(
            (width / 2 - radius, height / 2 - radius * 0.5,
             width / 2 + radius, height / 2 + radius * 0.5),
            fill=value,
        )
    return mask.filter(ImageFilter.GaussianBlur(width * 0.02))


def town_mask(width: int, height: int) -> Image.Image:
    """The stone alone: solid over the pad, faded out just past its edge.

    A town paints its own pad where our stone goes, so the cut for a town drops
    the room's ground entirely instead of letting it through at GROUND_ALPHA -
    that ground belongs to some other room's floor, and over a town's own floor
    it reads as a blotch around the stone.
    """
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    stone = width * 0.16
    edge = width * TOWN_FADE
    steps = 16
    for step in reversed(range(steps)):
        t = step / (steps - 1)
        radius = stone + (edge - stone) * t
        draw.ellipse(
            (width / 2 - radius, height / 2 - radius * 0.5,
             width / 2 + radius, height / 2 + radius * 0.5),
            fill=round(255 * (1 - t)),
        )
    return mask.filter(ImageFilter.GaussianBlur(width * 0.012))


def crop_base(
    spec: BaseSpec,
    image: Image.Image,
    point: tuple[int, int],
    town: bool = False,
) -> Image.Image:
    width = spec.span * TILE_WIDTH
    height = width // 2 + 2 * (HEADROOM + spec.lift)
    left = point[0] - width // 2
    top = point[1] - height // 2
    # The masks are the cut's whole alpha: the stone solid, and around it the
    # ground let through at a fraction (or dropped, for a town).  The room
    # render's own alpha must not shade it, or the stone ends up as see-through
    # as the ground it is supposed to cover.
    crop = image.crop((left, top, left + width, top + height)).convert("RGB").convert("RGBA")
    if town:
        # The stone sits well inside the diamond, so the town cut is its mask
        # alone: the diamond's feathered edge only capped the stone's own alpha.
        crop.putalpha(town_mask(width, height))
    else:
        crop.putalpha(ImageChops.multiply(diamond_mask(width, height), ground_mask(width, height)))
    return crop


def write_manifest(entries: list[tuple[int, str, str, int, int, int]]) -> None:
    lines = [
        "/* Generated by tools/import_d2r_waypoint_bases.py - do not edit by hand. */",
        "",
        "export interface D2WaypointBase {",
        "  src: string;",
        "  /** The same stone without the room's ground, for a town's painted pad. */",
        "  townSrc: string;",
        "  width: number;",
        "  height: number;",
        "  /** Tiles across the pad's diamond, for sizing it in world units. */",
        "  tiles: number;",
        "}",
        "",
        "/** The stone pad each act's waypoint stands on, in the act's own masonry. */",
        "export const D2_WAYPOINT_BASES: Readonly<Record<number, D2WaypointBase>> = {",
    ]
    for act, src, town_src, width, height, tiles in entries:
        lines.append(
            f'  {act}: {{ src: "{src}", townSrc: "{town_src}", '
            f'width: {width}, height: {height}, tiles: {tiles} }},'
        )
    lines.append("};")
    lines.append("")
    MANIFEST.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    voices.build_take(SOURCE / IGNITE_SOUND, IGNITE_OUT)
    print(f"wrote {IGNITE_OUT}")
    ART_OUT.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)
    entries: list[tuple[int, str, str, int, int, int]] = []
    for spec in BASES:
        image = render_room(spec)
        point = waypoint_point(spec)
        centre = (point[0] + spec.offset[0], point[1] + spec.offset[1])
        base = crop_base(spec, image, centre)
        target = ART_OUT / f"act{spec.act}-base.png"
        base.save(target)
        town = crop_base(spec, image, centre, town=True)
        town_target = ART_OUT / f"act{spec.act}-town.png"
        town.save(town_target)
        # Flat grey composite, so the cut can be judged without a checkerboard.
        preview = Image.new("RGBA", base.size, (96, 96, 96, 255))
        preview.alpha_composite(base)
        preview.save(PREVIEW / f"act{spec.act}-base-preview.png")
        relative = target.relative_to(ROOT).as_posix().replace("src/", "", 1)
        town_relative = town_target.relative_to(ROOT).as_posix().replace("src/", "", 1)
        entries.append((spec.act, relative, town_relative, base.width, base.height, spec.span))
        print(f"act {spec.act}: {target} {base.size} from {point}")
        print(f"act {spec.act}: {town_target} (stone only, for towns)")
    write_manifest(entries)
    print(f"wrote {MANIFEST}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
