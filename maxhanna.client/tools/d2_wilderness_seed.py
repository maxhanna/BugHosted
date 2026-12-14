"""Lay Diablo II's Act I wilderness from its own tables, on one fixed seed.

Diablo II builds a wilderness area at run time. This tool draws the same plan
for one map seed, `MAP_SEED`, and writes it down, so every client reads the
same maps.

The rules and the draw order come from the reversed retail generator (Diablo 2
Recompilation, `docs/specs/drlg/outdoor.md`, `rng`, `rng/seeds`), checked
bit-exactly against 522 logged outdoor windows:

* **The seed.** `Init(s, v)` is `{low: v, high: 666}`. `Step` is
  `t = low * 0x6AC690C5 + high` in 64 bits, `low` and `high` its two halves.
  `Range(s, n)` steps once and returns `low mod n`; `n < 1` draws nothing.
  The act takes one step of `Init(mapSeed)`; that low word is the level seed
  base, and a level's seed is `Init(base + levelId)`. Nothing before the act
  generator draws. (`rng` steps 1-6, `rng/seeds` steps 3-4.)
* **The ring.** A `DrlgType` 3 level is a grid of 8x8-tile cells; its border is
  a ring of preset pieces, walked from the bottom-left corner up the west side
  (`Levels.txt` `DrlgType`, `SizeX`, `SizeY`, `LevelType`).
* **The border pass** (`outdoor.md` E2). Each ring segment places one edge
  piece on every cell from its start to its end, then the segment's end vertex
  gets a corner piece. The `LvlPrest.txt` `Def` comes from the style table by
  the segment's direction and the vertex type: `Def` 4-7 edge and 8-15 corner
  for wild ground, `Def` 16-17 edge and 18-23 corner for a cliff run. The
  corner index is read from `g_BorderCornerIdx` by the incoming and outgoing
  segment codes; a cliff corner of 19 becomes 19, 20 or 21 by the two vertex
  types.
* **The cliff run** (`outdoor.md` H1a). A run starts where the ring turns from
  up to right, or from left to up, with no seam on either segment, follows the
  ring while it never goes down or left, and types the vertices up to its last
  right-then-down or up-then-right corner. Levels 4-7 mark runs; 2, 3 and 17
  do not.
* **The file rotation** (`outdoor.md` D2). A `Def`'s first use draws
  `RangeB(Files)` and starts at `(draw + 1) % Files`; every use after that
  turns one further. The draw happens even when `Files` is 1.
* **The seam opening** (`outdoor.md` E2). A ring segment that borders another
  outdoor level writes file index 3 (`...o`) and cell bit `0x400` on its middle
  cell, overriding the index the rotation gave it (index 4 on level 17). A
  segment that borders a preset level - a town - places no border pieces and
  opens nothing: the town's own transition strip covers it.
* **The corner flood** (`outdoor.md` E4) covers the cells the ring leaves open
  outside its corners; those get no room.
* **The out rooms** (`outdoor.md` M, `LvlSub.txt`). Inside the ring the engine
  generates plain ground and stamps `Type` 6 records, one roll per record per
  room on the room's own seed, with `Prob<SubTheme>` as the chance. `Type` 4 and
  5 are the waypoint and the shrine, on their own passes with theme 0.

What is still not ported, so the stream is exact only up to the border pass:
the border stamps (`LvlSub` `Type` 0-3 group rewrites), the rivers, the caves,
the roads and the Act I area list. The act link builder is not ported either,
so a seam covers `SEAM_CELLS` cells of the side it shares with its neighbour
(the 3 cells of the logged level 17 seam), not the exact overlap that builder
computes from the map seed.

Usage:
    python tools/d2_wilderness_seed.py            # check one seed draws one plan
    python tools/d2_wilderness_seed.py --write    # write the plan JSON
"""

from __future__ import annotations

import argparse
import csv
import json
from dataclasses import dataclass, field
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
PLAN_PATH = PROJECT_ROOT / "tools" / "d2-levels" / "act1-wilderness-seed1337.json"

#: The one map seed every map is drawn from.  Change it only with a full rebuild.
MAP_SEED = 1337
#: Tiles per DS1 chunk in a wilderness level: the engine's own 8-cell step.
CHUNK_TILES = 8

#: `rng` constants: the step multiplier and the high word of every fresh seed.
MULT = 0x6AC690C5
INIT_HIGH = 666

