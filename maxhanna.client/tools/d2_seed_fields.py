"""Turn the reference generator's seed dump into a room plan per act field.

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
import base64
import csv
import json
import sys
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import render_d2r_tristram as tristram

PROJECT_ROOT = Path(__file__).resolve().parents[1]
#: The extraction these presets are read from, as the other build tools set it.
DEFAULT_SOURCE = Path(r"D:\d2r extract\data")

#: Level names in the dump, and the campaign area names the client uses.
ACT1_AREAS = {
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

ACT2_AREAS = {
    "LutGholein": "Lut Gholein",
    "RockyWaste": "Rocky Waste",
    "DryHills": "Dry Hills",
    "FarOasis": "Far Oasis",
    "LostCity": "Lost City",
    "ValleyOfSnakes": "Valley of Snakes",
    "CanyonOfTheMagi": "Canyon of the Magi",
    "SewersLevel1Act2": "Sewers",
    "SewersLevel2Act2": "Sewers Level 2",
    "SewersLevel3Act2": "Sewers Level 3",
    "HaremLevel1": "Harem",
    "HaremLevel2": "Harem Level 2",
    "PalaceCellarLevel1": "Palace Cellar",
    "PalaceCellarLevel2": "Palace Cellar Level 2",
    "PalaceCellarLevel3": "Palace Cellar Level 3",
    "StonyTombLevel1": "Stony Tomb Level 1",
    "StonyTombLevel2": "Stony Tomb Level 2",
    "HallsOfTheDeadLevel1": "Halls of the Dead",
    "HallsOfTheDeadLevel2": "Halls of the Dead Level 2",
    "HallsOfTheDeadLevel3": "Halls of the Dead Level 3",
    "ClawViperTempleLevel1": "Claw Viper Temple",
    "ClawViperTempleLevel2": "Claw Viper Temple Level 2",
    "MaggotLairLevel1": "Maggot Lair",
    "MaggotLairLevel2": "Maggot Lair Level 2",
    "MaggotLairLevel3": "Maggot Lair Level 3",
    "AncientTunnels": "Ancient Tunnels",
    # The seven tombs of the seed's Canyon: Tomb2 is the true Tal Rasha's Tomb
    # with the Orifice room, Tomb1 carries Ancient Kaa, and the other five are
    # false tombs.  Each gets its own exported map.
    "TalRashasTomb2": "Tal Rasha's Tomb",
    "TalRashasTomb1": "Tal Rasha's Tomb (Kaa)",
    "TalRashasTomb3": "Tal Rasha's Tomb (False 1)",
    "TalRashasTomb4": "Tal Rasha's Tomb (False 2)",
    "TalRashasTomb5": "Tal Rasha's Tomb (False 3)",
    "TalRashasTomb6": "Tal Rasha's Tomb (False 4)",
    "TalRashasTomb7": "Tal Rasha's Tomb (False 5)",
    "DurielsLair": "Tal Rasha's Chamber",
    "ArcaneSanctuary": "Arcane Sanctuary",
}

# The dump names each room's LvlPrest Def but not the FileN variant the game
# picked.  These rooms use the second cave piece; rendering File1 put floor
# art under the collision walls of the real piece.
ROOM_VARIANT_OVERRIDES = {
    ("Underground Passage Level 1", 54): 2,
    ("Underground Passage Level 1", 90): 2,
}

# The same LvlPrest room can stand more than once in a level, and the game
# picks each copy's FileN variant on its own.  These are keyed by the room's
# cell in the dump's own frame (before the plan moves the level to the origin).
# Each one is the piece whose walls and openings match the seed's own collision
# grid for the Jail and Catacombs floors; the other variants put walls where the
# grid is open and leave the solid floor or doorways the grid walls off.
ROOM_POSITION_VARIANT_OVERRIDES = {
    ("Jail Level 1", 24, 24): 2,
    ("Jail Level 1", 12, 12): 2,
    ("Jail Level 1", 12, 24): 4,
    ("Jail Level 1", 36, 12): 3,
    ("Jail Level 1", 36, 24): 4,
    ("Jail Level 2", 36, 36): 2,
    ("Jail Level 2", 12, 36): 4,
    ("Jail Level 2", 24, 12): 3,
    ("Jail Level 2", 0, 36): 2,
    ("Jail Level 2", 12, 12): 2,
    ("Jail Level 3", 72, 24): 4,
    ("Jail Level 3", 60, 12): 3,
    ("Jail Level 3", 48, 12): 4,
    ("Jail Level 3", 60, 36): 4,
    ("Jail Level 3", 36, 12): 3,
    ("Jail Level 3", 36, 0): 4,
    ("Jail Level 3", 72, 36): 4,
    ("Jail Level 3", 24, 12): 4,
    ("Jail Level 3", 12, 24): 3,
    ("Catacombs Level 1", 24, 24): 3,
    ("Catacombs Level 1", 0, 24): 2,
    ("Catacombs Level 1", 36, 24): 2,
    ("Catacombs Level 1", 24, 12): 4,
    ("Catacombs Level 1", 36, 48): 2,
    ("Catacombs Level 2", 24, 0): 3,
    ("Catacombs Level 2", 36, 12): 4,
    ("Catacombs Level 2", 12, 24): 4,
    ("Catacombs Level 2", 24, 36): 3,
    ("Catacombs Level 2", 0, 24): 2,
    ("Catacombs Level 2", 0, 12): 2,
    ("Catacombs Level 3", 24, 36): 2,
    ("Catacombs Level 3", 12, 36): 4,
    ("Catacombs Level 3", 36, 36): 3,
    ("Catacombs Level 3", 12, 24): 3,
    ("Catacombs Level 3", 36, 48): 2,
    ("Catacombs Level 3", 48, 24): 2,
    ("Catacombs Level 3", 0, 24): 4,
    ("Catacombs Level 3", 60, 24): 3,
    ("Catacombs Level 3", 48, 12): 2,
    ("Catacombs Level 3", 24, 24): 2,
}

ACT5_AREAS = {
    "Harrogath": "Harrogath",
    "BloodyFoothills": "Bloody Foothills",
    "FrigidHighlands": "Frigid Highlands",
    "ArreatPlateau": "Arreat Plateau",
    "FrozenTundra": "Frozen Tundra",
    # The level names the game shows are not the internal ones: the cave pieces
    # below carry the names on the map.
    "CrystalizedCavernLevel1": "Crystalline Passage",
    "CrystalizedCavernLevel2": "Glacial Trail",
    "CellarOfPity": "Frozen River",
    "EchoChamber": "Drifter Cavern",
    "CrystallinePassage": "Ancients' Way",
    "GlacialTrail": "Icy Cellar",
    "TheAncientsWay": "Arreat Summit",
    "NihlathaksTemple": "Nihlathak's Temple",
    "HallsOfAnguish": "Halls of Anguish",
    "HallsOfPain": "Halls of Pain",
    "HallsOfVaught": "Halls of Vaught",
    "Hell1": "Abaddon",
    "Hell2": "Pit of Acheron",
    "Hell3": "Infernal Pit",
    "WorldstoneKeepLevel1": "Worldstone Keep",
    "ThroneOfDestruction": "Throne of Destruction",
    "TheWorldstoneChamber": "The Worldstone Chamber",
}

ACT4_AREAS = {
    "PandemoniumFortress": "The Pandemonium Fortress",
    "OuterSteppes": "Outer Steppes",
    "PlainsOfDespair": "Plains of Despair",
    "CityOfTheDamned": "City of the Damned",
    "RiverOfFlame": "River of Flame",
    "ChaosSanctuary": "Chaos Sanctuary",
}

ACT3_AREAS = {
    "KurastDocks": "Kurast Docks",
    "SpiderForest": "Spider Forest",
    "GreatMarsh": "Great Marsh",
    "FlayerJungle": "Flayer Jungle",
    "LowerKurast": "Lower Kurast",
    "KurastBazaar": "Kurast Bazaar",
    "UpperKurast": "Upper Kurast",
    "KurastCauseway": "Kurast Causeway",
    "Travincal": "Travincal",
    # ``SpiderCave`` is the level the game calls the Arachnid Lair; its sibling
    # ``SpiderCavern`` is the Spider Cavern.
    "SpiderCave": "Arachnid Lair",
    "SpiderCavern": "Spider Cavern",
    "SwampyPitLevel1": "Swampy Pit Level 1",
    "SwampyPitLevel2": "Swampy Pit Level 2",
    "SwampyPitLevel3": "Swampy Pit Level 3",
    "FlayerDungeonLevel1": "Flayer Dungeon Level 1",
    "FlayerDungeonLevel2": "Flayer Dungeon Level 2",
    "FlayerDungeonLevel3": "Flayer Dungeon Level 3",
    "Sewers2Level1": "Kurast Sewers Level 1",
    "Sewers2Level2": "Kurast Sewers Level 2",
    "RuinedTemple": "Ruined Temple",
    "DisusedFane": "Disused Fane",
    "ForgottenReliquary": "Forgotten Reliquary",
    "ForgottenTemple": "Forgotten Temple",
    "RuinedFane": "Ruined Fane",
    "DisusedReliquary": "Disused Reliquary",
    "DuranceOfHateLevel1": "Durance of Hate Level 1",
    "DuranceOfHateLevel2": "Durance of Hate Level 2",
    "DuranceOfHateLevel3": "Durance of Hate Level 3",
}

#: Act III's six Kurast temples. Ownership and the quest target are fixed by
#: the campaign and never rolled by the map seed; the seed only picks a surface
#: entrance slot inside that fixed parent and an interior layout variant.
KURAST_TEMPLE_SLOTS = {
    "kurast_bazaar": [
        ("kurast_bazaar_temple_east", 52, 12),
        ("kurast_bazaar_temple_west", 20, 12),
    ],
    "upper_kurast": [
        ("upper_kurast_temple_center", 44, 44),
        ("upper_kurast_temple_west", 12, 12),
    ],
    "kurast_causeway": [
        ("causeway_nw_extension", 12, 4),
        ("causeway_se_roof", 36, 12),
    ],
}

KURAST_TEMPLES = (
    {"id": "ruined_temple", "area": "Ruined Temple", "level": "RuinedTemple",
     "parent_level": "KurastBazaar", "parent_area": "Kurast Bazaar",
     "parent_zone": "kurast_bazaar", "hasQuestTome": True, "layoutCount": 3,
     "fixed_slot": None, "exit_cell": (12, 4)},
    {"id": "disused_fane", "area": "Disused Fane", "level": "DisusedFane",
     "parent_level": "KurastBazaar", "parent_area": "Kurast Bazaar",
     "parent_zone": "kurast_bazaar", "hasQuestTome": False, "layoutCount": 2,
     "fixed_slot": None, "exit_cell": (12, 4)},
    {"id": "forgotten_temple", "area": "Forgotten Temple", "level": "ForgottenTemple",
     "parent_level": "UpperKurast", "parent_area": "Upper Kurast",
     "parent_zone": "upper_kurast", "hasQuestTome": False, "layoutCount": 2,
     "fixed_slot": None, "exit_cell": (12, 20)},
    {"id": "forgotten_reliquary", "area": "Forgotten Reliquary", "level": "ForgottenReliquary",
     "parent_level": "UpperKurast", "parent_area": "Upper Kurast",
     "parent_zone": "upper_kurast", "hasQuestTome": False, "layoutCount": 2,
     "fixed_slot": None, "exit_cell": (12, 4)},
    {"id": "disused_reliquary", "area": "Disused Reliquary", "level": "DisusedReliquary",
     "parent_level": "KurastCauseway", "parent_area": "Kurast Causeway",
     "parent_zone": "kurast_causeway", "hasQuestTome": False, "layoutCount": 2,
     "fixed_slot": "causeway_nw_extension", "exit_cell": (12, 4)},
    {"id": "ruined_fane", "area": "Ruined Fane", "level": "RuinedFane",
     "parent_level": "KurastCauseway", "parent_area": "Kurast Causeway",
     "parent_zone": "kurast_causeway", "hasQuestTome": False, "layoutCount": 2,
     "fixed_slot": "causeway_se_roof", "exit_cell": (4, 12)},
)


def _imul32(left: int, right: int) -> int:
    return ((left & 0xFFFFFFFF) * (right & 0xFFFFFFFF)) & 0xFFFFFFFF


def kurast_temple_rng(seed: int):
    """Mulberry32, matching the client's createDeterministicRng exactly."""
    state = (int(seed) & 0xFFFFFFFF) or 1

    def next_uint() -> int:
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        value = state
        value = _imul32(value ^ (value >> 15), value | 1)
        value ^= (value + _imul32(value ^ (value >> 7), value | 61)) & 0xFFFFFFFF
        return (value ^ (value >> 14)) & 0xFFFFFFFF

    def next_int(count: int) -> int:
        size = int(count)
        if size <= 1:
            if size == 1:
                next_uint()
            return 0
        return next_uint() % size

    return next_uint, next_int


