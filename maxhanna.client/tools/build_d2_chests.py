"""Prebake each area's chest stands onto its own map.

The level's crates used to be rolled the moment the hero stepped into an area,
all of them around wherever he happened to land: the floor looked furnished for
the camera instead of for the place. This tool reads what build_d2_worlds.py
already exports for every area -- the walkable diamond, the arrival point and the
collision mask -- and picks a fixed handful of stands on its floor: open ground
tucked against the trees, rocks and walls that line it, off the arrival point and
spread apart. Every stand is on painted ground and connected to the area's
arrival point, so the hero can always walk to it. The client reads the table
instead of rolling dice, so a map's chests are in the same places on every visit.

Usage:
    python tools/build_d2_chests.py              # rewrite the generated table
"""

from __future__ import annotations

import json
import math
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
# The reachability grid matches the client's floor probes, so a chest is never
# picked on black ground or behind a wall that cuts it off from the arrival point.
FLOOR_STEP = 24
CLEARANCE = 12
COLLISION_PROBES = (
    (0, 0), (1, 0), (-1, 0), (0, 1), (0, -1),
    (0.707, 0.707), (-0.707, 0.707), (0.707, -0.707), (-0.707, -0.707),
)
# Coarse mask used only to score stands beside scenery.
COARSE_STEP = 16


def load_worlds() -> list[tuple[str, str]]:
    """Every area and slug the client knows, in manifest order.

    Two area names can share one exported map, so keep each slug once.
    """
    text = WORLD_MANIFEST.read_text(encoding="utf-8")
    worlds: list[tuple[str, str]] = []
    seen: set[str] = set()
    for match in re.finditer(r'\barea: "([^"]+)",\s*slug: "([^"]+)"', text):
        slug = match.group(2)
        if slug in seen:
            continue
        seen.add(slug)
        worlds.append((match.group(1), slug))
    return worlds


def slug_seed(slug: str) -> int:
    seed = 0
    for char in slug:
        seed = (seed * 31 + ord(char)) & 0xFFFFFFFF
    return seed or 1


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


def load_painted(ground_path: Path) -> np.ndarray | None:
    """The ground picture's alpha at its own pixels.

    A cave's map is one big diamond, but only the rooms on it are floor: the
    black between them is no ground the hero can stand on, and a crate left
    there stands inside the rock. The exported picture keeps that black
    transparent, so its alpha channel is exactly the floor a player can see.
    """
    if not ground_path.is_file():
        return None
    alpha = Image.open(ground_path).convert("RGBA").getchannel("A")
    return np.asarray(alpha) > 127


def painted_at(painted: np.ndarray | None, width: int, height: int, x: float, y: float) -> bool:
    """Whether the layout point falls on painted ground."""
    if painted is None:
        return True
    ground_height, ground_width = painted.shape
    ground_x = int(x * ground_width / width)
    ground_y = int(y * ground_height / height)
    if ground_x < 0 or ground_y < 0 or ground_x >= ground_width or ground_y >= ground_height:
        return False
    return bool(painted[ground_y, ground_x])


def painted_box(
    painted: np.ndarray | None, width: int, height: int,
    x0: int, y0: int, x1: int, y1: int,
) -> bool:
    """Whether the layout box is mostly painted ground.

    The ground pictures have a few stray transparent pixels inside real floor.
    A high coverage share keeps those from rejecting good floor while a black
    void or the rim next to it still fails.
    """
    if painted is None:
        return True
    ground_height, ground_width = painted.shape
    ground_x0 = max(0, int(math.floor(x0 * ground_width / width)))
    ground_x1 = min(ground_width - 1, int(math.ceil(x1 * ground_width / width)))
    ground_y0 = max(0, int(math.floor(y0 * ground_height / height)))
    ground_y1 = min(ground_height - 1, int(math.ceil(y1 * ground_height / height)))
    if ground_x0 > ground_x1 or ground_y0 > ground_y1:
        return False
    box = painted[ground_y0:ground_y1 + 1, ground_x0:ground_x1 + 1]
    return float(box.mean()) >= 0.88


def blocked_box(
    blocked: np.ndarray, x0: int, y0: int, x1: int, y1: int,
) -> bool:
    """Whether any collision pixel in the layout box is blocked."""
    height, width = blocked.shape
    bx0, by0 = max(0, x0), max(0, y0)
    bx1, by1 = min(width - 1, x1), min(height - 1, y1)
    if bx1 < bx0 or by1 < by0:
        return False
    return bool(blocked[by0:by1 + 1, bx0:bx1 + 1].any())