#: The Act I wilderness levels: `Levels.txt` id, this project's name, and
#: whether the area keeps a waypoint (Blood Moor's SubWaypoint pass is dead).
WILDERNESS_LEVELS: tuple[tuple[int, str, bool], ...] = (
    (2, "Blood Moor", False),
    (3, "Cold Plains", True),
    (4, "Stony Field", True),
    (5, "Dark Wood", True),
    (6, "Black Marsh", True),
    (7, "Tamoe Highland", False),
)

#: Blood Moor is not its `Levels.txt` size: the act link builder writes it as
#: 96x56 or 56x96 tiles (12x7 or 7x12 cells).  This plan keeps one.
SIZE_OVERRIDE: dict[int, tuple[int, int]] = {2: (12, 7)}

#: How many cells of a side a seam covers.  In retail this is the neighbours'
#: overlap, which the act link builder computes from the map seed; it is not
#: ported, so the plan uses the 3 cells of the logged level 17 seam.
SEAM_CELLS = 3

#: Which side each area shares with a neighbour, and whether that neighbour is a
#: preset level (a town).  The act link builder places the areas from the map
#: seed; it is not ported, so the side comes from the act's own map layout: the
#: fields run west to east from the Rogue Encampment, and the Dark Wood lies
#: north of the Stony Field.
SEAMS: dict[str, dict[str, tuple[str, bool]]] = {
    "Blood Moor": {"west": ("Rogue Encampment", True), "east": ("Cold Plains", False)},
    "Cold Plains": {"west": ("Blood Moor", False), "east": ("Stony Field", False)},
    "Stony Field": {"west": ("Cold Plains", False), "north": ("Dark Wood", False)},
    "Dark Wood": {"south": ("Stony Field", False), "east": ("Black Marsh", False)},
    "Black Marsh": {"west": ("Dark Wood", False), "east": ("Tamoe Highland", False)},
    "Tamoe Highland": {"west": ("Black Marsh", False), "east": ("Monastery Gate", True)},
}

#: The ring: side name, its start vertex, and the unit step along it.
#: v0 is the bottom-left corner; the ring walks up the west side first.
SIDES: tuple[tuple[str, int, tuple[int, int]], ...] = (
    ("west", 0, (0, -1)),
    ("north", 1, (1, 0)),
    ("east", 2, (0, 1)),
    ("south", 3, (-1, 0)),
)

#: `g_BorderDirIdx`: a segment's unit step as the table's edge row minus one.
DIR_INDEX: dict[tuple[int, int], int] = {(0, -1): 1, (1, 0): 2, (0, 1): 3, (-1, 0): 0}

#: `g_BorderDefs`: rows 1-12 of the style table, by row and style
#: (0 cliff, 1 wild).  Row `1 + dir` is an edge piece, row `k` a corner piece.
STYLE_TABLE: tuple[tuple[int, int], ...] = (
    (0, 4),    # row 1, edge moving west
    (16, 5),   # row 2, edge moving north
    (17, 6),   # row 3, edge moving east
    (0, 7),    # row 4, edge moving south
    (18, 8),   # row 5, corner
    (19, 9),   # row 6, corner
    (22, 10),  # row 7, corner
    (0, 11),   # row 8, corner
    (0, 12),   # row 9, corner
    (23, 13),  # row 10, corner
    (0, 14),   # row 11, corner
    (0, 15),   # row 12, corner
)
CLIFF_STYLE = 0
WILD_STYLE = 1

#: `g_BorderCornerIdx` (`i32[9][9]`): rows are the outgoing segment code, columns
#: the incoming one, both shifted by 4.  -1 is no corner piece.
CORNER_INDEX: tuple[tuple[int, ...], ...] = (
    (1, 9, 9, -1, -1, 1, 8, -1, -1),      # out -4
    (12, -1, -1, -1, -1, 12, 4, -1, -1),  # out -3
    (5, 2, 2, 10, -1, -1, -1, -1, 10),    # out -2
    (1, 9, 9, -1, -1, -1, -1, -1, -1),    # out -1
    (-1, -1, -1, -1, -1, -1, -1, -1, -1),  # out 0
    (-1, -1, -1, -1, -1, -1, 11, 11, 3),  # out +1
    (12, -1, -1, -1, -1, 12, 4, 4, 7),    # out +2
    (-1, -1, 2, 10, -1, -1, -1, -1, 10),  # out +3
    (-1, -1, 6, 3, -1, -1, 11, 11, 3),    # out +4
)