def kurast_temple_placements(seed: int) -> list[dict]:
    """The six temples for one seed: fixed parents/quest flags, seeded picks."""
    _, next_int = kurast_temple_rng(seed)
    remaining = {zone: [slot[0] for slot in slots]
                 for zone, slots in KURAST_TEMPLE_SLOTS.items()}
    placed = []
    for temple in KURAST_TEMPLES:
        layout_variant = next_int(temple["layoutCount"])
        slot_id = temple["fixed_slot"]
        if slot_id is None:
            slots = remaining[temple["parent_zone"]]
            slot_id = slots.pop(next_int(len(slots)))
        slot = next((candidate for candidate in KURAST_TEMPLE_SLOTS[temple["parent_zone"]]
                     if candidate[0] == slot_id), None)
        if slot is None:
            raise SystemExit(f"{temple['area']}: unknown entrance slot {slot_id}")
        placed.append({
            **temple,
            "entranceSlot": slot_id,
            "entranceCell": (slot[1], slot[2]),
            "layoutVariant": layout_variant,
        })
    return placed


def apply_kurast_temple_rules(areas: list[dict], seed: int) -> list[dict]:
    """Keep Act III's temple links static while letting the seed pick slots."""
    placements = kurast_temple_placements(seed)
    by_area = {area["name"]: area for area in areas}
    if any(placement["area"] not in by_area for placement in placements):
        return areas
    for placement in placements:
        temple = by_area[placement["area"]]
        parent_area = placement["parent_area"]
        parent_exit = next((exit_point for exit_point in temple["exits"]
                            if exit_point["area"] == parent_area), None)
        exit_x, exit_y = placement["exit_cell"]
        if parent_exit is not None:
            exit_x, exit_y = parent_exit["x"], parent_exit["y"]
        temple["exits"] = [{
            "level": placement["parent_level"],
            "area": parent_area,
            "x": exit_x,
            "y": exit_y,
        }]
        temple["parentZone"] = placement["parent_zone"]
        temple["hasQuestTome"] = placement["hasQuestTome"]
        temple["layoutVariant"] = placement["layoutVariant"]
        temple["entranceSlot"] = placement["entranceSlot"]
        surface = by_area.get(parent_area)
        if surface is None:
            continue
        entrance_x, entrance_y = placement["entranceCell"]
        surface_exit = next((exit_point for exit_point in surface["exits"]
                             if exit_point["area"] == placement["area"]), None)
        if surface_exit is None:
            surface_exit = {
                "level": placement["level"],
                "area": placement["area"],
                "x": entrance_x,
                "y": entrance_y,
            }
            surface["exits"].append(surface_exit)
        else:
            surface_exit["level"] = placement["level"]
            surface_exit["area"] = placement["area"]
            surface_exit["x"] = entrance_x
            surface_exit["y"] = entrance_y
    return areas


