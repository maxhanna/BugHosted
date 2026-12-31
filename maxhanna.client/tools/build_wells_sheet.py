"""Build well sprite sheets per act and per area type from Diablo II art.

Reads the original well object DCCs from the D2R extract under
``global/objects/<token>/tr`` and writes sheets with three rows: full, half
full, and empty.

Outputs:

* ``assets/d2survivors/objects/well-act1.png`` .. ``well-act5.png``
* ``assets/d2survivors/objects/well-town.png`` .. ``well-temple.png``
* ``src/app/d2survivors/d2-well-assets.generated.ts``

Usage:
    python tools/build_wells_sheet.py
    python tools/build_wells_sheet.py --source "D:/d2r extract/data"
"""

from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path

from PIL import Image, ImageEnhance

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCES = (
    Path(r"D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)
ASSET_DIR = Path("assets/d2survivors/objects")
ASSET_NAME = "well-act{act}.png"
TYPE_ASSET_NAME = "well-{kind}.png"
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-well-assets.generated.ts"

CELL_WIDTH = 160
CELL_HEIGHT = 128
FULL_ROW = 0
HALF_ROW = 1
EMPTY_ROW = 2

#: Act -> the original well object token. Act I uses Fountain 1 (F3), as the
#: objects.txt entry. Act II is the desert/tomb well, Act III the overgrown
#: stone well, Act IV the hell fountain, Act V the snowy expansion well.
ACT_WELL_TOKENS = {
    1: "F3",
    2: "F4",
    3: "F5",
    4: "F6",
    5: "8x",
}

#: Area type -> original well token from objects.txt.
#: Town: Fountain 1 (F3). Sewer: indoor basin Fountain 6 (zc, the "cathedralwell
#: act 1 inside" token; objects.txt has no separate sewer well token). Tomb:
#: TombWell (hu). Icy cave: WellIceCave (5x). Temple: WellTemple (5q).
TYPE_WELL_TOKENS = {
    "town": ("F3", "town"),
    "sewer": ("zc", "sewer"),
    "tomb": ("hu", "tomb"),
    "iceCave": ("5x", "ice-cave"),
    "temple": ("5q", "temple"),
}


def find_source() -> Path:
    for source in DEFAULT_SOURCES:
        if (source / "global" / "excel" / "objects.txt").exists():
            return source
    raise SystemExit("D2R extract not found; pass --source")


def load_units_palette(path: Path) -> list[tuple[int, int, int]]:
    return [(red, green, blue) for blue, green, red in dcc.load_palette(path)]


def animation_frames(path: Path, palette: list[tuple[int, int, int]]) -> list[Image.Image]:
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


def first_frame(path: Path, palette: list[tuple[int, int, int]]) -> Image.Image:
    return animation_frames(path, palette)[0]


def water_mask(frames: list[Image.Image]) -> Image.Image:
    """Mask the animated water surface by comparing every source frame."""
    base = frames[0]
    mask = Image.new("L", base.size, 0)
    pixels = mask.load()
    for y in range(base.height):
        for x in range(base.width):
            pixel = base.getpixel((x, y))
            if any(frame.getpixel((x, y)) != pixel for frame in frames[1:]):
                pixels[x, y] = 255
    return mask


def fit_frame(
    sprite: Image.Image,
    mask: Image.Image | None = None,
) -> tuple[Image.Image, float, Image.Image | None]:
    box = sprite.getbbox()
    if not box:
        raise SystemExit("a well frame draws no visible pixels")
    cut = sprite.crop(box)
    scale = min(1.0, CELL_WIDTH / cut.width, CELL_HEIGHT / cut.height)
    width = max(1, round(cut.width * scale))
    height = max(1, round(cut.height * scale))
    if scale != 1.0:
        cut = cut.resize((width, height), Image.LANCZOS)
    cell = Image.new("RGBA", (CELL_WIDTH, CELL_HEIGHT), (0, 0, 0, 0))
    offset = ((CELL_WIDTH - width) // 2, CELL_HEIGHT - height)
    cell.alpha_composite(cut, offset)
    fitted_mask = None
    if mask is not None:
        mask_cut = mask.crop(box)
        if scale != 1.0:
            mask_cut = mask_cut.resize((width, height), Image.NEAREST)
        fitted_mask = Image.new("L", (CELL_WIDTH, CELL_HEIGHT), 0)
        fitted_mask.paste(mask_cut, offset)
    return cell, scale, fitted_mask


def depleted_frame(filled: Image.Image) -> Image.Image:
    dim = ImageEnhance.Color(filled).enhance(0.3)
    dim = ImageEnhance.Brightness(dim).enhance(0.5)
    dim.putalpha(filled.getchannel("A"))
    return dim


def fill_small_water_holes(water: Image.Image, max_area: int = 24) -> Image.Image:
    """Close tiny gaps left where pixels do not change between frames.

    Large holes, such as the basin pillar in the sewer fountain, stay open.
    """
    mask = water.copy()
    x0, y0, x1, y1 = mask.getbbox()
    pixels = mask.load()
    seen: set[tuple[int, int]] = set()
    for y in range(y0, y1):
        for x in range(x0, x1):
            if pixels[x, y] or (x, y) in seen:
                continue
            queue = deque([(x, y)])
            seen.add((x, y))
            component: list[tuple[int, int]] = []
            touches_edge = False
            while queue:
                px, py = queue.popleft()
                component.append((px, py))
                if px == x0 or px == x1 - 1 or py == y0 or py == y1 - 1:
                    touches_edge = True
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = px + dx, py + dy
                    if not (x0 <= nx < x1 and y0 <= ny < y1):
                        continue
                    if pixels[nx, ny] or (nx, ny) in seen:
                        continue
                    seen.add((nx, ny))
                    queue.append((nx, ny))
            if not touches_edge and len(component) <= max_area:
                for px, py in component:
                    pixels[px, py] = 255
    return mask


def half_full_frame(
    filled: Image.Image,
    depleted: Image.Image,
    water: Image.Image | None = None,
) -> Image.Image:
    """Keep the full stone rim, dry out the basin above the water and lower it."""
    if water is None or not water.getbbox():
        half = Image.blend(filled, depleted, 0.5)
        half.putalpha(filled.getchannel("A"))
        return half
    basin = fill_small_water_holes(water)
    x0, y0, x1, y1 = basin.getbbox()
    centre_x = (x0 + x1 - 1) / 2
    centre_y = (y0 + y1 - 1) / 2
    radius_x = (x1 - x0) / 2
    radius_y = (y1 - y0) / 2
    # The lower water surface is a smaller oval shifted toward the basin front.
    low_x = centre_x
    low_y = centre_y + radius_y * 0.24
    low_rx = radius_x * 0.80
    low_ry = radius_y * 0.62
    half = filled.copy()
    dry = ImageEnhance.Brightness(depleted).enhance(0.78)
    exposed = Image.new("L", filled.size, 0)
    exposed_pixels = exposed.load()
    glint_arc = Image.new("L", filled.size, 0)
    glint_pixels = glint_arc.load()
    water_pixels = basin.load()
    for y in range(y0, y1):
        for x in range(x0, x1):
            if not water_pixels[x, y]:
                continue
            dx = (x - low_x) / low_rx
            dy = (y - low_y) / low_ry
            distance = dx * dx + dy * dy
            if distance > 1.0:
                exposed_pixels[x, y] = 255
            elif distance > 0.80 and y <= low_y + 1:
                # A thin curved glint marks the new waterline at the back edge.
                glint_pixels[x, y] = water_pixels[x, y]
    half.paste(dry, (0, 0), exposed)
    glint = ImageEnhance.Brightness(filled).enhance(1.7)
    half = Image.composite(glint, half, glint_arc)
    half.putalpha(filled.getchannel("A"))
    return half


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=None, help="the D2R extract's data folder")
    args = parser.parse_args()
    source = args.source or find_source()
    palette = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")

    output_dir = PROJECT_ROOT / "src" / ASSET_DIR
    output_dir.mkdir(parents=True, exist_ok=True)
    def build_sheet(act: int, token: str, name: str, label: str) -> str:
        folder = source / "global" / "objects" / token / "tr"
        path = folder / f"{token}trlitnuhth.dcc"
        if not path.is_file():
            exact = [item for item in folder.glob("*.dcc")
                     if item.name.lower() == f"{token.lower()}trlitnuhth.dcc"]
            fallbacks = exact or sorted(folder.glob("*.dcc"))
            if not fallbacks:
                raise SystemExit(f"{label} ({token}) has no DCC under {folder}")
            path = fallbacks[0]
        frames = animation_frames(path, palette)
        filled, scale, water = fit_frame(frames[0], water_mask(frames))
        depleted = depleted_frame(filled)
        half = half_full_frame(filled, depleted, water)
        sheet = Image.new("RGBA", (CELL_WIDTH, CELL_HEIGHT * 3), (0, 0, 0, 0))
        sheet.alpha_composite(filled, (0, FULL_ROW * CELL_HEIGHT))
        sheet.alpha_composite(half, (0, HALF_ROW * CELL_HEIGHT))
        sheet.alpha_composite(depleted, (0, EMPTY_ROW * CELL_HEIGHT))
        output = output_dir / name
        sheet.save(output, "PNG", optimize=True)
        print(f"{label} well {token}: scale {scale:.2f}, {path.name} -> {name} ({output.stat().st_size} bytes)")
        return f"{ASSET_DIR.as_posix()}/{name}"

    entries: list[tuple[int, str]] = []
    for act, token in sorted(ACT_WELL_TOKENS.items()):
        name = ASSET_NAME.format(act=act)
        entries.append((act, build_sheet(act, token, name, f"act {act}")))

    type_entries: list[tuple[str, str]] = []
    for kind, (token, slug) in TYPE_WELL_TOKENS.items():
        name = TYPE_ASSET_NAME.format(kind=slug)
        type_entries.append((kind, build_sheet(0, token, name, kind)))

    lines = [
        "// Generated by tools/build_wells_sheet.py. Do not edit by hand.",
        "// Well sheets: full row 0, half full row 1, empty row 2.",
        "",
        "export type D2WellArtType = \"town\" | \"sewer\" | \"tomb\" | \"iceCave\" | \"temple\";",
        "",
        "export interface D2WellArt {",
        "  readonly path: string;",
        "  readonly fullRow: number;",
        "  readonly halfRow: number;",
        "  readonly halfFullRow: number;",
        "  readonly emptyRow: number;",
        "  /** Alias of fullRow. */",
        "  readonly filledRow: number;",
        "  /** Alias of emptyRow. */",
        "  readonly depletedRow: number;",
        "}",
        "",
        "export const D2_WELL_FRAME = {",
        f"  width: {CELL_WIDTH},",
        f"  height: {CELL_HEIGHT},",
        "} as const;",
        "",
        "export const D2_WELL_ART: Readonly<Record<number, D2WellArt>> = {",
    ]
    for act, path in entries:
        lines.append(
            f'  {act}: {{ path: "{path}", fullRow: {FULL_ROW}, halfRow: {HALF_ROW}, '
            f'halfFullRow: {HALF_ROW}, emptyRow: {EMPTY_ROW}, '
            f'filledRow: {FULL_ROW}, depletedRow: {EMPTY_ROW} }},'
        )
    lines.append("};")
    lines.append("")
    lines.append("export const D2_WELL_TYPE_ART: Readonly<Record<D2WellArtType, D2WellArt>> = {")
    for kind, path in type_entries:
        lines.append(
            f'  {kind}: {{ path: "{path}", fullRow: {FULL_ROW}, halfRow: {HALF_ROW}, '
            f'halfFullRow: {HALF_ROW}, emptyRow: {EMPTY_ROW}, '
            f'filledRow: {FULL_ROW}, depletedRow: {EMPTY_ROW} }},'
        )
    lines.append("};")
    lines.append("")
    GENERATED.write_text("\n".join(lines), encoding="utf-8")
    print(f"well sheets: {len(entries)} acts, {len(type_entries)} area types -> {ASSET_DIR.as_posix()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