#: `LvlSub.txt` rows the engine scatters through a field, by their Type column.
SUB_WAYPOINT = "4"
SUB_SHRINE = "5"
SUB_PROP = "6"


@dataclass
class Seed:
    """The engine's 8-byte seed: a low and a high word."""

    low: int
    high: int = INIT_HIGH


def step(seed: Seed) -> int:
    """One draw: the exact step, returning the new low word."""
    total = seed.low * MULT + seed.high
    seed.low = total & 0xFFFFFFFF
    seed.high = (total >> 32) & 0xFFFFFFFF
    return seed.low


def roll(seed: Seed, count: int) -> int:
    """`Range`: one step, then the low word modulo `count`; below 1, no draw."""
    if count < 1:
        return 0
    return step(seed) % count


def level_seed_base(map_seed: int) -> int:
    """The act's one step: `CreateAct` seeds the act with the map seed."""
    seed = Seed(map_seed)
    return step(seed)


def level_seed(base: int, level_id: int) -> Seed:
    """A level's seed depends only on the map seed and the level's id."""
    return Seed((base + level_id) & 0xFFFFFFFF)


@dataclass
class Vertex:
    """One vertex of the level's ring, in cells."""

    x: int
    y: int
    type: int = 0
    seam: bool = False
    preset: bool = False

    def __str__(self) -> str:
        return f"({self.x},{self.y})"


@dataclass
class Ring:
    """The level's outline: four corners and the sides between them."""

    columns: int
    rows: int
    vertices: list[Vertex] = field(default_factory=list)
    seam_sides: dict[str, tuple[str, bool]] = field(default_factory=dict)
    cliff_runs: list[str] = field(default_factory=list)

    def next(self, index: int) -> Vertex:
        return self.vertices[(index + 1) % len(self.vertices)]