def coarse_block_count(
    coarse: np.ndarray, x0: int, y0: int, x1: int, y1: int,
) -> int:
    """Blocked samples in the inclusive layout box."""
    height, width = coarse.shape
    cx0 = max(0, x0 // COARSE_STEP)
    cy0 = max(0, y0 // COARSE_STEP)
    cx1 = min(width - 1, x1 // COARSE_STEP)
    cy1 = min(height - 1, y1 // COARSE_STEP)
    if cx1 < cx0 or cy1 < cy0:
        return 0
    return int(coarse[cy0:cy1 + 1, cx0:cx1 + 1].sum())


def reachable_floor(
    slug: str, layout: dict, blocked: np.ndarray, painted: np.ndarray | None,
) -> tuple[np.ndarray, int] | None:
    """Mark the walkable cells connected to the area's arrival point.

    A cell is floor only when the diamond holds it, the hero's footprint clears
    the collision mask and the ground there is painted. The flood starts at the
    area spawn, so islands behind walls and black void stay unreachable.
    """
    walkable = layout["walkable"]
    height, width = blocked.shape
    half_width = max(1.0, float(walkable["halfWidth"]))
    half_height = max(1.0, float(walkable["halfHeight"]))
    step = FLOOR_STEP
    columns = width // step + 1
    rows = height // step + 1
    xs = np.arange(columns, dtype=np.float64)[None, :] * step
    ys = np.arange(rows, dtype=np.float64)[:, None] * step
    share = (
        np.abs(xs - float(walkable["x"])) / half_width
        + np.abs(ys - float(walkable["y"])) / half_height
    )
    floor = np.broadcast_to(share <= 1.0, (rows, columns)).copy()
    paint_votes = np.zeros((rows, columns), dtype=np.int32)
    center_painted = np.ones((rows, columns), dtype=bool)
    for offset_x, offset_y in COLLISION_PROBES:
        probe_x = np.rint(xs + offset_x * CLEARANCE).astype(np.int32)
        probe_y = np.rint(ys + offset_y * CLEARANCE).astype(np.int32)
        valid = (
            (probe_x >= 0) & (probe_x < width)
            & (probe_y >= 0) & (probe_y < height)
        )
        floor &= valid
        safe_x = np.clip(probe_x, 0, width - 1)
        safe_y = np.clip(probe_y, 0, height - 1)
        floor &= ~blocked[safe_y, safe_x]
        if painted is not None:
            ground_height, ground_width = painted.shape
            ground_x = np.clip((probe_x * ground_width / width).astype(np.int32), 0, ground_width - 1)
            ground_y = np.clip((probe_y * ground_height / height).astype(np.int32), 0, ground_height - 1)
            painted_probe = painted[ground_y, ground_x]
            paint_votes += painted_probe.astype(np.int32)
            if offset_x == 0 and offset_y == 0:
                center_painted = painted_probe
    if painted is not None:
        # Allow isolated stray transparent pixels but never a black void.
        floor &= center_painted & (paint_votes >= 5)
    if not floor.any():
        return None
    spawn = layout.get("spawn") or {"x": walkable["x"], "y": walkable["y"]}
    starts = [(spawn.get("x", walkable["x"]), spawn.get("y", walkable["y"])),
              (walkable["x"], walkable["y"])]
    for start_x, start_y in starts:
        column = min(max(int(round(float(start_x) / step)), 0), columns - 1)
        row = min(max(int(round(float(start_y) / step)), 0), rows - 1)
        start: int | None = None
        if floor[row, column]:
            start = row * columns + column
        else:
            for radius in range(1, 13):
                for offset_y in range(-radius, radius + 1):
                    if start is not None:
                        break
                    for offset_x in range(-radius, radius + 1):
                        next_column = column + offset_x
                        next_row = row + offset_y
                        if next_column < 0 or next_row < 0 or next_column >= columns or next_row >= rows:
                            continue
                        if floor[next_row, next_column]:
                            start = next_row * columns + next_column
                            break
                if start is not None:
                    break
        if start is None:
            continue
        reached = np.zeros((rows, columns), dtype=bool)
        reached[start // columns, start % columns] = True
        queue = [start]
        while queue:
            cell = queue.pop()
            cell_column = cell % columns
            cell_row = cell // columns
            for next_column, next_row in (
                (cell_column + 1, cell_row), (cell_column - 1, cell_row),
                (cell_column, cell_row + 1), (cell_column, cell_row - 1),
            ):
                if next_column < 0 or next_row < 0 or next_column >= columns or next_row >= rows:
                    continue
                if reached[next_row, next_column] or not floor[next_row, next_column]:
                    continue
                reached[next_row, next_column] = True
                queue.append(next_row * columns + next_column)
        return reached, step
    print(f"{slug}: no reachable painted floor from its arrival point")
    return None


def stands_for(
    slug: str, layout: dict, blocked: np.ndarray, painted: np.ndarray | None,
) -> list[dict]:
    walkable = layout["walkable"]
    spawn = layout.get("spawn") or {"x": walkable["x"], "y": walkable["y"]}
    floor = reachable_floor(slug, layout, blocked, painted)
    if floor is None:
        return []
    reached, floor_step = floor
    floor_rows, floor_columns = reached.shape
    coarse = blocked[::COARSE_STEP, ::COARSE_STEP]
    rng = random.Random(slug_seed(slug))

    def is_reached(x: float, y: float) -> bool:
        column = int(round(x / floor_step))
        row = int(round(y / floor_step))
        return (
            0 <= column < floor_columns and 0 <= row < floor_rows
            and bool(reached[row, column])
        )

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
            if not is_reached(ix, iy):
                continue
            if not painted_at(painted, layout["imageWidth"], layout["imageHeight"], ix, iy):
                continue
            # An unpainted pixel is ground the hero never sees, so it counts as wall.
            if blocked_box(blocked, ix - FOOTPRINT, iy - FOOTPRINT, ix + FOOTPRINT, iy + FOOTPRINT):
                continue
            if not painted_box(painted, layout["imageWidth"], layout["imageHeight"],
                               ix - FOOTPRINT, iy - FOOTPRINT, ix + FOOTPRINT, iy + FOOTPRINT):
                continue
            near = coarse_block_count(coarse, ix - NEAR_RING[1], iy - NEAR_RING[1],
                                      ix + NEAR_RING[1], iy + NEAR_RING[1])
            core = coarse_block_count(coarse, ix - NEAR_RING[0], iy - NEAR_RING[0],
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
        painted = load_painted(WORLD_ROOT / f"{slug}-ground.png")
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
