"""Prebake each area's chest stands onto its own map.

The level's crates used to be rolled the moment the hero stepped into an area,
all of them around wherever he happened to land: the floor looked furnished for
the camera instead of for the place. This tool reads what build_d2_worlds.py
already exports for every area -- the walkable diamond, the arrival point and the
collision mask -- and picks a fixed handful of stands on its floor: open ground
tucked against the trees, rocks and walls that line it, off the arrival point and
spread apart. The client reads the table instead of rolling dice, so a map's
chests are in the same places on every visit.

Usage:
    python tools/build_d2_chests.py              # rewrite the generated table
"""

from __future__ import annotations

import json
import random
import re
import struct
import zlib
from pathlib import Path

import numpy as np
from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
WORLD_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
WORLD_MANIFEST = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-worlds.generated.ts"
GENERATED_TS = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-chests.generated.ts"

# A town is sanctuary: its floor holds no crates, so it is left out of the bake.
TOWN_AREAS = frozenset({
    "Rogue Encampment", "Lut Gholein", "Kurast Docks", "Pandemonium Fortress", "Harrogath",
})

# How finely the floor is sampled, and how far inside its rim a stand may sit.
GRID_STEP = 48
RIM_SHARE = 0.94
# The chest's own footprint has to be clear of scenery.
FOOTPRINT = 26
# The hero's arrival point stays clear, so entering never lands him on a crate.
SPAWN_CLEARANCE = 520
# Two stands are kept apart, so no area reads as a row of boxes.
SPACING = 520
# Scenery near the stand is what makes it look placed: a chest in the open
# middle of a field is the one that looks rolled.
NEAR_RING = (30, 132)
# Some lids are locked; the same stand is locked on every visit.
LOCKED_SHARE = 0.4
MIN_CHESTS = 4
MAX_CHESTS = 6


def load_worlds() -> list[tuple[str, str]]:
    """Every area and slug the client knows, in manifest order."""
    text = WORLD_MANIFEST.read_text(encoding="utf-8")
    return [
        (match.group(1), match.group(2))
        for match in re.finditer(r'\barea: "([^"]+)",\s*slug: "([^"]+)"', text)
    ]


def slug_seed(slug: str) -> int:
    seed = 0
    for char in slug:
        seed = (seed * 31 + ord(char)) & 0xFFFFFFFF
    return seed or 1


def blocked_prefix(blocked: np.ndarray) -> np.ndarray:
    """An integral image, so an area of the mask is one subtraction."""
    height, width = blocked.shape
    prefix = np.zeros((height + 1, width + 1), dtype=np.int64)
    prefix[1:, 1:] = np.cumsum(np.cumsum(blocked.astype(np.int64), axis=0), axis=1)
    return prefix


