"""Extract Diablo II's per-act waypoint art from the D2R extract.

Every area's waypoint is its own object in the original game: the act 1 fields
use the wilderness stone, act 2's deserts their own, the sewers, the tombs, the
jungle, Travincal, the Pandemonium Fortress and the act 5 snows each have their
own art. Each object ships an unlit frame (`tr/*litnuhth.dcc`) and the burning
state in its `s1` folder (`s1/*s1litonhth.dcc`): the waypoint's two braziers
light up in `s1`, while the `tr` "on" animation is the same dark stone, so the
lit strip has to come from `s1` or the stone never looks lit. Each act has its
own palette, so the same object token can look different in different acts.

The waypoint menu is the original `waygatebackground.dc6` plus the five act
icons from `waygateicons.dc6`.

Usage:
    python tools/import_d2r_waypoint_art.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))

import d2r_dc6 as dc6  # noqa: E402
import d2r_dcc as dcc  # noqa: E402

SOURCE = Path(r"C:\Users\Saint\Desktop\d2\d2r extract\data")
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "assets" / "d2survivors" / "ui"
ART_OUT = OUT / "waypoints"
MANIFEST = ROOT / "src" / "app" / "d2survivors" / "d2-waypoint-art.generated.ts"

MENU_ART = (
    ("waygatebackground", "waygatebackground.png"),
    ("waygateicons", "waygateicons.png"),
    ("waygatetabs", "waygatetabs.png"),
    ("expwaygatetabs", "expwaygatetabs.png"),
)

# (act, object token) pairs the level list actually uses. The token is the
# object's folder in data/global/objects; the act picks its palette.
WAYPOINT_OBJECTS = (
    (1, "wn"),   # act 1 wilderness waypoint
    (1, "wi"),   # inner hell: the Catacombs
    (2, "wm"),   # act 2 desert waypoint
    (2, "qm"),   # act 2 sewers
    (2, "w7"),   # cellar: the Arcane Sanctuary
    (2, "yi"),   # desert valley: Tal Rasha's Tomb
    (3, "wz"),   # act 3 jungle / Kurast waypoint
    (3, "ql"),   # Travincal
    (3, "wi"),   # inner hell: the Durance of Hate
    (4, "wv"),   # act 4 outside waypoint
    (5, "5a"),   # act 5 snowy wilderness
    (5, "5o"),   # act 5 ice caves
    (5, "8y"),   # Baal's waypoint: the Worldstone Keep
)


def load_palette(source: Path, act: int) -> list[tuple[int, int, int]]:
    raw = dc6.load_palette(source / "global" / "palette" / f"act{act}" / "pal.dat")
    return [(red, green, blue) for blue, green, red in raw]


def import_menu_art(source: Path) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    palette = load_palette(source, 1)
    for stem, filename in MENU_ART:
        path = source / "global" / "ui" / "menu" / f"{stem}.dc6"
        if not path.exists():
            print(f"missing {path}")
            continue
        image = dc6.render(path, palette).convert("RGBA")
        image.save(OUT / filename, "PNG", optimize=True)
        print(f"wrote {filename} ({image.width}x{image.height})")


def import_act_icons(source: Path) -> dict[int, str]:
    """waygateicons.dc6 holds one 30x30 crest per act."""
    path = source / "global" / "ui" / "menu" / "waygateicons.dc6"
    icons: dict[int, str] = {}
    if not path.exists():
        print(f"missing {path}")
        return icons
    palette = load_palette(source, 1)
    frames = dc6.parse(path.read_bytes())["frames"]
    ART_OUT.mkdir(parents=True, exist_ok=True)
    for index, frame in enumerate(frames[:5]):
        image = dc6.frame_image(frame, palette).convert("RGBA")
        box = image.getbbox()
        if box:
            image = image.crop(box)
        name = f"act{index + 1}.png"
        image.save(ART_OUT / name, "PNG", optimize=True)
        icons[index + 1] = f"assets/d2survivors/ui/waypoints/{name}"
    print(f"wrote {len(icons)} act waypoint icons")
    return icons


def load_object(
    source: Path,
    token: str,
    suffix: str,
    palette: list[tuple[int, int, int]],
    folder: str = "tr",
) -> list[Image.Image]:
    prefix = f"{token}{folder}"
    path = source / "global" / "objects" / token / folder / f"{prefix}lit{suffix}.dcc"
    if not path.exists():
        print(f"missing {path}")
        return []
    header = dcc.parse(path.read_bytes())
    direction = header["dirs"][0]
    return [
        dcc.frame_image(bitmap, frame["width"], frame["height"], palette)
        for frame, bitmap in zip(direction["frames"], direction["bitmaps"])
    ]


def compose(frames: list[Image.Image], cell_width: int, cell_height: int) -> Image.Image:
    """Lay the object's frames out in one strip, bottom centred so it stands still."""
    strip = Image.new("RGBA", (cell_width * len(frames), cell_height), (0, 0, 0, 0))
    for index, image in enumerate(frames):
        x = index * cell_width + (cell_width - image.width) // 2
        y = cell_height - image.height
        strip.alpha_composite(image, (x, y))
    return strip


