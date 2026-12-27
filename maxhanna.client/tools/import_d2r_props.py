"""Import real Diablo II artwork for the extra scenery prop variants.

The zone container schema names scenery props such as loose boulders, rocks,
dead bodies, goo piles, cocoons, baskets, hollow logs, bone piles and the five
Chaos seals.  They used to map onto the generic chest/urn/corpse rows and were
drawn with chest or jar art.  This tool renders each prop's own original object
DCC (the idle frame with the most pixels) with the unit palette, writes the
PNGs, and records their paths and sizes for the client.

Outputs:
    src/assets/d2survivors/objects/props/<variant>[-n].png
    src/app/d2survivors/d2-props.generated.ts

Usage:
    python tools/import_d2r_props.py
    python tools/import_d2r_props.py --source "D:/d2r extract/data"
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import d2r_dcc  # noqa: E402
import render_d2r_tristram as tristram  # noqa: E402

DEFAULT_SOURCES = (
    Path(r"D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "objects" / "props"
GENERATED_TS = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-props.generated.ts"

# Variant name -> [(object token, output stem), ...].
# Tokens come from the ObjType table in global/excel/objtype.txt:
#   RZ loose boulder, RY loose rock, qo dead body, dg corpse, sx skeleton,
#   y1 hell bone pile, cq hidden stash, GP goo pile, CN cocoon, bd basket,
#   cz hollow log, CT crate, B1 barrel, BX exploding barrel, C1/C2/C3/C5/C6
#   stone caskets, QC tomb sarcophagus, 30..34 Diablo's five Chaos seals.
PROP_TOKENS: dict[str, tuple[tuple[str, str], ...]] = {
    "loose_boulder": (("RZ", "loose-boulder"),),
    "rock": (("RY", "rock"),),
    "dead_body": (("qo", "dead-body"),),
    "corpse": (("dg", "corpse"),),
    "skeleton": (("sx", "skeleton"),),
    "bone_pile": (("y1", "bone-pile"),),
    "stash": (("cq", "stash"),),
    "goo_pile": (("GP", "goo-pile"),),
    "cocoon": (("CN", "cocoon"),),
    "hollow_log": (("cz", "hollow-log"),),
    "basket": (("bd", "basket"),),
    "crate": (("CT", "crate"),),
    "barrel": (("B1", "barrel"),),
    "exploding_barrel": (("BX", "exploding-barrel"),),
    "casket": (
        ("C1", "casket-1"),
        ("C2", "casket-2"),
        ("C3", "casket-3"),
        ("C5", "casket-5"),
        ("C6", "casket-6"),
    ),
    "sarcophagus": (("QC", "sarcophagus"),),
    "chaos_seal": (
        ("30", "chaos-seal-1"),
        ("31", "chaos-seal-2"),
        ("32", "chaos-seal-3"),
        ("33", "chaos-seal-4"),
        ("34", "chaos-seal-5"),
    ),
}

# Display scale applied before saving, relative to the source sprite size.
# Hollow logs are ground clutter, so they render at one third of their source size.
PROP_SCALES: dict[str, float] = {
    "hollow_log": 1 / 3,
}


def find_source() -> Path:
    for source in DEFAULT_SOURCES:
        if (source / "global" / "palette" / "units" / "pal.dat").is_file():
            return source
    raise SystemExit("D2R extract not found; pass --source")


def crop_visible(image: Image.Image) -> Image.Image:
    box = image.getbbox()
    return image.crop(box) if box else image


def load_object_sequence(
    source: Path, token: str, mode: str
) -> list[tuple[dict, bytearray]] | None:
    """Load every frame of one object mode (nu = unused, on = open, op = use)."""
    folder = source / "global" / "objects" / token.lower() / "tr"
    files = sorted(folder.glob("*.dcc")) if folder.is_dir() else []
    suffix = f"{mode.lower()}hth.dcc"
    path = next((candidate for candidate in files
                 if candidate.name.lower().endswith(suffix)), None)
    if path is None:
        return None
    try:
        animation = d2r_dcc.parse(path.read_bytes())
    except Exception:
        return None
    if not animation["dirs"]:
        return None
    direction = animation["dirs"][0]
    return list(zip(direction["frames"], direction["bitmaps"]))


def prop_sequence(source: Path, token: str) -> list[tuple[dict, bytearray]]:
    """Return the use animation, or the unused + opened pair when it is static."""
    operating = load_object_sequence(source, token, "op")
    if operating and len(operating) >= 2:
        return operating
    frames: list[tuple[dict, bytearray]] = []
    for mode in ("nu", "on"):
        sequence = load_object_sequence(source, token, mode)
        if sequence:
            frames.append(sequence[0])
    if not frames and operating:
        frames.append(operating[0])
    if len(frames) == 1:
        frames.append(frames[0])
    return frames


def main_content_bounds(frame: Image.Image) -> tuple[int, int, int, int]:
    """Find the visible bounds of the main sprite, ignoring tiny stray pixels."""
    width, height = frame.size
    alpha = frame.getchannel("A").load()
    seen = bytearray(width * height)
    components: list[tuple[int, int, int, int, int]] = []
    for y in range(height):
        for x in range(width):
            index = y * width + x
            if seen[index] or alpha[x, y] == 0:
                continue
            seen[index] = 1
            stack = [(x, y)]
            area = 0
            min_x = max_x = x
            min_y = max_y = y
            while stack:
                cx, cy = stack.pop()
                area += 1
                min_x = min(min_x, cx)
                max_x = max(max_x, cx)
                min_y = min(min_y, cy)
                max_y = max(max_y, cy)
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if 0 <= nx < width and 0 <= ny < height:
                        neighbor = ny * width + nx
                        if not seen[neighbor] and alpha[nx, ny] != 0:
                            seen[neighbor] = 1
                            stack.append((nx, ny))
            components.append((area, min_x, min_y, max_x + 1, max_y + 1))
    if not components:
        return (0, 0, width, height)
    largest = max(component[0] for component in components)
    kept = [component for component in components if component[0] >= max(8, largest * 0.01)]
    left = min(component[1] for component in kept)
    top = min(component[2] for component in kept)
    right = max(component[3] for component in kept)
    bottom = max(component[4] for component in kept)
    return (left, top, right, bottom)


def render_prop_sheet(
    frames: list[tuple[dict, bytearray]], palette: list[tuple[int, int, int]]
) -> tuple[Image.Image, int, int, int, tuple[int, int, int, int]]:
    """Render frames into one horizontal sheet, keeping their original offsets."""
    if not frames:
        raise ValueError("prop has no frames")
    left = min(frame["xmin"] for frame, _ in frames)
    top = min(frame["ymin"] for frame, _ in frames)
    right = max(frame["xmin"] + frame["width"] for frame, _ in frames)
    bottom = max(frame["ymin"] + frame["height"] for frame, _ in frames)
    placed: list[Image.Image] = []
    for frame, bitmap in frames:
        image = d2r_dcc.frame_image(bitmap, frame["width"], frame["height"], palette)
        canvas = Image.new("RGBA", (right - left, bottom - top), (0, 0, 0, 0))
        canvas.alpha_composite(image, (frame["xmin"] - left, frame["ymin"] - top))
        placed.append(canvas)
    box: tuple[int, int, int, int] | None = None
    for image in placed:
        visible = image.getbbox()
        if not visible:
            continue
        box = visible if box is None else (
            min(box[0], visible[0]), min(box[1], visible[1]),
            max(box[2], visible[2]), max(box[3], visible[3]),
        )
    if box is None:
        raise ValueError("prop frames are empty")
    aligned = [image.crop(box) for image in placed]
    frame_width, frame_height = aligned[0].size
    sheet = Image.new("RGBA", (frame_width * len(aligned), frame_height), (0, 0, 0, 0))
    for index, image in enumerate(aligned):
        sheet.alpha_composite(image, (index * frame_width, 0))
    bounds = main_content_bounds(aligned[0])
    return sheet, frame_width, frame_height, len(aligned), bounds


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=None, help="the D2R extract's data folder")
    args = parser.parse_args()
    source = args.source or find_source()
    palette = tristram.load_object_palette(
        source, tristram.load_palette(source / "global" / "palette" / "act1" / "pal.dat")[:]
    )
    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    entries: dict[str, list[dict[str, object]]] = {}
    for variant, tokens in PROP_TOKENS.items():
        rendered: list[dict[str, object]] = []
        for token, stem in tokens:
            frames = prop_sequence(source, token)
            if not frames:
                raise SystemExit(f"Missing object frames {token} for prop {variant}")
            sheet, frame_width, frame_height, frame_count, bounds = render_prop_sheet(frames, palette)
            scale = PROP_SCALES.get(variant)
            if scale is not None:
                sheet = sheet.resize(
                    (max(1, round(sheet.width * scale)), max(1, round(sheet.height * scale))),
                    Image.Resampling.LANCZOS,
                )
                frame_width = max(1, round(frame_width * scale))
                frame_height = max(1, round(frame_height * scale))
                bounds = tuple(round(value * scale) for value in bounds)
            relative = f"assets/d2survivors/objects/props/{stem}.png"
            sheet.save(PROJECT_ROOT / "src" / relative, "PNG", optimize=True)
            left, top, right, bottom = bounds
            rendered.append({
                "path": relative,
                "width": frame_width,
                "height": frame_height,
                "frames": frame_count,
                "anchorX": (left + right) / 2,
                "anchorY": bottom,
                "visibleWidth": right - left,
                "visibleHeight": bottom - top,
            })
            print(f"{variant} [{token}]: {frame_count} frames of "
                  f"{frame_width}x{frame_height} -> {relative}")
        entries[variant] = rendered

    lines = [
        "// Generated by tools/import_d2r_props.py -- do not edit by hand.",
        "// Real Diablo II object art for the zone schema's extra prop variants.",
        "",
        "export interface D2PropArt {",
        "  readonly path: string;",
        "  readonly width: number;",
        "  readonly height: number;",
        "  readonly frames?: number;",
        "  /** Visible center x and bottom y of the idle frame, from its top-left. */",
        "  readonly anchorX: number;",
        "  readonly anchorY: number;",
        "  readonly visibleWidth: number;",
        "  readonly visibleHeight: number;",
        "}",
        "",
        "export const D2_PROP_ART: Readonly<Record<string, readonly D2PropArt[]>> = {",
    ]
    for variant, arts in entries.items():
        lines.append(f'  "{variant}": [')
        for art in arts:
            frames = f', frames: {art["frames"]}' if "frames" in art else ""
            lines.append(
                f'    {{ path: "{art["path"]}", width: {art["width"]}, '
                f'height: {art["height"]}{frames}, anchorX: {art["anchorX"]}, '
                f'anchorY: {art["anchorY"]}, visibleWidth: {art["visibleWidth"]}, '
                f'visibleHeight: {art["visibleHeight"]} }},'
            )
        lines.append("  ],")
    lines.extend(["};", ""])
    GENERATED_TS.write_text("\n".join(lines), encoding="utf-8")
    print(f"table {GENERATED_TS} ({len(entries)} variants, "
          f"{sum(len(arts) for arts in entries.values())} images)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