def block_count(prefix: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> int:
    """Blocked pixels in the inclusive box, clamped to the mask."""
    height, width = prefix.shape[0] - 1, prefix.shape[1] - 1
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(width - 1, x1), min(height - 1, y1)
    if x1 < x0 or y1 < y0:
        return 0
    return int(
        prefix[y1 + 1, x1 + 1] - prefix[y0, x1 + 1] - prefix[y1 + 1, x0] + prefix[y0, x0]
    )


def chest_count(walkable: dict) -> int:
    span = float(walkable["halfWidth"]) * float(walkable["halfHeight"])
    extra = int(round(span / (2600.0 * 2600.0)))
    return MIN_CHESTS + max(0, min(MAX_CHESTS - MIN_CHESTS, extra))


def load_blocked(layout_path: Path, slug: str, width: int, height: int) -> np.ndarray:
    """The mask the client itself walks on: the packed bits the game loads.

    The PNG beside it is only the build's picture of that mask and can be left
    behind by a later rebuild of the area, so reading it put stands on walls the
    client had since drawn. The packed file is the one the game reads.
    """
    packed_path = layout_path.with_name(f"{slug}-walls-collision.bin")
    if packed_path.is_file():
        raw = packed_path.read_bytes()
        mask_width, mask_height = struct.unpack("<II", raw[:8])
        bits = np.unpackbits(np.frombuffer(zlib.decompress(raw[8:]), dtype=np.uint8),
                             bitorder="little")
        blocked = bits[: mask_width * mask_height].reshape(mask_height, mask_width).astype(bool)
    else:
        blocked = np.asarray(Image.open(layout_path.with_name(f"{slug}-walls-collision.png"))
                             .convert("L")) > 0
    if blocked.shape != (height, width):
        # A mask of another size cannot be read cell for cell; refuse rather than
        # pick stands against the wrong ground.
        raise ValueError(f"{slug}: mask {blocked.shape} does not match the map {(height, width)}")
    return blocked


def painted_floor(ground_path: Path, width: int, height: int) -> np.ndarray:
    """Where the ground picture is painted at all.

    A cave's map is one big diamond, but only the rooms on it are floor: the
    black between them is no ground the hero can stand on, and a crate left
    there stands inside the rock. The exported picture keeps that black
    transparent, so its alpha channel is exactly the floor a player can see.
    """
    if not ground_path.is_file():
        return np.ones((height, width), dtype=bool)
    alpha = Image.open(ground_path).convert("RGBA").getchannel("A")
    if alpha.size != (width, height):
        alpha = alpha.resize((width, height), Image.NEAREST)
    return np.asarray(alpha) > 127


def stands_for(slug: str, layout: dict, blocked: np.ndarray,
               painted: np.ndarray | None = None) -> list[dict]:
    walkable = layout["walkable"]
    spawn = layout.get("spawn") or {"x": walkable["x"], "y": walkable["y"]}
    prefix = blocked_prefix(blocked)
    # An unpainted pixel is ground the hero never sees, so it counts as wall.
    unpainted = None if painted is None else blocked_prefix(~painted)
    rng = random.Random(slug_seed(slug))

    candidates: list[tuple[float, float, float]] = []
    half_width = max(1.0, float(walkable["halfWidth"]) * RIM_SHARE)
    half_height = max(1.0, float(walkable["halfHeight"]) * RIM_SHARE)
    for grid_y in np.arange(walkable["y"] - half_height, walkable["y"] + half_height, GRID_STEP):
        for grid_x in np.arange(walkable["x"] - half_width, walkable["x"] + half_width, GRID_STEP):
            x = float(grid_x) + (rng.random() * 2 - 1) * GRID_STEP * 0.3
            y = float(grid_y) + (rng.random() * 2 - 1) * GRID_STEP * 0.3
            if abs(x - walkable["x"]) / half_width + abs(y - walkable["y"]) / half_height > 1.0:
                continue
            if np.hypot(x - spawn["x"], y - spawn["y"]) < SPAWN_CLEARANCE:
                continue
            ix, iy = int(round(x)), int(round(y))
            if block_count(prefix, ix - FOOTPRINT, iy - FOOTPRINT, ix + FOOTPRINT, iy + FOOTPRINT):
                continue
            if unpainted is not None and block_count(
                unpainted, ix - FOOTPRINT, iy - FOOTPRINT, ix + FOOTPRINT, iy + FOOTPRINT,
            ):
                continue
            near = block_count(prefix, ix - NEAR_RING[1], iy - NEAR_RING[1],
                               ix + NEAR_RING[1], iy + NEAR_RING[1])
            core = block_count(prefix, ix - NEAR_RING[0], iy - NEAR_RING[0],
                               ix + NEAR_RING[0], iy + NEAR_RING[0])
            # A stand that hugs scenery reads as placed; one in open ground does not.
            score = max(0, near - core) + rng.random() * 60.0
            candidates.append((score, x, y))

    # Best first, with the seeded jitter already inside the score, so the pick is
    # a spread over the whole floor: the same on every run, never in one corner.
    candidates.sort(reverse=True)
    stands: list[dict] = []
    wanted = chest_count(walkable)
    for _, x, y in candidates:
        if len(stands) >= wanted:
            break
        if any(np.hypot(spot["x"] - x, spot["y"] - y) < SPACING for spot in stands):
            continue
        spot: dict = {"x": int(round(x)), "y": int(round(y))}
        if rng.random() < LOCKED_SHARE:
            spot["locked"] = True
        stands.append(spot)
    stands.sort(key=lambda spot: (spot["y"], spot["x"]))
    return stands


def write_table(entries: list[dict]) -> None:
    lines = [
        "// Generated by tools/build_d2_chests.py -- do not edit by hand.",
        "// Every area's crates are laid out once, on its own floor, beside the scenery",
        "// that lines it: the same ground holds the same chests on every visit.",
        "",
        "export interface D2WorldChest {",
        "  /** The stand in its map's own pixels, as the layout's points. */",
        "  readonly x: number;",
        "  readonly y: number;",
        "  /** Its lid wants a Key from the pack before it turns. */",
        "  readonly locked?: boolean;",
        "}",
        "",
        "export const D2_WORLD_CHESTS: Readonly<Record<string, readonly D2WorldChest[]>> = {",
    ]
    for entry in entries:
        lines.append(f"  {json.dumps(entry['slug'])}: [")
        for spot in entry["chests"]:
            fields = [f"x: {spot['x']}", f"y: {spot['y']}"]
            if spot.get("locked"):
                fields.append("locked: true")
            lines.append(f"    {{ {', '.join(fields)} }},")
        lines.append("  ],")
    lines.append("};")
    lines.append("")
    GENERATED_TS.write_text("\r\n".join(lines), encoding="utf-8", newline="")
    print(f"table {GENERATED_TS} ({len(entries)} areas, "
          f"{sum(len(entry['chests']) for entry in entries)} chests)")


def main() -> int:
    entries: list[dict] = []
    for area, slug in load_worlds():
        if area in TOWN_AREAS:
            continue
        layout_path = WORLD_ROOT / f"{slug}-walls.json"
        if not layout_path.is_file():
            print(f"{area}: no exported map, skipped")
            continue
        layout = json.loads(layout_path.read_text(encoding="utf-8"))
        width, height = int(layout["imageWidth"]), int(layout["imageHeight"])
        blocked = load_blocked(layout_path, slug, width, height)
        painted = painted_floor(WORLD_ROOT / f"{slug}-ground.png", width, height)
        stands = stands_for(slug, layout, blocked, painted)
        if not stands:
            print(f"{area}: no stand on clear floor, skipped")
            continue
        entries.append({"area": area, "slug": slug, "chests": stands})
        print(f"{area}: {len(stands)} chests")
    write_table(entries)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
