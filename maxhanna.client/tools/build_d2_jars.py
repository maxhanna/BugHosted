"""Find the Act 2 urn/jar sprites and export them as clickable jars.

The Act 2 maps already paint the classic U1-U5 urn DCC props into their wall
atlases. This tool compares those atlas slices with the extracted urn frames,
writes each urn's intact and broken art to src/assets/d2survivors/maps/jars/,
and records every jar's map pixel point in d2-jars.generated.ts so the client
can draw it as a kickable container instead of static wall art.

Usage:
    python tools/build_d2_jars.py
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
JAR_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "jars"
GENERATED_TS = APP_ROOT / "d2-jars.generated.ts"
WORLD_MANIFEST = APP_ROOT / "d2-worlds.generated.ts"
DEFAULT_SOURCES = (
    Path(r"D:/d2/d2r extract/data"),
    Path(r"D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)


def find_source() -> Path:
    for source in DEFAULT_SOURCES:
        if (source / "global" / "palette" / "act2" / "pal.dat").exists():
            return source
    raise SystemExit("D2R extract not found; set DEFAULT_SOURCES in build_d2_jars.py")


def area_slugs() -> list[str]:
    text = WORLD_MANIFEST.read_text(encoding="utf-8")
    slugs: list[str] = []
    for match in re.finditer(r'\bslug: "([^"]+)"', text):
        slug = match.group(1)
        if slug.startswith("a2-") and slug not in slugs:
            slugs.append(slug)
    return slugs


def load_frames(source: Path, token: str, suffix: str, palette) -> list[Image.Image]:
    """Decode every frame of the matching DCC, in animation order."""
    folder = source / "global" / "objects" / token.lower() / "tr"
    files = sorted(folder.glob("*.dcc")) if folder.is_dir() else []
    path = next((candidate for candidate in files if suffix in candidate.name.lower()), None)
    if path is None:
        return []
    animation = tristram.d2r_dcc.parse(path.read_bytes())
    if not animation["dirs"]:
        return []
    direction = animation["dirs"][0]
    frames: list[Image.Image] = []
    for frame, bitmap in zip(direction["frames"], direction["bitmaps"]):
        if not any(bitmap):
            continue
        frames.append(tristram.d2r_dcc.frame_image(
            bitmap, frame["width"], frame["height"], palette,
        ))
    return frames


def main() -> int:
    source = find_source()
    palette = tristram.load_object_palette(
        source, tristram.load_palette(source / "global" / "palette" / "act2" / "pal.dat")
    )
    JAR_ROOT.mkdir(parents=True, exist_ok=True)
    urn_art: dict[int, dict[str, object]] = {}
    jars_by_size: dict[tuple[int, int], list[tuple[int, bytes]]] = {}
    for index in range(1, 6):
        token = f"U{index}"
        intact_frames = load_frames(source, token, "nuhth", palette)
        if not intact_frames:
            intact_frames = load_frames(source, token, "ophth", palette)
        broken_frames = load_frames(source, token, "ophth", palette)
        if not broken_frames:
            broken_frames = intact_frames
        if not intact_frames or not broken_frames:
            raise SystemExit(f"Missing urn frames {token}")
        intact = intact_frames[0]
        broken = broken_frames[-1]
        art = f"assets/d2survivors/maps/jars/a2-jar-{index}.png"
        broken_art = f"assets/d2survivors/maps/jars/a2-jar-{index}-broken.png"
        intact.save(PROJECT_ROOT / "src" / art)
        broken.save(PROJECT_ROOT / "src" / broken_art)
        urn_art[index] = {
            "art": art,
            "width": intact.width,
            "height": intact.height,
            "brokenArt": broken_art,
            "brokenWidth": broken.width,
            "brokenHeight": broken.height,
        }
        seen_frames: set[bytes] = set()
        for frame in [*intact_frames, *broken_frames]:
            raw = frame.tobytes()
            if raw in seen_frames:
                continue
            seen_frames.add(raw)
            jars_by_size.setdefault(frame.size, []).append((index, raw))

    worlds: dict[str, list[dict[str, object]]] = {}
    total = 0
    for slug in area_slugs():
        layout_path = WORLD_ROOT / f"{slug}-walls.json"
        atlas_path = WORLD_ROOT / f"{slug}-walls.png"
        if not layout_path.is_file() or not atlas_path.is_file():
            continue
        layout = json.loads(layout_path.read_text(encoding="utf-8"))
        atlas = Image.open(atlas_path).convert("RGBA")
        found: list[dict[str, object]] = []
        for instance in layout.get("instances", []):
            size = (int(instance["w"]), int(instance["h"]))
            candidates = jars_by_size.get(size)
            if not candidates:
                continue
            sx, sy = int(instance["sx"]), int(instance["sy"])
            slice_image = atlas.crop((sx, sy, sx + size[0], sy + size[1]))
            for index, raw in candidates:
                if slice_image.tobytes() != raw:
                    continue
                art = urn_art[index]
                found.append({
                    "order": int(instance["order"]),
                    "x": round(float(instance["x"]) + size[0] / 2, 2),
                    "y": round(float(instance["y"]) + size[1], 2),
                    "width": art["width"],
                    "height": art["height"],
                    "art": art["art"],
                    "brokenWidth": art["brokenWidth"],
                    "brokenHeight": art["brokenHeight"],
                    "brokenArt": art["brokenArt"],
                    "urn": index,
                })
                break
        if found:
            found.sort(key=lambda jar: int(jar["order"]))
            worlds[slug] = found
            total += len(found)
            print(f"{slug}: {len(found)} jars")

    lines = [
        "// Generated by tools/build_d2_jars.py -- do not edit by hand.",
        "// Act 2 urn/jar sprites found in the wall atlases; each entry is a",
        "// clickable jar entity and the baked wall instance to hide while it lives.",
        "",
        "export interface D2UrnArt {",
        "  readonly art: string;",
        "  readonly width: number;",
        "  readonly height: number;",
        "  readonly brokenArt: string;",
        "  readonly brokenWidth: number;",
        "  readonly brokenHeight: number;",
        "}",
        "",
        "export const D2_URN_ART: Readonly<Record<number, D2UrnArt>> = {",
    ]
    for index in range(1, 6):
        art = urn_art[index]
        lines.append(
            f"  {index}: {{ art: {json.dumps(art['art'])}, width: {art['width']}, "
            f"height: {art['height']}, brokenArt: {json.dumps(art['brokenArt'])}, "
            f"brokenWidth: {art['brokenWidth']}, brokenHeight: {art['brokenHeight']} }},"
        )
    lines.extend([
        "};",
        "",
        "export interface D2WorldJar extends D2UrnArt {",
        "  readonly order: number;",
        "  /** Foot anchor in map pixels. */",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly urn: number;",
        "}",
        "",
        "export const D2_WORLD_JARS: Readonly<Record<string, readonly D2WorldJar[]>> = {",
    ])
    for slug, jars in worlds.items():
        lines.append(f"  {json.dumps(slug)}: [")
        for jar in jars:
            lines.append(
                f"    {{ order: {jar['order']}, x: {jar['x']}, y: {jar['y']}, "
                f"width: {jar['width']}, height: {jar['height']}, "
                f"art: {json.dumps(jar['art'])}, "
                f"brokenWidth: {jar['brokenWidth']}, brokenHeight: {jar['brokenHeight']}, "
                f"brokenArt: {json.dumps(jar['brokenArt'])}, urn: {jar['urn']} }},"
            )
        lines.append("  ],")
    lines.extend(["};", ""])
    GENERATED_TS.write_text("\r\n".join(lines), encoding="utf-8", newline="")
    print(f"table {GENERATED_TS} ({len(worlds)} areas, {total} jars)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
