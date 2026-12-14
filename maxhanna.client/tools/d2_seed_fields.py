"""Turn the reference generator's seed dump into a room plan per Act I field.

The reference site (maps.diablo.deadlybossmods.com) answers ``/api/render`` with
the rooms the real game's map code placed for a seed: each room carries the
``Def`` of its ``LvlPrest`` row and sits at a cell offset in a fifths-of-a-tile
grid.  ``tools/d2-levels/seed1337-act1-normal.json`` is that answer for seed 1337
on Normal, saved so a build never needs the network.

This tool joins that dump to the game's own ``LvlPrest`` table and writes one
plan per Act I field:

* ``size``  - the level's own size in cells,
* ``rooms`` - the DS1 each room uses and the cell it starts at,
* ``tells`` - the game's own markers for the way in and out, the shrines and the
  waypoint, kept for the builder's wiring.

Run: ``python tools/d2_seed_fields.py --write`` (add ``--check`` to verify the
saved plan matches the dump).
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DUMP = PROJECT_ROOT / "tools" / "d2-levels" / "seed1337-act1-normal.json"
PLAN = PROJECT_ROOT / "tools" / "d2-levels" / "act1-seed1337-rooms.json"
#: The extraction these presets are read from, as the other build tools set it.
DEFAULT_SOURCE = Path(r"C:\Users\Saint\Desktop\d2\d2r extract\data")

#: Level names in the dump, and the campaign area names the client uses.
AREAS = {
    "RogueCamp": "Rogue Encampment",
    "BloodMoor": "Blood Moor",
    "ColdPlains": "Cold Plains",
    "StonyField": "Stony Field",
    "DarkWood": "Dark Wood",
    "BlackMarsh": "Black Marsh",
    "TamoeHighland": "Tamoe Highland",
    "DenOfEvil": "Den of Evil",
    "CaveLevel1": "The Cave Level 1",
    "CaveLevel2": "The Cave Level 2",
    "UndergroundPassageLevel1": "Underground Passage Level 1",
    "UndergroundPassageLevel2": "Underground Passage Level 2",
    "HoleLevel1": "The Hole Level 1",
    "HoleLevel2": "The Hole Level 2",
    "PitLevel1": "Pit Level 1",
    "PitLevel2": "Pit Level 2",
    "BurialGrounds": "Burial Grounds",
    "Crypt": "The Crypt",
    "Mausoleum": "Mausoleum",
    "ForgottenTower": "Forgotten Tower",
    "TowerCellarLevel1": "Tower Cellar Level 1",
    "TowerCellarLevel2": "Tower Cellar Level 2",
    "TowerCellarLevel3": "Tower Cellar Level 3",
    "TowerCellarLevel4": "Tower Cellar Level 4",
    "TowerCellarLevel5": "Tower Cellar Level 5",
    "MonasteryGate": "Monastery Gate",
    "OuterCloister": "Outer Cloister",
    "Barracks": "Barracks",
    "JailLevel1": "Jail Level 1",
    "JailLevel2": "Jail Level 2",
    "JailLevel3": "Jail Level 3",
    "InnerCloister": "Inner Cloister",
    "Cathedral": "Cathedral",
    "CatacombsLevel1": "Catacombs Level 1",
    "CatacombsLevel2": "Catacombs Level 2",
    "CatacombsLevel3": "Catacombs Level 3",
    "CatacombsLevel4": "Catacombs Level 4",
    "Tristram": "Tristram",
    "CowLevel": "Secret Cow Level",
}
#: A D2 cell is 160x80 pixels; the tables and the dump work in fifths of a tile.
FIFTHS = 5


def read_table(path: Path) -> list[dict[str, str]]:
    text = path.read_text(encoding="latin-1")
    rows = [row for row in csv.reader(text.splitlines(), delimiter="\t") if row and row[0].strip()]
    head = rows[0]
    return [dict(zip(head, row)) for row in rows[1:]]


def presets_by_def(source: Path) -> dict[int, dict[str, str]]:
    table = read_table(source / "global" / "excel" / "lvlprest.txt")
    out: dict[int, dict[str, str]] = {}
    for record in table:
        try:
            out[int(record["Def"])] = record
        except (KeyError, ValueError):
            continue
    return out


def preset_path(record: dict[str, str]) -> str | None:
    """The DS1 a preset row names, as the extraction spells it.

    A preset offers up to six variations; the first one that is a file is the
    room's base piece.  The game picks between them while it builds the level,
    and the dump does not say which it took, so the first is the one we lay -
    the same choice the reference renderer makes for its room picture.
    """
    for index in range(1, 7):
        name = record.get(f"File{index}", "0")
        if name and name != "0":
            return "global/tiles/" + name.replace("\\", "/").lower()
    return None


def exits_of(level: dict) -> list[dict]:
    """One exit per neighbouring area, at the middle of the join the game made.

    ``adjacents`` lists a bridge per room side along the join, so a wide join has
    many entries.  The middle one is the join's centre, which is where the hero
    walks when he crosses at that area's gate.
    """
    joins: dict[str, list[tuple[int, int]]] = {}
    for adjacent in level.get("adjacents", []):
        joins.setdefault(adjacent["name"], []).append((adjacent["bridgeX"], adjacent["bridgeY"]))
    exits = []
    for name, points in joins.items():
        points.sort()
        x, y = points[len(points) // 2]
        exits.append({
            "level": name,
            "area": AREAS.get(name, name),
            "x": x // FIFTHS,
            "y": y // FIFTHS,
        })
    return exits


def build_plan(source: Path, dump: Path) -> dict:
    presets = presets_by_def(source)
    document = json.loads(dump.read_text(encoding="latin-1"), strict=False)
    areas = []
    for level in document["levels"]:
        area = AREAS.get(level["name"])
        if area is None:
            continue
        rooms = []
        for room in level["rooms"]:
            record = presets.get(room["roomNo"])
            if not record:
                raise SystemExit(f"{area}: room {room['roomNo']} has no LvlPrest row")
            path = preset_path(record)
            if path is None:
                continue  # an empty room: the field has no art there
            rooms.append({
                "path": path,
                "name": record.get("Name", ""),
                "x": room["x"] // FIFTHS,
                "y": room["y"] // FIFTHS,
                "width": room["sizeX"] // FIFTHS,
                "height": room["sizeY"] // FIFTHS,
            })
        exits = exits_of(level)
        # A maze level spreads its rooms over the 200x200 cells the table gives
        # it and leaves the rest black.  The picture is the rooms themselves, so
        # the plan keeps the box they fill and moves it to the origin; the ways
        # move with it.
        if rooms:
            left = min(room["x"] for room in rooms)
            top = min(room["y"] for room in rooms)
            for room in rooms:
                room["x"] -= left
                room["y"] -= top
            for exit_point in exits:
                exit_point["x"] -= left
                exit_point["y"] -= top
            # The level ends where its own table size says: a preset authored
            # wider than its cell is cut there, never allowed to grow the map.
            table_width = level["size"][0] // FIFTHS
            table_height = level["size"][1] // FIFTHS
            width = min(max(room["x"] + room["width"] for room in rooms), table_width - left)
            height = min(max(room["y"] + room["height"] for room in rooms), table_height - top)
        else:
            width = height = 0
        areas.append({
            "name": area,
            "levelNo": level["levelNo"],
            "origin": level["origin"],
            "size": [max(width, 1), max(height, 1)],
            "tableSize": [level["size"][0] // FIFTHS, level["size"][1] // FIFTHS],
            "rooms": rooms,
            "exits": exits,
            "tells": level.get("tells", []),
        })
    return {
        "seed": document["seed"],
        "source": "reference generator, seed 1337, Acts 1, Normal",
        "areas": areas,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--dump", type=Path, default=DUMP)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    plan = build_plan(args.source, args.dump)
    if args.write:
        PLAN.write_text(json.dumps(plan, indent=1) + "\n", encoding="utf-8")
        print(f"wrote {PLAN}")
    if args.check:
        saved = json.loads(PLAN.read_text(encoding="utf-8"))
        if saved != plan:
            raise SystemExit("the saved room plan differs from the dump; run --write")
        print("the saved room plan matches the seed dump")
    for area in plan["areas"]:
        print(f'{area["name"]:<28} {area["size"][0]:>3}x{area["size"][1]:<3} cells  '
              f'{len(area["rooms"]):>3} rooms  {len(area["exits"])} exits')


if __name__ == "__main__":
    main()