def build_ring(columns: int, rows: int, neighbours: dict[str, tuple[str, bool]]) -> Ring:
    """The vertex ring of a plain rectangle, with its seams marked.

    A seam inserts two vertices where it starts and ends, as
    `VertexRingSeams` does, so the rest of that side keeps its corner vertices
    and a cliff run can still start there.
    """
    ring = Ring(columns=columns, rows=rows)
    corners = [
        Vertex(0, rows - 1),            # v0, bottom-left
        Vertex(0, 0),                   # v1, top-left
        Vertex(columns - 1, 0),         # v2, top-right
        Vertex(columns - 1, rows - 1),  # v3, bottom-right
    ]
    for start in range(4):
        corner = corners[start]
        ring.vertices.append(corner)
        side = side_of(start)
        if side not in neighbours:
            continue
        neighbour, preset = neighbours[side]
        nxt = corners[(start + 1) % 4]
        dx = (nxt.x > corner.x) - (nxt.x < corner.x)
        dy = (nxt.y > corner.y) - (nxt.y < corner.y)
        length = abs(nxt.x - corner.x) + abs(nxt.y - corner.y)
        if length < 3:
            raise SystemExit(f"{side} is too short for a seam")
        span = min(SEAM_CELLS, length - 1)
        end = min(length, length // 2 + span // 2 + 1)
        first = end - span + 1
        first = max(1, first)
        end = first + span - 1
        # The vertex that starts the seam: the corner itself when the span
        # reaches it, otherwise one inserted on the side.
        if first > 1:
            ring.vertices.append(Vertex(corner.x + dx * (first - 1),
                                        corner.y + dy * (first - 1),
                                        seam=True, preset=preset))
        else:
            corner.seam = True
            corner.preset = preset
        # The vertex where the seam ends and the plain border starts again.
        if end < length:
            ring.vertices.append(Vertex(corner.x + dx * end, corner.y + dy * end))
        ring.seam_sides[side] = (neighbour, preset)
    return ring


def side_of(start: int) -> str:
    return SIDES[start][0]


def cliff_mark(ring: Ring) -> None:
    """`A1CliffMark`: type the vertices of every cliff run (no draw).

    A run starts where the ring turns from up to right, or from left to up,
    with no seam on either segment.  It follows the ring while each segment
    goes neither down nor left, and marks every vertex up to the latest one
    whose successor turns right-then-down or up-then-right.
    """
    vertices = ring.vertices
    head = 0
    previous = len(vertices) - 1
    index = head
    done = False
    for _ in range(2 * len(vertices) + 4):  # bounds a bug, not the walk
        vertex = vertices[index]
        following = ring.next(index)
        start = (
            not vertices[previous].seam
            and not vertex.seam
            and (
                (vertices[previous].y > vertex.y and vertex.x < following.x)
                or (vertices[previous].x > vertex.x and vertex.y > following.y)
            )
        )
        walker = index
        if start:
            last = None
            run: list[int] = []
            for _ in range(2 * len(vertices)):
                if walker == head:
                    done = True
                here = vertices[walker]
                nxt_index = (walker + 1) % 4
                nxt = vertices[nxt_index]
                run.append(walker)
                if nxt.y > here.y or nxt.x < here.x or here.seam or nxt.seam:
                    break
                after = vertices[(nxt_index + 1) % 4]
                if not nxt.seam and (
                    (here.x < nxt.x and nxt.y < after.y)
                    or (nxt.y < here.y and nxt.x < after.x)
                ):
                    last = walker
                walker = nxt_index
                if walker == index:
                    break
            if last is not None:
                for number in run:
                    vertices[number].type = 1
                    if number == last:
                        break
                ring.cliff_runs.append(" → ".join(str(vertices[number]) for number in run))
        index = (walker + 1) % 4
        if done or index == head:
            return
        previous = walker


def code(start: Vertex, end: Vertex) -> int:
    """The corner code of a segment: `e(a) + b`, W -4, E +4, N -2, S +2."""
    dx = (end.x > start.x) - (end.x < start.x)
    dy = (end.y > start.y) - (end.y < start.y)
    a, b = (dx, dy) if start.preset else (2 * dx, 2 * dy)
    e = a - 2 if a < 0 else a + 2 if a > 0 else 0
    return e + b


def corner_def(out_code: int, in_code: int, style: int) -> int:
    """`BorderCornerDef`: the corner piece of two adjoining segments."""
    k = CORNER_INDEX[out_code + 4][in_code + 4]
    if k < 0:
        return 0
    return STYLE_TABLE[k - 1][style]


def read_table(source: Path, name: str) -> list[dict[str, str]]:
    with open(source / "global" / "excel" / name, encoding="latin-1", newline="") as handle:
        return list(csv.DictReader(handle, delimiter="\t"))


def chunk_path(ds1_file: str) -> str:
    """A table's `Act1/Outdoors/Bord1.ds1` as the extraction's own path."""
    return f"global/tiles/{ds1_file.strip().lower()}"


def border_rows(prest: list[dict[str, str]]) -> dict[int, dict[str, object]]:
    """Every wild and cliff ring piece, by `Def`, with its rotation files.

    `LevelId` 0 keeps the row a loose chunk, `Outdoors` 1 makes it outdoor art,
    and `SizeX`/`SizeY` 8 is the 8x8 cell footprint.
    """
    wanted = {definition for row in STYLE_TABLE for definition in row} - {0}
    rows: dict[int, dict[str, object]] = {}
    for row in prest:
        raw = (row.get("Def") or "").strip()
        if not raw.isdigit() or int(raw) not in wanted:
            continue
        if row.get("LevelId") != "0" or row.get("Outdoors") != "1":
            continue
        if row.get("SizeX") != "8" or row.get("SizeY") != "8":
            continue
        files = [chunk_path(row[f"File{i}"]) for i in range(1, 7)
                 if row.get(f"File{i}") not in (None, "", "0")]
        # `Files` is the rotation count, not the number of named files: the
        # ...o / ...oe files past it are for seam openings.
        count = int(row.get("Files") or "1")
        rows[int(raw)] = {"name": row["Name"], "files": files[:count],
                          "all": files, "count": max(1, count)}
    missing = wanted - set(rows)
    if missing:
        raise SystemExit(f"LvlPrest.txt is missing ring Defs {sorted(missing)}")
    return rows


def border_pass(ring: Ring, borders: dict[int, dict[str, object]],
                seed: Seed, level_id: int,
                draws: list[dict[str, object]] | None = None,
                ) -> list[list[dict[str, object] | None]]:
    """`OutBorderBuild`: the edge and corner pieces, in ring order from v0."""
    grid: list[list[dict[str, object] | None]] = [
        [None] * ring.columns for _ in range(ring.rows)
    ]
    rotations: dict[int, int] = {}
    if draws is None:
        draws = []

    def place(x: int, y: int, definition: int, seam: bool = False) -> dict[str, object]:
        entry = borders[definition]
        files = entry["files"]  # type: ignore[index]
        count = int(entry["count"])  # type: ignore[arg-type]
        if definition not in rotations:
            draw = roll(seed, count)
            rotations[definition] = (draw + 1) % count
            draws.append({"def": definition, "rangeB": count, "draw": draw,
                          "low": f"{seed.low:08X}", "index": rotations[definition]})
        index = rotations[definition]
        rotations[definition] = (index + 1) % count
        return {
            "def": definition,
            "file": index,
            "path": files[index],
            "name": entry["name"],
            "seam": seam,
            "cliff": definition >= 16,
        }

    for start in range(len(ring.vertices)):
        vertex = ring.vertices[start]
        nxt = ring.next(start)
        dx = (nxt.x > vertex.x) - (nxt.x < vertex.x)
        dy = (nxt.y > vertex.y) - (nxt.y < vertex.y)
        style = CLIFF_STYLE if vertex.type else WILD_STYLE
        # The table's list index 0 is row 1, the edge piece moving west.
        edge = STYLE_TABLE[DIR_INDEX[(dx, dy)]][style]
        x, y = vertex.x + dx, vertex.y + dy
        while True:
            if edge:
                grid[y][x] = place(x, y, edge)
            if (x, y) == (nxt.x, nxt.y):
                break
            x += dx
            y += dy
        # A seam onto a preset level - a town - opens nothing: the town's own
        # transition strip is the join, and this map keeps its border pieces
        # because the project draws each area as its own picture.
        if vertex.seam and not vertex.preset:
            # The segment's middle cell opens onto the neighbour.  The write
            # overrides the index the rotation gave that cell; the rotation
            # draw itself was still made.
            length = abs(nxt.x - vertex.x) + abs(nxt.y - vertex.y)
            mx = min(vertex.x, nxt.x) + (length // 2) * abs(dx)
            my = min(vertex.y, nxt.y) + (length // 2) * abs(dy)
            piece = grid[my][mx]
            if piece is not None:
                opening = 4 if level_id == 17 else 3
                named = borders[edge]["all"]  # type: ignore[index]
                if len(named) <= opening:
                    raise SystemExit(
                        f"Def {edge} has no seam-opening file {opening} "
                        f"({borders[edge]['name']})")
                piece["file"] = opening
                piece["path"] = named[opening]
                piece["seam"] = True
                piece["opening"] = True
        # The corner at the segment's end; both the edge and the corner uses
        # count in the rotation.
        after = ring.next((start + 1) % len(ring.vertices))
        style_at_corner = CLIFF_STYLE if (vertex.type or nxt.type) else WILD_STYLE
        piece = corner_def(code(nxt, after), code(vertex, nxt), style_at_corner)
        if piece == 19:
            piece = 19 if (vertex.type and nxt.type) else 20 if vertex.type else 21
        if piece:
            grid[nxt.y][nxt.x] = place(nxt.x, nxt.y, piece)
    return grid


def corner_flood(grid: list[list[dict[str, object] | None]],
                 columns: int, rows: int) -> int:
    """`OutCornerFlood`: cover the open cells the ring leaves outside a corner."""
    covered = 0
    for x_far, y_far, dx, dy in ((0, 0, 1, 1), (1, 0, -1, 1),
                                 (0, 1, 1, -1), (1, 1, -1, -1)):
        x0 = columns - 1 if x_far else 0
        y = rows - 1 if y_far else 0
        while 0 <= y < rows and grid[y][x0] is None:
            x = x0
            while 0 <= x < columns and grid[y][x] is None:
                grid[y][x] = {"def": 0, "file": -1, "path": None, "name": "covered",
                              "seam": False, "cliff": False, "covered": True}
                covered += 1
                x += dx
            y += dy
    return covered


def sub_value(row: dict[str, str], prefix: str, theme: int) -> int:
    """One theme's column in a `LvlSub.txt` row: Prob0, Trials0, Max0..."""
    column = min(4, max(0, theme))
    raw = row.get(f"{prefix}{column}", "") or "0"
    try:
        return int(raw)
    except ValueError:
        return 0


def interior_cells(ring: Ring) -> list[tuple[int, int]]:
    """The out rooms: every cell the ring does not take, in row order."""
    return [(column, row) for row in range(1, ring.rows - 1)
            for column in range(1, ring.columns - 1)]


def room_props(subs: list[dict[str, str]], theme: int, rooms: list[tuple[int, int]],
               level: Seed) -> list[dict[str, object]]:
    """Stamp the field's props: every room rolls every `LvlSub` prop record.

    Each room's ground is prepared on the room's own seed, so the level seed
    steps once per room and the rolls come from the room.  The activation
    steps between the two are not ported.
    """
    records = [row for row in subs if row["Type"] == SUB_PROP and sub_value(row, "Prob", theme) > 0]
    stamps: list[dict[str, object]] = []
    for column, row in rooms:
        step(level)  # the room takes one level draw when it is created
        room = Seed(level.low)
        step(room)   # room draw#1
        for record in records:
            if roll(room, 100) >= sub_value(record, "Prob", theme):
                continue
            stamps.append({
                "file": chunk_path(record["File"]),
                "name": record["Name"],
                "column": column,
                "row": row,
            })
    return stamps


def shuffle_cells(level: Seed, rooms: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """`OutPresetPlaceRandom`'s shuffle: 2N level draws, then the first cell."""
    order = list(rooms)
    count = len(order)
    for _ in range(count):
        a = roll(level, count)
        b = roll(level, count)
        order[a], order[b] = order[b], order[a]
    return order


def place_waypoint_or_shrine(
    subs: list[dict[str, str]],
    kind: str,
    rooms: list[tuple[int, int]],
    level: Seed,
) -> dict[str, object] | None:
    """One waypoint or shrine: its own pass, theme 0, on one out room.

    The shrine pass draws `Step & 3` first, which picks its record; both passes
    then shuffle the rooms and take the first one.  The level 3 waypoint's seam
    scan is not ported: it takes the shuffle like the other levels.
    """
    records = [row for row in subs if row["Type"] == kind and sub_value(row, "Prob", 0) > 0]
    if not records or not rooms:
        return None
    record = records[step(level) & 3] if kind == SUB_SHRINE else records[0]
    room = shuffle_cells(level, rooms)[0]
    return {
        "file": chunk_path(record["File"]),
        "name": record["Name"],
        "column": room[0],
        "row": room[1],
    }


def plan_area(
    level: dict[str, str],
    name: str,
    borders: dict[int, dict[str, object]],
    subs: list[dict[str, str]],
    has_waypoint: bool,
    base: int,
) -> dict[str, object]:
    """One area's plan: its size, its ring, its out rooms and their props."""
    level_id = int(level["Id"])
    columns, rows = SIZE_OVERRIDE.get(level_id, (int(level["SizeX"]) // CHUNK_TILES,
                                                 int(level["SizeY"]) // CHUNK_TILES))
    theme = int(level["SubTheme"])
    seed = level_seed(base, level_id)
    ring = build_ring(columns, rows, SEAMS.get(name, {}))
    if level_id not in (2, 3, 17):
        cliff_mark(ring)
    grid = border_pass(ring, borders, seed, level_id)
    covered = corner_flood(grid, columns, rows)
    rooms = interior_cells(ring)
    # The pass order of `OutdoorAct1`: the waypoint, the shrines, then the rooms
    # (which take their own level draws as they are created).
    waypoint = place_waypoint_or_shrine(subs, SUB_WAYPOINT, rooms, seed) if has_waypoint else None
    shrine = place_waypoint_or_shrine(subs, SUB_SHRINE, rooms, seed)
    props = room_props(subs, theme, rooms, seed)
    return {
        "name": name,
        "level": level_id,
        "theme": theme,
        "levelSeed": f"{level_seed(base, level_id).low:08X}",
        "columns": columns,
        "rows": rows,
        "seams": {side: {"neighbour": neighbour, "preset": preset}
                  for side, (neighbour, preset) in ring.seam_sides.items()},
        "cliffRuns": ring.cliff_runs,
        "cells": grid,
        "waypoint": waypoint,
        "shrine": shrine,
        "props": props,
        "coveredCells": covered,
    }


def build_plan(source: Path) -> dict[str, object]:
    # The table's tail rows carry no id: only a numbered row is a level.
    levels: dict[int, dict[str, str]] = {}
    for row in read_table(source, "Levels.txt"):
        raw_id = (row.get("Id") or "").strip()
        if raw_id.isdigit():
            levels[int(raw_id)] = row
    borders = border_rows(read_table(source, "LvlPrest.txt"))
    subs = read_table(source, "LvlSub.txt")
    base = level_seed_base(MAP_SEED)

    areas = []
    for level_id, name, has_waypoint in WILDERNESS_LEVELS:
        level = levels.get(level_id)
        if level is None:
            raise SystemExit(f"Levels.txt has no level {level_id} ({name})")
        if level.get("DrlgType") != "3":
            raise SystemExit(f"{name} is not an outdoor level (DrlgType {level.get('DrlgType')})")
        areas.append(plan_area(level, name, borders, subs, has_waypoint, base))
    return {
        "seed": MAP_SEED,
        "levelSeedBase": f"{base:08X}",
        "chunkTiles": CHUNK_TILES,
        "source": "Levels.txt, LvlPrest.txt, LvlSub.txt",
        "notPorted": ["border stamps (LvlSub Type 0-3)",
                      "rivers", "caves", "roads", "Act I area list",
                      "act link builder (seam length)"],
        "areas": areas,
    }


#: The logged level 17 border pass (`outdoor.md`, example 1): seed low word,
#: then the low word and the file index after each of its eight border draws.
RETAIL_EXAMPLE = (
    0x3CD4C686,
    ("870C27B8", 2), ("C46159C3", 0), ("448D8B46", 2), ("65502E62", 0),
    ("A12E9953", 0), ("5D8E7562", 0), ("C1ADC517", 2), ("E6652864", 0),
)


def check_retail_example(borders: dict[int, dict[str, object]]) -> list[str]:
    """Replay the logged level 17 border pass: its draw values and its opening."""
    problems: list[str] = []
    seed = Seed(RETAIL_EXAMPLE[0])
    ring = build_ring(5, 6, {"south": ("Tamoe Highland", False)})
    draws: list[dict[str, object]] = []
    grid = border_pass(ring, borders, seed, 17, draws)
    for number, (low, index) in enumerate(RETAIL_EXAMPLE[1:], 1):
        if number > len(draws):
            problems.append(f"draw {number} was never made")
            continue
        if draws[number - 1]["low"] != low:
            problems.append(f"draw {number}: low {draws[number - 1]['low']} != {low}")
        if draws[number - 1]["index"] != index:
            problems.append(f"draw {number}: index {draws[number - 1]['index']} != {index}")
    opening = grid[5][1]
    if not opening or not opening.get("opening"):
        problems.append("no seam opening at (1, 5)")
    elif opening["file"] != 4 or opening["def"] != 4:
        problems.append(f"opening is Def {opening['def']} index {opening['file']}")
    return problems


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--write", action="store_true", help="write the plan JSON")
    parser.add_argument("--check", action="store_true",
                        help="replay the logged level 17 border pass and compare")
    parser.add_argument("--output", type=Path, default=PLAN_PATH)
    args = parser.parse_args(argv)

    if args.check:
        problems = check_retail_example(border_rows(read_table(args.source, "LvlPrest.txt")))
        for problem in problems:
            print(problem)
        print("the logged level 17 border pass replays exactly" if not problems
              else f"{len(problems)} differences")
        return 1 if problems else 0

    plan = build_plan(args.source)
    printed = json.dumps(plan, sort_keys=True)
    # The check is the point: one seed must draw one plan, run after run.
    again = json.dumps(build_plan(args.source), sort_keys=True)
    if printed != again:
        print("FAILED: the same seed drew two different plans")
        return 1
    print(f"map seed {plan['seed']}, level seed base {plan['levelSeedBase']}")
    for area in plan["areas"]:
        ring = sum(1 for line in area["cells"] for cell in line if cell and not cell.get("covered"))
        seams = ", ".join(f"{side} {info['neighbour']}{' (town)' if info['preset'] else ''}"
                          for side, info in area["seams"].items())
        print(f'{area["name"]:<16} {area["columns"]}x{area["rows"]} cells, '
              f'{ring} ring pieces, {len(area["props"])} props, '
              f'{"cliff run" if area["cliffRuns"] else "no cliff"}, '
              f'seams: {seams}')
    if args.write:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote {args.output}")
    else:
        print("One seed drew one plan.")
    return 0


if __name__ == "__main__":
    import sys

    raise SystemExit(main(sys.argv[1:]))