#: One entry per act the reference generator has an answer for: the saved dump,
#: the plan it produces, the area names, and how the dump is labelled.
ACTS = {
    1: (ACT1_AREAS, "seed1337-act1-normal.json", "act1-seed1337-rooms.json",
        "reference generator, seed 1337, Acts 1, Normal"),
    2: (ACT2_AREAS, "seed1337-act2-normal.json", "act2-seed1337-rooms.json",
        "reference generator, seed 1337, Act 2, Normal"),
    3: (ACT3_AREAS, "seed1337-act3-normal.json", "act3-seed1337-rooms.json",
        "reference generator, seed 1337, Act 3, Normal"),
    4: (ACT4_AREAS, "seed1337-act4-normal.json", "act4-seed1337-rooms.json",
        "reference generator, seed 1337, Act 4, Normal"),
    5: (ACT5_AREAS, "seed1337-act5-normal.json", "act5-seed1337-rooms.json",
        "reference generator, seed 1337, Act 5, Normal"),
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


def preset_variants(record: dict[str, str]) -> list[tuple[int, str]]:
    out = []
    for index in range(1, 7):
        name = record.get(f"File{index}", "0")
        if name and name != "0":
            out.append((index, "global/tiles/" + name.replace("\\", "/").lower()))
    return out


def preset_path(record: dict[str, str], variant: int = 1) -> str | None:
    """The DS1 a preset row names, as the extraction spells it.

    A preset offers up to six variations; the first one that is a file is the
    room's base piece.  A known room may need another listed variant, because
    the seed's own collision was built from that piece.
    """
    names = [record.get(f"File{index}", "0") for index in range(1, 7)]
    if 1 <= variant <= len(names):
        chosen = names[variant - 1]
        if chosen and chosen != "0":
            return "global/tiles/" + chosen.replace("\\", "/").lower()
    for name in names:
        if name and name != "0":
            return "global/tiles/" + name.replace("\\", "/").lower()
    return None


#: Jungle fields whose real border crossings must sit on the open road, not at
#: the middle of the shared room border.
OPEN_BORDER_AREAS = frozenset({"Spider Forest", "Great Marsh", "Flayer Jungle"})

#: Flayer Jungle's north border also has a wide stone archway beside its dirt
#: ramp into Lower Kurast.  The ramp way stays the main exit; this second exit
#: lies under the arch, aligned to the same map offset (Flayer cell + (8, 56)
#: is the matching Lower Kurast cell).  The arch art stays in place.
LOWER_KURAST_ARCHWAY_EXITS = {
    ("Flayer Jungle", "Lower Kurast"): {"x": 30, "y": 0, "width": 4},
    ("Lower Kurast", "Flayer Jungle"): {"x": 38, "y": 56, "width": 4},
}


def open_border_exit(level: dict, x: int, y: int,
                     width: int, height: int) -> tuple[int, int]:
    """Snap an exit near a map edge onto the nearest open crossing there.

    ``adjacents`` names every room side along a shared border, so its middle
    can fall in trees.  The collision grid shows where the road really crosses
    the edge.  Pick the open run on the nearest edge that is closest to the
    old exit and return the centre cell of that run.
    """
    encoded = level.get("collisionDeflateB64")
    unit_width = level.get("collisionWidth") or 0
    unit_height = level.get("collisionHeight") or 0
    if not encoded or unit_width <= 0 or unit_height <= 0:
        return x, y
    try:
        units = zlib.decompress(base64.b64decode(encoded))
    except zlib.error:
        return x, y
    if len(units) != unit_width * unit_height * 2:
        return x, y

    def free(unit_x: int, unit_y: int) -> bool:
        offset = (unit_y * unit_width + unit_x) * 2
        return units[offset] == 0 and units[offset + 1] == 0

    edges = {
        "top": (y, width, lambda along: [free(along, d) for d in range(FIFTHS)], x),
        "bottom": (height - 1 - y, width,
                   lambda along: [free(along, unit_height - 1 - d) for d in range(FIFTHS)], x),
        "left": (x, height, lambda along: [free(d, along) for d in range(FIFTHS)], y),
        "right": (width - 1 - x, height,
                  lambda along: [free(unit_width - 1 - d, along) for d in range(FIFTHS)], y),
    }
    edge = min(edges, key=lambda name: edges[name][0])
    distance, extent, band_open, median = edges[edge]
    if distance > 8:
        return x, y
    open_units = [any(band_open(along)) for along in range(extent * FIFTHS)]
    runs: list[tuple[int, int]] = []
    start = None
    for index, opened in enumerate(open_units + [False]):
        if opened and start is None:
            start = index
        elif not opened and start is not None:
            if index - start >= 3:
                runs.append((start, index - 1))
            start = None
    if not runs:
        return x, y
    median_unit = median * FIFTHS
    start, end = min(runs, key=lambda run: abs((run[0] + run[1]) / 2 - median_unit))
    centre_cell = int(round((start + end) / 2 / FIFTHS))
    centre_cell = max(0, min(extent - 1, centre_cell))
    if edge == "top":
        return centre_cell, 0
    if edge == "bottom":
        return centre_cell, height - 1
    if edge == "left":
        return 0, centre_cell
    return width - 1, centre_cell


#: Open runs of cells this close along a shared border belong to one dirt-path
#: crossing.  A jungle road that splits around a tree line for a few cells is
#: still one wide ramp, not two separate exits.
CROSSING_GAP_CELLS = 8


def open_border_crossings(level: dict, x: int, y: int,
                          width: int, height: int) -> list[tuple[int, int, int]]:
    """All road crossings on the shared border edge, as (x, y, width) cells.

    The collision grid of a jungle field shows every place a road really leaves
    the level.  Runs split only by a small tree divider are grouped into one
    ramp whose width covers the whole group, so a section with two dirt paths
    gets one wider ramp instead of two narrow ones.
    """
    encoded = level.get("collisionDeflateB64")
    unit_width = level.get("collisionWidth") or 0
    unit_height = level.get("collisionHeight") or 0
    if not encoded or unit_width <= 0 or unit_height <= 0:
        return []
    try:
        units = zlib.decompress(base64.b64decode(encoded))
    except zlib.error:
        return []
    if len(units) != unit_width * unit_height * 2:
        return []

    def free(unit_x: int, unit_y: int) -> bool:
        offset = (unit_y * unit_width + unit_x) * 2
        return units[offset] == 0 and units[offset + 1] == 0

    edges = {
        "top": (y, width, lambda along: [free(along, d) for d in range(FIFTHS)], x),
        "bottom": (height - 1 - y, width,
                   lambda along: [free(along, unit_height - 1 - d) for d in range(FIFTHS)], x),
        "left": (x, height, lambda along: [free(d, along) for d in range(FIFTHS)], y),
        "right": (width - 1 - x, height,
                  lambda along: [free(unit_width - 1 - d, along) for d in range(FIFTHS)], y),
    }
    edge = min(edges, key=lambda name: edges[name][0])
    distance, extent, _, _ = edges[edge]
    if distance > 8:
        return []
    # Read the edge one whole cell at a time with the same majority rule the
    # walkable grid uses, so both ends of a join agree on the same crossing
    # centre and ramp width.
    open_cells: list[bool] = []
    for cell in range(extent):
        walls = 0
        for along_sub in range(FIFTHS):
            along_unit = cell * FIFTHS + along_sub
            if along_unit >= (unit_width if edge in ("top", "bottom") else unit_height):
                walls += 2 * FIFTHS
                continue
            for across_sub in range(FIFTHS):
                if edge == "top":
                    unit_x, unit_y = along_unit, across_sub
                elif edge == "bottom":
                    unit_x, unit_y = along_unit, unit_height - 1 - across_sub
                elif edge == "left":
                    unit_x, unit_y = across_sub, along_unit
                else:
                    unit_x, unit_y = unit_width - 1 - across_sub, along_unit
                if not (0 <= unit_x < unit_width and 0 <= unit_y < unit_height):
                    walls += 2
                    continue
                offset = (unit_y * unit_width + unit_x) * 2
                if units[offset] or units[offset + 1]:
                    walls += 1
        open_cells.append(walls * 2 <= FIFTHS * FIFTHS)
    runs: list[tuple[int, int]] = []
    start = None
    for index, opened in enumerate(open_cells + [False]):
        if opened and start is None:
            start = index
        elif not opened and start is not None:
            runs.append((start, index - 1))
            start = None
    groups: list[tuple[int, int]] = []
    for run_start, run_end in runs:
        if groups and run_start - groups[-1][1] - 1 <= CROSSING_GAP_CELLS:
            groups[-1] = (groups[-1][0], run_end)
        else:
            groups.append((run_start, run_end))
    crossings: list[tuple[int, int, int]] = []
    for group_start, group_end in groups:
        centre_cell = max(0, min(extent - 1, (group_start + group_end + 1) // 2))
        span_cells = group_end - group_start + 1
        if edge == "top":
            crossings.append((centre_cell, 0, span_cells))
        elif edge == "bottom":
            crossings.append((centre_cell, height - 1, span_cells))
        elif edge == "left":
            crossings.append((0, centre_cell, span_cells))
        else:
            crossings.append((width - 1, centre_cell, span_cells))
    return crossings


def exits_of(level: dict, areas: dict[str, str]) -> list[dict]:
    """One exit per neighbouring area, at the middle of the join the game made.

    ``adjacents`` lists a bridge per room side along the join, so a wide join has
    many entries.  The middle one is the join's centre, which is where the hero
    walks when he crosses at that area's gate.  A jungle field joins its
    neighbour along a whole edge, and its collision grid can show more than one
    road crossing there; each crossing becomes its own exit, and a crossing made
    of two dirt paths carries the full width of its ramp.
    """
    joins: dict[str, list[tuple[int, int]]] = {}
    for adjacent in level.get("adjacents", []):
        joins.setdefault(adjacent["name"], []).append((adjacent["bridgeX"], adjacent["bridgeY"]))
    current_area = areas.get(level["name"])
    width = level["size"][0] // FIFTHS
    height = level["size"][1] // FIFTHS
    exits = []
    for name, points in joins.items():
        points.sort()
        x, y = points[len(points) // 2]
        x, y = x // FIFTHS, y // FIFTHS
        neighbour_area = areas.get(name, name)
        if current_area in OPEN_BORDER_AREAS and neighbour_area in OPEN_BORDER_AREAS:
            old_x, old_y = x, y
            x, y = open_border_exit(level, x, y, width, height)
            crossings = open_border_crossings(level, old_x, old_y, width, height)
            if crossings:
                primary = min(range(len(crossings)), key=lambda index: (
                    abs(crossings[index][0] - x) + abs(crossings[index][1] - y)
                ))
                ordered = [crossings[primary]] + [
                    crossing for index, crossing in enumerate(crossings)
                    if index != primary
                ]
                for crossing_x, crossing_y, span in ordered:
                    exits.append({
                        "level": name,
                        "area": neighbour_area,
                        "x": crossing_x,
                        "y": crossing_y,
                        "width": span,
                    })
                continue
        exits.append({
            "level": name,
            "area": neighbour_area,
            "x": x,
            "y": y,
        })
        archway = LOWER_KURAST_ARCHWAY_EXITS.get((current_area, neighbour_area))
        if archway:
            exits.append({
                "level": name,
                "area": neighbour_area,
                "x": archway["x"],
                "y": archway["y"],
                "width": archway["width"],
                "keepWalls": True,
            })
    return exits


def collision_cells(level: dict, left: int, top: int,
                    width: int, height: int) -> dict | None:
    """The game's own walkable grid, read down to whole cells.

    The dump carries the level's collision grid at a fifth of a tile: one
    uint16 per unit, zero where the hero can walk.  A cell is blocked when most
    of its twenty-five units are, which is the game's floor at the cell the
    client walks on.
    """
    encoded = level.get("collisionDeflateB64")
    if not encoded or not width or not height:
        return None
    unit_width = level.get("collisionWidth") or 0
    unit_height = level.get("collisionHeight") or 0
    if unit_width <= 0 or unit_height <= 0:
        return None
    try:
        units = zlib.decompress(base64.b64decode(encoded))
    except zlib.error:
        return None
    if len(units) != unit_width * unit_height * 2:
        return None
    blocked = bytearray((width * height + 7) // 8)
    for row in range(height):
        for column in range(width):
            walls = 0
            for sub_row in range(FIFTHS):
                unit_row = top + row * FIFTHS + sub_row
                if not (0 <= unit_row < unit_height):
                    walls += 2 * FIFTHS
                    continue
                base = unit_row * unit_width
                for sub_column in range(FIFTHS):
                    unit_column = left + column * FIFTHS + sub_column
                    if not (0 <= unit_column < unit_width):
                        walls += 2
                        continue
                    offset = (base + unit_column) * 2
                    if units[offset] or units[offset + 1]:
                        walls += 1
            if walls * 2 > FIFTHS * FIFTHS:
                index = row * width + column
                blocked[index // 8] |= 1 << (index % 8)
    return {
        "width": width,
        "height": height,
        "units": [unit_width, unit_height],
        "blocked": base64.b64encode(bytes(blocked)).decode("ascii"),
    }


def grouped_placements(level: dict, presets: dict[int, dict[str, str]],
                       source: Path, area: str) -> list[dict]:
    """Gather the dump's 8x8 subrooms into one placement per preset piece.

    A large jungle or city preset is cut into 8x8 rooms in the seed dump, all
    carrying that preset's Def.  Laid down one by one they repeated the whole
    DS1 for every subroom; here each rectangle the preset names is assembled
    into the single placement it is in the game and given the FileN variation
    whose own objects sit where the seed dump put the level's objects.
    """
    raw_rooms = level.get("rooms") or ()
    if not raw_rooms:
        return []
    occupied: dict[tuple[int, int], tuple[int, int]] = {}
    for index, room in enumerate(raw_rooms):
        ax = room["x"] // FIFTHS
        ay = room["y"] // FIFTHS
        rw = room["sizeX"] // FIFTHS
        rh = room["sizeY"] // FIFTHS
        for yy in range(ay, ay + rh):
            for xx in range(ax, ax + rw):
                occupied[(xx, yy)] = (index, room["roomNo"])
    dump_object_positions = {
        (item["x"], item["y"])
        for item in level.get("presets", ())
        if isinstance(item.get("x"), int) and isinstance(item.get("y"), int)
    }
    scene_objects: dict[str, list[tuple[int, int]]] = {}
    consumed: set[tuple[int, int]] = set()
    placements: list[dict] = []
    for ax, ay in sorted(occupied, key=lambda point: (point[1], point[0])):
        if (ax, ay) in consumed:
            continue
        index, room_no = occupied[(ax, ay)]
        room = raw_rooms[index]
        record = presets.get(room_no)
        if not record:
            raise SystemExit(f"{area}: room {room_no} has no LvlPrest row")
        try:
            preset_width = int(record.get("SizeX", "0"))
            preset_height = int(record.get("SizeY", "0"))
        except ValueError:
            preset_width = preset_height = 0
        if preset_width <= 0 or preset_height <= 0:
            # SizeX/SizeY = 0 means the preset fills its own DS1.  The dump cuts
            # that DS1 into 8x8 subrooms, so the real size must come from the
            # DS1 itself; using the subroom size laid the whole map down once
            # per subroom, with every copy overlapping the next.
            for _, variant_path in preset_variants(record):
                if not (source / variant_path).is_file():
                    continue
                preset_scene = tristram.read_scene(source / variant_path)
                preset_width = max(1, preset_scene.width - 1)
                preset_height = max(1, preset_scene.height - 1)
                break
        room_width = room["sizeX"] // FIFTHS
        room_height = room["sizeY"] // FIFTHS
        width = preset_width if preset_width > 0 else room_width
        height = preset_height if preset_height > 0 else room_height
        cells = [(xx, yy) for yy in range(ay, ay + height)
                 for xx in range(ax, ax + width)]
        if not all(cell in occupied and occupied[cell][1] == room_no
                   and cell not in consumed for cell in cells):
            width, height = room_width, room_height
            cells = [(xx, yy) for yy in range(ay, ay + height)
                     for xx in range(ax, ax + width)]
            cells = [cell for cell in cells if cell in occupied and cell not in consumed]
        for cell in cells:
            consumed.add(cell)
        variants = []
        for variant, path in preset_variants(record):
            if not (source / path).is_file():
                continue
            if path not in scene_objects:
                try:
                    scene = tristram.read_scene(source / path)
                    scene_objects[path] = [(obj.x, obj.y) for obj in scene.objects]
                except (OSError, ValueError):
                    scene_objects[path] = []
            positions = scene_objects[path]
            origin_x = ax * FIFTHS
            origin_y = ay * FIFTHS
            matched = sum(1 for px, py in positions
                          if (origin_x + px, origin_y + py) in dump_object_positions)
            unmatched = len(positions) - matched
            variants.append((matched, -unmatched, -variant, path))
        if variants and max(variants)[0] > 0:
            path = max(variants)[3]
        else:
            variant = ROOM_POSITION_VARIANT_OVERRIDES.get(
                (area, ax, ay),
                ROOM_VARIANT_OVERRIDES.get((area, room_no), 1),
            )
            path = preset_path(record, variant)
        if path is None:
            continue  # an empty room: the field has no art there
        placements.append({
            "path": path,
            "name": record.get("Name", ""),
            "x": ax,
            "y": ay,
            "width": width,
            "height": height,
        })
    return placements


def build_plan(source: Path, dump: Path, areas: dict[str, str],
               label: str, group_large_rooms: bool = False,
               apply_kurast_temples: bool = False) -> dict:
    presets = presets_by_def(source)
    document = json.loads(dump.read_text(encoding="latin-1"), strict=False)
    planned = []
    for level in document["levels"]:
        area = areas.get(level["name"])
        if area is None:
            continue
        if group_large_rooms:
            rooms = grouped_placements(level, presets, source, area)
        else:
            rooms = []
            for room in level["rooms"]:
                record = presets.get(room["roomNo"])
                if not record:
                    raise SystemExit(f"{area}: room {room['roomNo']} has no LvlPrest row")
                variant = ROOM_POSITION_VARIANT_OVERRIDES.get(
                    (area, room["x"] // FIFTHS, room["y"] // FIFTHS),
                    ROOM_VARIANT_OVERRIDES.get((area, room["roomNo"]), 1),
                )
                path = preset_path(record, variant)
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
        exits = exits_of(level, areas)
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
        shift_left = min((room["x"] for room in level["rooms"]), default=0)
        shift_top = min((room["y"] for room in level["rooms"]), default=0)
        walkable = collision_cells(level, shift_left, shift_top,
                                   max(width, 1), max(height, 1))
        planned.append({
            "name": area,
            "levelNo": level["levelNo"],
            "origin": level["origin"],
            "size": [max(width, 1), max(height, 1)],
            "tableSize": [level["size"][0] // FIFTHS, level["size"][1] // FIFTHS],
            "rooms": rooms,
            "exits": exits,
            "tells": level.get("tells", []),
            **({"walkable": walkable} if walkable else {}),
        })
    if apply_kurast_temples:
        apply_kurast_temple_rules(planned, document["seed"])
    return {
        "seed": document["seed"],
        "source": label,
        "areas": planned,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--act", type=int, default=1, choices=sorted(ACTS))
    parser.add_argument("--dump", type=Path)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    areas, dump_name, plan_name, label = ACTS[args.act]
    dump = args.dump or PROJECT_ROOT / "tools" / "d2-levels" / dump_name
    plan_path = PROJECT_ROOT / "tools" / "d2-levels" / plan_name
    plan = build_plan(args.source, dump, areas, label, group_large_rooms=args.act == 3,
                      apply_kurast_temples=args.act == 3)
    if args.write:
        plan_path.write_text(json.dumps(plan, indent=1) + "\n", encoding="utf-8")
        print(f"wrote {plan_path}")
    if args.check:
        saved = json.loads(plan_path.read_text(encoding="utf-8"))
        if saved != plan:
            raise SystemExit("the saved room plan differs from the dump; run --write")
        print("the saved room plan matches the seed dump")
    for area in plan["areas"]:
        print(f'{area["name"]:<28} {area["size"][0]:>3}x{area["size"][1]:<3} cells  '
              f'{len(area["rooms"]):>3} rooms  {len(area["exits"])} exits')


if __name__ == "__main__":
    main()
