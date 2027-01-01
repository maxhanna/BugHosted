"""Find baked weapon-rack and armor-stand sprites and export them as kickable props.

The maps paint D2's W1/W2 and A3/A4 rack DCC frames into their wall atlases as
static scenery. This tool matches those atlas slices with the extracted rack
frames, saves the intact and emptied art to src/assets/d2survivors/maps/racks/,
and records every rack's map pixel point in d2-racks.generated.ts so the client
can replace the baked strip with a kickable container.

Usage:
    python tools/build_d2_racks.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from PIL import Image

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import render_d2r_tristram as tristram  # noqa: E402

PROJECT_ROOT = TOOLS.parent
APP_ROOT = PROJECT_ROOT / "src" / "app" / "d2survivors"
WORLD_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
RACK_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "racks"
GENERATED_TS = APP_ROOT / "d2-racks.generated.ts"
WORLD_MANIFEST = APP_ROOT / "d2-worlds.generated.ts"
DEFAULT_SOURCES = (
    Path(r"D:/d2/d2r extract/data"),
    Path(r"D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)

# Object tokens from ObjType: A3/A4 = Armor Stand 1/2, W1/W2 = Weapon Rack 1/2.
RACK_TOKENS = {
    "a3": "armor_stand",
    "a4": "armor_stand",
    "w1": "weapon_rack",
    "w2": "weapon_rack",
}


def find_source() -> Path:
    for source in DEFAULT_SOURCES:
        if (source / "global" / "objects" / "a3" / "tr").is_dir():
            return source
    raise SystemExit("D2R extract not found; set DEFAULT_SOURCES in build_d2_racks.py")


def area_slugs() -> list[str]:
    text = WORLD_MANIFEST.read_text(encoding="utf-8")
    slugs: list[str] = []
    for match in re.finditer(r'\bslug: "([^"]+)"', text):
        slug = match.group(1)
        if slug not in slugs:
            slugs.append(slug)
    return slugs


def load_frame(source: Path, token: str, suffix: str, palette) -> tuple[dict, Image.Image] | None:
    """Decode the most readable frame of one rack DCC file."""
    folder = source / "global" / "objects" / token.lower() / "tr"
    files = sorted(folder.glob("*.dcc")) if folder.is_dir() else []
    path = next((candidate for candidate in files if suffix in candidate.name.lower()), None)
    if path is None:
        return None
    animation = tristram.d2r_dcc.parse(path.read_bytes())
    if not animation["dirs"]:
        return None
    direction = animation["dirs"][0]
    best: tuple[int, dict, bytearray] | None = None
    for frame, bitmap in zip(direction["frames"], direction["bitmaps"]):
        visible = sum(1 for value in bitmap if value)
        if visible and (best is None or visible > best[0]):
            best = (visible, frame, bitmap)
    if best is None:
        return None
    _, frame, bitmap = best
    image = tristram.d2r_dcc.frame_image(bitmap, frame["width"], frame["height"], palette)
    return frame, image


def main() -> int:
    source = find_source()
    palette = tristram.load_object_palette(
        source,
        tristram.load_palette(source / "global" / "palette" / "act3" / "pal.dat"),
    )
    RACK_ROOT.mkdir(parents=True, exist_ok=True)

    art: dict[str, dict[str, object]] = {}
    token_sizes: dict[str, tuple[int, int, bytes]] = {}
    for token in RACK_TOKENS:
        intact = load_frame(source, token, "nuhth", palette)
        empty = load_frame(source, token, "onhth", palette)
        if intact is None or empty is None:
            raise SystemExit(f"Missing rack frames for {token}")
        intact_frame, intact_image = intact
        empty_frame, empty_image = empty
        intact_path = f"assets/d2survivors/maps/racks/{token}-full.png"
        empty_path = f"assets/d2survivors/maps/racks/{token}-empty.png"
        intact_image.save(PROJECT_ROOT / "src" / intact_path)
        empty_image.save(PROJECT_ROOT / "src" / empty_path)
        art[token] = {
            "kind": RACK_TOKENS[token],
            "art": intact_path,
            "width": intact_image.width,
            "height": intact_image.height,
            "offsetX": int(intact_frame["xmin"]),
            "offsetY": int(intact_frame["ymin"]),
            "emptyArt": empty_path,
            "emptyWidth": empty_image.width,
            "emptyHeight": empty_image.height,
            "emptyOffsetX": int(empty_frame["xmin"]),
            "emptyOffsetY": int(empty_frame["ymin"]),
        }
        token_sizes[token] = (intact_image.width, intact_image.height, intact_image.tobytes())

    worlds: dict[str, list[dict[str, object]]] = {}
    total = 0
    for slug in area_slugs():
        layout_path = WORLD_ROOT / f"{slug}-walls.json"
        atlas_path = WORLD_ROOT / f"{slug}-walls.png"
        if not layout_path.is_file() or not atlas_path.is_file():
            continue
        layout = json.loads(layout_path.read_text(encoding="utf-8"))
        atlas = Image.open(atlas_path).convert("RGBA")
        found: dict[tuple[int, int, str], dict[str, object]] = {}
        for instance in layout.get("instances", []):
            size = (int(instance["w"]), int(instance["h"]))
            sx, sy = int(instance["sx"]), int(instance["sy"])
            slice_bytes: bytes | None = None
            for token, (width, height, raw) in token_sizes.items():
                if size != (width, height):
                    continue
                if slice_bytes is None:
                    slice_bytes = atlas.crop((sx, sy, sx + size[0], sy + size[1])).tobytes()
                if slice_bytes != raw:
                    continue
                frame = art[token]
                x = round(float(instance["x"]) - float(frame["offsetX"]), 2)
                y = round(float(instance["y"]) - float(frame["offsetY"]), 2)
                group = (int(round(x)), int(round(y)), token)
                entry = found.get(group)
                if entry is None:
                    entry = {
                        "order": int(instance["order"]),
                        "orders": [int(instance["order"])],
                        "x": x,
                        "y": y,
                        "token": token,
                        "kind": RACK_TOKENS[token],
                    }
                    found[group] = entry
                else:
                    orders = entry["orders"]
                    assert isinstance(orders, list)
                    if int(instance["order"]) not in orders:
                        orders.append(int(instance["order"]))
                break
        if found:
            racks = sorted(found.values(), key=lambda entry: int(entry["order"]))
            worlds[slug] = racks
            total += len(racks)
            print(f"{slug}: {len(racks)} racks")

    lines = [
        "// Generated by tools/build_d2_racks.py -- do not edit by hand.",
        "// Weapon racks and armor stands found in the wall atlases; each entry",
        "// replaces the baked strip with a kickable container entity.",
        "",
        "export type D2RackKind = \"armor_stand\" | \"weapon_rack\";",
        "",
        "export interface D2RackArt {",
        "  readonly kind: D2RackKind;",
        "  readonly art: string;",
        "  readonly width: number;",
        "  readonly height: number;",
        "  readonly offsetX: number;",
        "  readonly offsetY: number;",
        "  readonly emptyArt: string;",
        "  readonly emptyWidth: number;",
        "  readonly emptyHeight: number;",
        "  readonly emptyOffsetX: number;",
        "  readonly emptyOffsetY: number;",
        "}",
        "",
        "export const D2_RACK_ART: Readonly<Record<string, D2RackArt>> = {",
    ]
    for token, entry in art.items():
        lines.append(
            f"  {json.dumps(token)}: {{ kind: {json.dumps(entry['kind'])}, "
            f"art: {json.dumps(entry['art'])}, width: {entry['width']}, "
            f"height: {entry['height']}, offsetX: {entry['offsetX']}, "
            f"offsetY: {entry['offsetY']}, emptyArt: {json.dumps(entry['emptyArt'])}, "
            f"emptyWidth: {entry['emptyWidth']}, emptyHeight: {entry['emptyHeight']}, "
            f"emptyOffsetX: {entry['emptyOffsetX']}, emptyOffsetY: {entry['emptyOffsetY']} }},"
        )
    lines.extend([
        "};",
        "",
        "export interface D2WorldRack {",
        "  readonly order: number;",
        "  /** Baked wall instance orders hidden while this rack is interactive. */",
        "  readonly orders: readonly number[];",
        "  /** Ground anchor in map pixels. */",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly token: string;",
        "  readonly kind: D2RackKind;",
        "}",
        "",
        "export const D2_WORLD_RACKS: Readonly<Record<string, readonly D2WorldRack[]>> = {",
    ])
    for slug, racks in worlds.items():
        lines.append(f"  {json.dumps(slug)}: [")
        for rack in racks:
            orders = ",".join(str(order) for order in rack["orders"])
            lines.append(
                f"    {{ order: {rack['order']}, orders: [{orders}], "
                f"x: {rack['x']}, y: {rack['y']}, "
                f"token: {json.dumps(rack['token'])}, kind: {json.dumps(rack['kind'])} }},"
            )
        lines.append("  ],")
    lines.extend(["};", ""])
    GENERATED_TS.write_text("\n".join(lines), encoding="utf-8", newline="\r\n")
    print(f"table {GENERATED_TS} ({len(worlds)} areas, {total} racks)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