def import_waypoint_objects(source: Path) -> dict[str, dict[str, object]]:
    ART_OUT.mkdir(parents=True, exist_ok=True)
    art: dict[str, dict[str, object]] = {}
    for act, token in WAYPOINT_OBJECTS:
        key = f"a{act}-{token}"
        palette = load_palette(source, act)
        # The burning braziers are the `s1` state; `tr`'s "on" frames are the same
        # unlit stone, which made a lit waypoint that never looked lit.
        lit = load_object(source, token, "onhth", palette, "s1") or load_object(source, token, "onhth", palette)
        unlit = load_object(source, token, "nuhth", palette)
        if not lit:
            continue
        cell_width = max(image.width for image in lit)
        cell_height = max(image.height for image in lit)
        lit_strip = compose(lit, cell_width, cell_height)
        unlit_image = unlit[0] if unlit else lit[0]
        lit_name = f"{key}-lit.png"
        unlit_name = f"{key}-unlit.png"
        lit_strip.save(ART_OUT / lit_name, "PNG", optimize=True)
        unlit_image.save(ART_OUT / unlit_name, "PNG", optimize=True)
        art[key] = {
            "src": f"assets/d2survivors/ui/waypoints/{lit_name}",
            "unlitSrc": f"assets/d2survivors/ui/waypoints/{unlit_name}",
            "frames": len(lit),
            "cellWidth": cell_width,
            "cellHeight": cell_height,
        }
        print(f"wrote {key} ({cell_width}x{cell_height} cell, {len(lit)} lit frames)")
    return art


def write_manifest(art: dict[str, dict[str, object]], icons: dict[int, str]) -> None:
    lines = [
        "/* Generated by tools/import_d2r_waypoint_art.py - do not edit by hand. */",
        "",
        "export interface D2WaypointArt {",
        "  src: string;",
        "  unlitSrc: string;",
        "  frames: number;",
        "  cellWidth: number;",
        "  cellHeight: number;",
        "}",
        "",
        "export const D2_WAYPOINT_ART: Readonly<Record<string, D2WaypointArt>> = {",
    ]
    for key, entry in art.items():
        lines.append(
            f'  "{key}": {{ src: "{entry["src"]}", unlitSrc: "{entry["unlitSrc"]}", '
            f'frames: {entry["frames"]}, cellWidth: {entry["cellWidth"]}, cellHeight: {entry["cellHeight"]} }},'
        )
    lines.append("};")
    lines.append("")
    lines.append("export const D2_WAYPOINT_ACT_ICONS: Readonly<Record<number, string>> = {")
    for act, src in sorted(icons.items()):
        lines.append(f'  {act}: "{src}",')
    lines.append("};")
    lines.append("")
    MANIFEST.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {MANIFEST.relative_to(ROOT)}")


def main() -> int:
    import_menu_art(SOURCE)
    icons = import_act_icons(SOURCE)
    art = import_waypoint_objects(SOURCE)
    write_manifest(art, icons)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
