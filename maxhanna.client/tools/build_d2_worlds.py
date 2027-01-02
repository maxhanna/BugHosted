"""Build Diablo II campaign worlds out of the game's own DS1 map chunks.

Diablo II does not paint its ground from a swatch of loose diamonds: each area is
assembled from hand-authored ``.ds1`` chunks laid on the level grid (the ``wild``
and ``cate`` presets for Act I, the desert, sewer, tomb and sanctuary rooms for
Act II, the jungle and Kurast city chunks for Act III, the mesa and lava set
pieces for Act IV, and the expansion's snowfield, ice cave and Baal's-lair chunks
for Act V), and every chunk cell names a tile in the DT1 sets its DS1 lists.
Each floor entry is already a 5x5 blend family, so the transitions between grass,
dirt and stone come straight out of the preset instead of being faked at runtime.

This tool reproduces that build deterministically (chunk N at grid cell N, no
random rolls) so every area renders the same world every run, then exports what
the client needs to draw it exactly as the editor would:

    <slug>-ground.png       floors, shadows and lower walls, in tile order
    <slug>-walls.png        packed upper walls / solid props for depth sorting
    <slug>-walls.json       backdrop-relative placements for those strips
    <slug>-walls-collision.bin   compressed one-bit mask in the same pixel space

Usage:
    python tools/build_d2_worlds.py                 # every campaign act
    python tools/build_d2_worlds.py --act 1
    python tools/build_d2_worlds.py --act 1 --preview .tmp-a1-blood-moor.png
"""

from __future__ import annotations

import base64

import argparse
import hashlib
import json
import random
import re
import struct
import sys
import zlib
from collections import deque
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

# Full-resolution Act III fields (Spider Forest is 20480x10496) exceed Pillow's
# default decompression-bomb guard when cropped into ground tiles.
Image.MAX_IMAGE_PIXELS = None

import render_d2r_tristram as tristram

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"
GENERATED_TS = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-worlds.generated.ts"
RAMP_TORCH = ASSET_ROOT / "campaign-ramp-torch.png"
RAMP_TORCH_TS = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-ramp-torch-assets.generated.ts"
# Seconds a frame of the torch's flame loop is held: the classic object animations
# run at a little under ten frames a second, which is what the flame was drawn for.
RAMP_TORCH_FRAME_SECONDS = 0.08
DEFAULT_SOURCE = next(
    (path for path in (
        Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
        Path("D:/d2r extract/data"),
        Path("D:/d2 extract/data"),
    ) if path.is_dir()),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)

# The open sea is a water plane in Diablo II, not floor tiles: the town's preset
# leaves that ground flat and the engine paints its water over it.  These are
# the water plane's own textures, the ones its preset asks for: the fine grain
# of the harbour floor, the ocean's ripple normal, and its foam.
SEA_TILE = 1024
# Act III ground is exported as full-resolution map tiles.  Each tile is a
# multiple of the 160x80 isometric cell so seams land on tile edges, and the
# client draws only the tiles the camera can see instead of one giant sheet.
GROUND_TILE_SIZE = 2560
SEA_GRAIN = "act3/docktown/act3_docktown_water/act3_docktown_water01_alb"
SEA_RIPPLES = "global/water/water_ocean02_NRM"
SEA_FOAM = "global/water/foam_swamp01_MSK"

TILE_WIDTH = tristram.TILE_WIDTH
TILE_HEIGHT = tristram.TILE_HEIGHT
WALL_Y_OFFSET = tristram.WALL_Y_OFFSET
BACKDROP_GAMMA = tristram.BACKDROP_GAMMA
ARENA_BACKGROUND = tristram.ARENA_BACKGROUND

# A strip of empty tiles kept above the assembled chunks so tall walls from the
# top row are not clipped by the exported image.
TOP_MARGIN = 256
# The hero's body on the exported mask, read the same way the client reads it when
# it decides how far along an exit it can stand.
BODY_CLEARANCE = 12
BODY_PROBES = ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1),
               (0.707, 0.707), (-0.707, 0.707), (0.707, -0.707), (-0.707, -0.707))
BODY_STEPS = ((1, 0), (-1, 0), (0, 1), (0, -1))
WALK_ROUTE_WIDTH = 240
WALK_ROUTE_CLEARING_RADIUS = 360
WALK_ROUTE_WAYPOINT_OFFSET = 400
#: Radius of the clearing at each end of a spur, in map pixels.
SPUR_CLEARING_RADIUS = 280
# Alpha threshold for the tree strips that are two halves of one sprite.  If a
# cleared road removes one half, the other half shows a straight cut edge.
WALL_SEAM_ALPHA = 60

# Diablo II marks the space outside a preset's rooms with its "blank" tile: main
# index 30 of the shared outdoor blank.dt1, a flat black diamond.  Every catacomb
# and tomb preset sets lvlprest's FillBlanks for it, and their own tilesets never
# define the table, so those cells drew as black holes between the rooms.  They
# are filled with the area's own floor instead.
VOID_MAIN_INDEX = 30


def is_void_cell(cell: int) -> bool:
    return bool(cell) and not cell & 0x80000000 and (cell >> 20) & 0x3F == VOID_MAIN_INDEX


def is_pop_marker(cell: int, orientation: int) -> bool:
    """A preset's pop trigger tile.

    LvlPrest's Pops count uses wall-exit cells (tile types 12/13) whose main
    index is 8..29.  The game skips these cells when it loads a room: they
    only mark where the pop region starts and which tile style it removes.
    """
    return bool(cell) and (orientation & 0xFF) in (12, 13) \
        and 8 <= (cell >> 20) & 0x3F <= 29


def floor_cells(layers: list[tristram.Layer], count: int) -> bytearray:
    """Cells painted with real floor art: not the blank void tile, not hidden."""
    covered = bytearray(count)
    for layer in layers:
        if layer.kind != "floor":
            continue
        for index, cell in enumerate(layer.cells):
            if cell and not cell & 0x80000000 and not is_void_cell(cell):
                covered[index] = 1
    return covered


def wall_cells(layers: list[tristram.Layer], count: int) -> set[int]:
    """Cells with something built on them; the flood below cannot pass them."""
    walls = set()
    for layer in layers:
        if layer.kind != "wall":
            continue
        for index, cell in enumerate(layer.cells):
            if not cell or cell & 0x80000000:
                continue
            # A roof hangs over the floor instead of standing on it.
            if layer.orientations and (layer.orientations[index] & 0xFF) == 15:
                continue
            walls.add(index)
    return walls


def outside_cells(covered: bytearray, walls: set[int], width: int, height: int) -> bytearray:
    """Cells with no floor that a flood from the map border can reach.

    Those are the black rock a preset leaves outside its rooms.  A gap the flood
    cannot reach is a hole *inside* the level (the notch where four rooms meet),
    and that one does have to be paved over.
    """
    outside = bytearray(len(covered))
    stack: list[int] = []
    for index in range(len(covered)):
        row, column = divmod(index, width)
        border = row == 0 or row == height - 1 or column == 0 or column == width - 1
        if border and not covered[index] and index not in walls:
            outside[index] = 1
            stack.append(index)
    while stack:
        index = stack.pop()
        row, column = divmod(index, width)
        for next_row, next_column in ((row - 1, column), (row + 1, column),
                                      (row, column - 1), (row, column + 1)):
            if not (0 <= next_row < height and 0 <= next_column < width):
                continue
            neighbour = next_row * width + next_column
            if covered[neighbour] or outside[neighbour] or neighbour in walls:
                continue
            outside[neighbour] = 1
            stack.append(neighbour)
    return outside


# A cell whose own diamond the picture paints almost entirely empty or flat black
# is rock, not floor: an interior's bitmaps give its empty rock a floor tile of
# its own, so the cell counts as covered and nothing blocks it.  The hero can then
# walk into the black and stand in it.
ROCK_CELL_SHARE = 0.55
ROCK_DARK_LUMA = 32


def rock_cell_mask(scene: tristram.Scene, colors: np.ndarray) -> Image.Image | None:
    """Cells the picture paints as empty or flat dark rock, stamped solid."""
    left, top, width, height = crop_origin(scene)
    luma = (colors[:, :, 0].astype(np.float32) * 0.299
            + colors[:, :, 1].astype(np.float32) * 0.587
            + colors[:, :, 2].astype(np.float32) * 0.114)
    dark = luma < ROCK_DARK_LUMA
    background = colors[0, 0]
    empty = np.all(colors == background, axis=2)
    gone = dark | empty
    kernel = np.asarray(cell_diamond(), dtype=bool)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    stamped = 0
    for row in range(scene.height):
        for column in range(scene.width):
            tile_x = origin_x + (column - row) * TILE_WIDTH // 2 - left
            tile_y = origin_y + (column + row) * TILE_HEIGHT // 2 - top
            if tile_x < 0 or tile_y < 0 \
                    or tile_x + TILE_WIDTH > width or tile_y + TILE_HEIGHT > height:
                continue
            window = gone[tile_y:tile_y + TILE_HEIGHT, tile_x:tile_x + TILE_WIDTH]
            if window.shape != kernel.shape:
                continue
            if window[kernel].mean() < ROCK_CELL_SHARE:
                continue
            draw_diamond(draw, tile_x, tile_y)
            stamped += 1
    if not stamped:
        return None
    print(f"  {stamped} rock cells under the empty dark")
    return mask


def seam_between_rooms(covered: bytearray, width: int, height: int,
                       index: int, reach: int = 3) -> bool:
    """Whether floor stands within ``reach`` cells on both sides of a seam cell."""
    row, column = divmod(index, width)
    left = any(covered[row * width + column - step]
               for step in range(1, reach + 1) if column - step >= 0)
    right = any(covered[row * width + column + step]
                for step in range(1, reach + 1) if column + step < width)
    if left and right:
        return True
    up = any(covered[(row - step) * width + column]
             for step in range(1, reach + 1) if row - step >= 0)
    down = any(covered[(row + step) * width + column]
               for step in range(1, reach + 1) if row + step < height)
    return up and down


def pave_seam_cells(layers: list[tristram.Layer], width: int, height: int,
                    columns: int, rows: int,
                    step_x: int, step_y: int) -> int:
    """Pave the blank rim cells two neighbours share on a stepped grid.

    Each preset leaves its outermost row and column blank, so the ring it shares
    with the room next to it is painted by neither of them: a black seam through
    the level, with the presets' arches standing on it.  Those cells belong to
    the rooms, and between the arches they are the corridor the hero walks, so
    they are paved with the floor the rooms around them use.  Nothing else is
    touched: the rock beyond the rooms stays rock.
    """
    count = width * height
    covered = floor_cells(layers, count)
    walls = wall_cells(layers, count)
    seams = bytearray(count)
    for number in range(1, rows):
        row = number * step_y
        if row >= height - 1:
            continue
        for column in range(1, width - 1):
            seams[row * width + column] = 1
    for number in range(1, columns):
        column = number * step_x
        if column >= width - 1:
            continue
        for row in range(1, height - 1):
            seams[row * width + column] = 1
    filled = 0
    for layer in layers:
        if layer.kind != "floor":
            continue
        counts: dict[int, int] = {}
        for cell in layer.cells:
            if not cell or cell & 0x80000000 or is_void_cell(cell):
                continue
            counts[cell] = counts.get(cell, 0) + 1
        if not counts:
            continue
        fill = max(counts.items(), key=lambda item: item[1])[0]
        cells = list(layer.cells)
        for index in range(count):
            if not seams[index] or covered[index] or index in walls:
                continue
            # Only the rim two rooms share is paved.  Paving every grid line drew
            # long blank bands across the black rock between the halls of the
            # Barracks, where no room stands on either side of the seam.
            if not seam_between_rooms(covered, width, height, index):
                continue
            cell = cells[index]
            if cell and not (cell & 0x80000000) and not is_void_cell(cell):
                continue
            cells[index] = fill
            filled += 1
        layer.cells = tuple(cells)
        break
    return filled


def fill_room_corner_gaps(layers: list[tristram.Layer], width: int, height: int) -> int:
    """Pave blank cells fenced in by two or more floor sides.

    A double-width blank rim (such as the two-cell margin on the left of the
    jail stair presets) leaves one blank column inside the room after the seam
    pass has paved the grid line itself.  Between two walls it shows as a
    black notch at a corner, so it is paved like the surrounding floor.
    """
    count = width * height
    covered = floor_cells(layers, count)
    walls = wall_cells(layers, count)
    gaps: list[int] = []
    for index in range(count):
        if covered[index] or index in walls:
            continue
        row, column = divmod(index, width)
        neighbours = 0
        for next_row, next_column in ((row - 1, column), (row + 1, column),
                                      (row, column - 1), (row, column + 1)):
            if 0 <= next_row < height and 0 <= next_column < width:
                if covered[next_row * width + next_column]:
                    neighbours += 1
        if neighbours >= 2:
            gaps.append(index)
    if not gaps:
        return 0
    filled = 0
    for layer in layers:
        if layer.kind != "floor":
            continue
        counts: dict[int, int] = {}
        for cell in layer.cells:
            if not cell or cell & 0x80000000 or is_void_cell(cell):
                continue
            counts[cell] = counts.get(cell, 0) + 1
        if not counts:
            continue
        fill = max(counts.items(), key=lambda item: item[1])[0]
        cells = list(layer.cells)
        for index in gaps:
            cell = cells[index]
            if cell and not (cell & 0x80000000) and not is_void_cell(cell):
                continue
            cells[index] = fill
            filled += 1
        layer.cells = tuple(cells)
    return filled


def cave_rock_void(rooms: tuple[tuple[str, int, int, int, int], ...]) -> bool:
    """Whether these seed rooms are cave presets whose blank cells are rock.

    Act I's cave DS1s paint their walls inside the floor layer and leave the
    solid rock outside them blank.  Those blank cells are not missing floor at
    a room junction: paving them put floor behind the cave walls where the
    hero can never walk.  Leave them as the dark rock the preset authored.
    """
    return bool(rooms) and all(
        any(folder in path.replace("\\", "/").lower()
            for folder in ("/tiles/act1/caves/", "/tiles/act3/spider/"))
        for path, *_ in rooms
    )


def fill_ground_holes(layers: list[tristram.Layer], width: int, height: int,
                      pave_outside: bool = False) -> int:
    """Pave the void cells a preset leaves *inside* its rooms.

    Returns the number of cells filled.  A layer keeps one floor tile per world
    (its most common one), so the filler matches the room floor the preset
    painted around it.  The black rock beyond the rooms is left alone: that is
    the area's edge, and collision keeps the hero off it, so paving it turned
    every catacomb level into one flat sheet of repeated tiles.  ``pave_outside``
    is for a level whose rooms leave black cells *inside* the grid as well, where
    an unpaved cell would be a block the hero can see nothing in.
    """
    count = max(len(layer.cells) for layer in layers)
    covered = floor_cells(layers, count)
    walls = wall_cells(layers, count)
    outside = outside_cells(covered, walls, width, height) if not pave_outside else bytearray(count)
    filled = 0
    pave_blank = True
    for layer in layers:
        if layer.kind != "floor":
            continue
        counts: dict[int, int] = {}
        for cell in layer.cells:
            if not cell or cell & 0x80000000 or is_void_cell(cell):
                continue
            counts[cell] = counts.get(cell, 0) + 1
        if not counts:
            continue
        fill = max(counts.items(), key=lambda item: item[1])[0]
        cells = list(layer.cells)
        for index, cell in enumerate(cells):
            if covered[index] or outside[index]:
                continue
            if is_void_cell(cell) or (cell & 0x80000000 and index not in walls):
                cells[index] = fill
                filled += 1
            elif not cell and pave_blank:
                # A cell the preset leaves completely blank inside its walls is
                # still part of the room; the one at the junction of four rooms
                # is where an area change drops the hero.
                cells[index] = fill
                filled += 1
        layer.cells = tuple(cells)
        pave_blank = False
    return filled


def trim_unreachable_floor(scene: tristram.Scene) -> int:
    """Clear the ground a cave's ways cannot reach, keeping a lane to each way.

    The hole and seam fillers pave every cell a preset leaves inside its walls.
    In the Maggot Lair those cells are the black rock inside a tunnel loop, so
    the level becomes broad sheets of dirt between the tunnels.  This keeps the
    authored tunnel floor, paints a one-cell lane from each way to it, and
    clears every other floor cell the ways cannot walk to.
    """
    count = scene.width * scene.height
    walls = wall_cells(scene.layers, count)
    floor = floor_cells(scene.layers, count)
    authored = getattr(scene, "authored_floor", None)
    if authored is None or len(authored) != count:
        authored = floor
    floor_layers = [layer for layer in scene.layers if layer.kind == "floor"]
    if not floor_layers:
        return 0
    counts: dict[int, int] = {}
    for layer in floor_layers:
        for cell in layer.cells:
            if cell and not cell & 0x80000000 and not is_void_cell(cell):
                counts[cell] = counts.get(cell, 0) + 1
    if not counts:
        return 0
    fill = max(counts.items(), key=lambda item: item[1])[0]
    # A way can stand on a stair hole outside the tunnel floor.  Paint the
    # shortest lane through the open cells to the nearest authored floor cell,
    # so the way is a narrow tunnel mouth rather than an island in the rock.
    for way in getattr(scene, "campaign_ways", ()):
        column = int(round(way["x"]))
        row = int(round(way["y"]))
        if not (0 <= column < scene.width and 0 <= row < scene.height):
            continue
        start = row * scene.width + column
        if start in walls or authored[start]:
            continue
        previous: dict[int, int | None] = {start: None}
        queue = deque([start])
        target = None
        while queue:
            index = queue.popleft()
            if authored[index]:
                target = index
                break
            next_row, next_column = divmod(index, scene.width)
            for neighbour_row, neighbour_column in (
                    (next_row - 1, next_column), (next_row + 1, next_column),
                    (next_row, next_column - 1), (next_row, next_column + 1)):
                if not (0 <= neighbour_row < scene.height
                        and 0 <= neighbour_column < scene.width):
                    continue
                neighbour = neighbour_row * scene.width + neighbour_column
                if neighbour in walls or neighbour in previous:
                    continue
                previous[neighbour] = index
                queue.append(neighbour)
        if target is None:
            continue
        cells = list(floor_layers[0].cells)
        index: int | None = target
        while index is not None:
            if index not in walls and not authored[index]:
                cells[index] = fill
            index = previous[index]
        floor_layers[0].cells = tuple(cells)
    floor = floor_cells(scene.layers, count)
    reachable = bytearray(count)
    queue = deque()
    for way in getattr(scene, "campaign_ways", ()):
        column = int(round(way["x"]))
        row = int(round(way["y"]))
        if not (0 <= column < scene.width and 0 <= row < scene.height):
            continue
        start = row * scene.width + column
        if start in walls or reachable[start]:
            continue
        reachable[start] = 1
        queue.append(start)
    while queue:
        index = queue.popleft()
        row, column = divmod(index, scene.width)
        for next_row, next_column in ((row - 1, column), (row + 1, column),
                                      (row, column - 1), (row, column + 1)):
            if not (0 <= next_row < scene.height and 0 <= next_column < scene.width):
                continue
            neighbour = next_row * scene.width + next_column
            if neighbour in walls or reachable[neighbour]:
                continue
            reachable[neighbour] = 1
            queue.append(neighbour)
    trimmed = 0
    for layer in scene.layers:
        if layer.kind not in ("floor", "shadow"):
            continue
        cells = list(layer.cells)
        for index in range(count):
            if floor[index] and not reachable[index] and index not in walls:
                if cells[index]:
                    cells[index] = 0
                    trimmed += 1
        layer.cells = tuple(cells)
    return trimmed


# A floor tile whose art fills its cell's diamond covers this much of the cell.
FLOOR_FULL_SHARE = 0.98


def floor_tile_fills_cell(tile: tristram.Tile,
                          palette: list[tuple[int, int, int, int]],
                          cache: dict[int, bool]) -> bool:
    """Whether a floor tile's art covers its whole cell diamond."""
    known = cache.get(id(tile))
    if known is not None:
        return known
    canvas = Image.new("RGBA", (TILE_WIDTH, TILE_HEIGHT), (0, 0, 0, 0))
    tristram.draw_tile(canvas, tile, 0, 0, palette)
    painted = sum(1 for pixel in canvas.getdata() if pixel[3] > 0)
    full = painted >= TILE_WIDTH * TILE_HEIGHT // 2 * FLOOR_FULL_SHARE
    cache[id(tile)] = full
    return full


def pave_unpainted_cells(scene: tristram.Scene,
                         catalogue: dict[tuple[int, int, int], tristram.Tile],
                         palette: list[tuple[int, int, int, int]]) -> int:
    """Give every cell inside the level a floor, even where its own art is partial.

    A town preset paints a stair, or a wall's own face, on the cells a building
    covers and leaves the rest of those diamonds empty: the roof is over them, so
    the game never shows the gap.  The client lifts a hut's roof while the hero is
    inside its plot, and then every unpainted cell under it is a hole of nothing
    in the middle of the pavement.  A base floor layer under the preset's own
    floor tiles paves them with the floor around them, so lifting a roof shows a
    floor rather than the black beyond the map.

    Returns the number of cells paved.
    """
    count = scene.width * scene.height
    covered = floor_cells(scene.layers, count)
    walls = wall_cells(scene.layers, count)
    outside = outside_cells(covered, walls, scene.width, scene.height)
    floor_layers = [layer for layer in scene.layers if layer.kind == "floor"]
    if not floor_layers:
        return 0
    counts: dict[int, int] = {}
    for layer in floor_layers:
        for cell in layer.cells:
            if not cell or cell & 0x80000000 or is_void_cell(cell):
                continue
            counts[cell] = counts.get(cell, 0) + 1
    if not counts:
        return 0
    fill = max(counts.items(), key=lambda item: item[1])[0]
    cache: dict[int, bool] = {}
    base = [0] * len(floor_layers[0].cells)
    paved = 0
    for index in range(count):
        if outside[index]:
            continue
        filled = False
        for layer in floor_layers:
            cell = layer.cells[index]
            if not cell or cell & 0x80000000:
                continue
            tile = catalogue.get(tristram.cell_key(cell, 0))
            if tile is None or not tile.blocks:
                continue
            if floor_tile_fills_cell(tile, palette, cache):
                filled = True
                break
        if filled:
            continue
        # Pave it with the floor it stands in, not with the level's commonest
        # tile: a cell under the palace gets the palace's floor, one on the
        # pavement gets the pavement.
        column, row = index % scene.width, index // scene.width
        neighbours: dict[int, int] = {}
        for next_column, next_row in ((column - 1, row), (column + 1, row),
                                      (column, row - 1), (column, row + 1)):
            if not (0 <= next_column < scene.width and 0 <= next_row < scene.height):
                continue
            neighbour = next_row * scene.width + next_column
            for layer in floor_layers:
                cell = layer.cells[neighbour]
                if not cell or cell & 0x80000000 or is_void_cell(cell):
                    continue
                tile = catalogue.get(tristram.cell_key(cell, 0))
                if tile is None or not tile.blocks:
                    continue
                if floor_tile_fills_cell(tile, palette, cache):
                    neighbours[cell] = neighbours.get(cell, 0) + 1
                    break
        base[index] = max(neighbours.items(), key=lambda item: item[1])[0] \
            if neighbours else fill
        paved += 1
    if not paved:
        return 0
    # Floors are drawn in layer order, so the base goes under the preset's own.
    first_floor = next(index for index, layer in enumerate(scene.layers)
                       if layer.kind == "floor")
    scene.layers.insert(first_floor, tristram.Layer("floor", tuple(base), None))
    return paved


@dataclass(frozen=True)
class HouseArtRepair:
    """Replace a field hut's partial exports with a complete house from another field.

    A seed chunk can ship only part of a hut's wall art and a flat placeholder
    tile where a roof cell belongs.  The donor field carries the same house art at
    a known offset, so its sprites are copied into this field's atlas and layout.
    """
    donor_slug: str
    y_shift: int
    #: (left, top, right, bottom) of the donor house in donor map pixels.
    donor_box: tuple[int, int, int, int]
    #: The same box around the partial pieces to remove in this map.
    target_box: tuple[int, int, int, int]
    expected_sprites: int
    order_base: float
    donor_order_base: float
    order_scale: float
    #: Full hut plot as (hut, column0, row0, column1, row1).
    hut_plot: tuple[int, int, int, int, int]


@dataclass(frozen=True)
class WorldSpec:
    """One campaign area and the DS1 chunks that build it."""

    area: str
    slug: str
    #: Palette act number, 1-based, exactly as the presets reference it.
    act: int
    #: Chunk presets, relative to the extraction's ``data`` folder, in grid order.
    chunks: tuple[str, ...]
    #: Chunk layout; the chunk count must equal ``columns * rows``.
    columns: int
    rows: int
    #: A field's plan from ``d2_wilderness_seed.py``, by area name.  When set, the
    #: ring, the out rooms and the ``LvlSub`` props come from the shared plan
    #: file, so the map follows the game's own rules on one seed.
    wilderness: str | None = None
    #: A field's rooms from ``d2_seed_fields.py``, by area name.  This is the
    #: layout the real game's map code produced for seed 1337, so the field is a
    #: copy of the game's own rooms instead of a plan that only follows its
    #: rules.  It replaces ``wilderness`` when set.
    seed_area: str | None = None
    #: Ways down into the water that the sea wall would otherwise seal, as pixel
    #: lines kept open on the exported map: (ramp start, landing) per ramp.
    open_ramps: tuple[tuple[tuple[int, int], tuple[int, int]], ...] = ()
    #: Ground lanes cut through a painted cliff around a seam, as (x0, y0,
    #: x1, y1, width, source dx, source dy). Pixels inside the lane are copied
    #: from the same map shifted by the source offset, so a rock ridge across a
    #: doorway becomes the sand path behind it. The same lane opens collision.
    ground_passes: tuple[tuple[int, int, int, int, int, int, int], ...] = ()
    #: Open passages cut through collision only, as (x0, y0, x1, y1, width).
    #: A doorway the wall art leaves open but the wall footprints pinch too
    #: narrow for the hero's body.
    open_passages: tuple[tuple[int, int, int, int, int], ...] = ()
    #: Round areas cut through collision only, as (x, y, radius).
    #: A round pit the seed marks solid but the hero must walk across.
    open_circles: tuple[tuple[int, int, int], ...] = ()
    #: Stamp whole cells that hold open water instead of the flat colour alone.
    #: A town's quay paints its reflection into the cells below the stone lip,
    #: so the colour stops short of the edge the hero should be stopped at.
    water_cells: bool = False
    #: Flat art colour of open water: impassable except where a bridge is painted
    #: over it.
    water: tuple[int, int, int] | None = None
    #: Rectangles of cells flooded with the act's open-water art, as
    #: (column0, row0, column1, row1) with the last column and row excluded.
    #: The existing bridge stamp is left dry so it can stand over the water.
    water_regions: tuple[tuple[int, int, int, int], ...] = ()
    #: Rectangles cleared from every wall layer before attachment stamps are
    #: laid, as (column0, row0, column1, row1) with the last column and row
    #: excluded.  A bridge attachment replaces the border rooms' walls there.
    clear_wall_rects: tuple[tuple[int, int, int, int], ...] = ()
    #: Floor tiles (main, sub) inside attachments that are the flat river bed
    #: D2 covers with its water plane.  Those cells become open water, leaving
    #: the stone bridge and temple structures standing dry.
    water_bed_tiles: tuple[tuple[int, int], ...] = ()
    #: Paint the open-water sheet over water-bed cells.  Off keeps the map's
    #: own painted water art while the cells stay blocked as water.
    paint_region_water: bool = True
    #: Flat colour painted under the whole map.  A town built over water (Kurast
    #: Docks) leaves its sea as transparent floor tiles, so the exporter fills the
    #: ground with the water colour instead of the arena's stone.
    backdrop: tuple[int, int, int] | None = None
    #: Colour in the rendered preset that the backdrop replaces: the dock presets
    #: paint their sea with it, and it is not the backdrop colour itself.
    backdrop_from: tuple[int, int, int] | None = None
    #: The open sea's own art, as the D2R water-plane folder (relative to the
    #: extraction's ``data`` folder) that holds its ``_alb`` and ``_nrm``
    #: textures.  Diablo II draws a town's sea as a water plane over the flat
    #: ground its preset leaves, so the plane's textures are that water's original
    #: art; giving them here paints the sea with it instead of one flat colour.
    sea_art: str | None = None
    #: Whether the sea is painted over the preset's own water.  Off, the map
    #: keeps the water art its preset renders and no fill goes over it; the water
    #: is still found and blocked, so the hero never walks on it.
    paint_sea: bool = True
    #: Signature set pieces (path relative to the extraction's ``data`` folder)
    #: stamped over the assembled grid at a chunk offset.  Diablo II drops these
    #: inside a wilderness room the same way - the Cairn Stones on the Stony
    #: Field, the Tree of Inifuss in the Dark Wood, the fallen camp on the Blood
    #: Moor - and they are what makes one area read as itself instead of as
    #: another square of the same wilderness.
    overlays: tuple[tuple[str, int, int], ...] = ()
    #: Seed-field set pieces stamped at absolute cell positions (column, row).
    seed_overlays: tuple[tuple[str, int, int], ...] = ()
    #: Seed room presets replaced while assembling a field, as (old, new) pairs.
    seed_room_replacements: tuple[tuple[str, str], ...] = ()
    #: Seed room floor patches, as (target DS1, target column, target row,
    #: source DS1, source column, source row, width, height).  Both rectangles
    #: are local room cells; every source is read before any patch is applied.
    seed_floor_stamps: tuple[tuple[str, int, int, str, int, int, int, int], ...] = ()
    #: Presets laid on the grid at an exact cell offset (not a chunk step).  A
    #: level's edge strips are sized in cells by ``LvlPrest`` (the town's east
    #: transition is 8x40 beside a 56x40 town), and the DS1s themselves carry one
    #: more row and column than that, so they overlap the level by one cell.  They
    #: have to be stamped at the level's own figure, not at a chunk step.
    attachments: tuple[tuple[str, int, int], ...] = ()
    #: Grid step between chunks, when it is smaller than the chunk itself.  A
    #: preset's ``LvlPrest`` ``SizeX``/``SizeY`` is that step and is one cell
    #: short of the DS1, so neighbouring rooms share their boundary cells and the
    #: walls meet in one line (the sewers are 13x13 rooms laid on a 12x12 grid).
    #: ``None`` steps by the chunk's own size, which is what every open preset
    #: wants.
    step: int | tuple[int, int] | None = None
    #: Pave the void cells that reach the grid's edge too, not just the ones
    #: fenced in by the rooms.  A sewers preset leaves its chambers' backfill
    #: open, and that backfill runs out to the level's edge: unpaved it is black,
    #: blocked ground the hero walks into and cannot see.
    pave_outside: bool = False
    #: Pave the shared rim cells between chunks laid on a grid step smaller than
    #: themselves.  A preset leaves its own outer ring blank, so two rooms that
    #: share that ring leave a black seam along their whole edge; the arches the
    #: presets paint stand on that seam, and between the arches it is the level's
    #: own corridor.  Only those seams are paved, so the black rock beyond the
    #: rooms stays black.
    pave_seams: bool = False
    #: Remove floor art from cells the area's ways cannot reach.  A cave preset
    #: leaves black rock inside its wall loops, and the hole/seam fillers pave
    #: those loops into broad sheets of ground the hero can never stand on.  The
    #: trim keeps the authored tunnel floor and a lane from each way to it, and
    #: clears the rest so the level reads as the little tunnels it is.
    trim_unreachable_floor: bool = False
    #: The preset's stream has no surface in its floor layer: D2R paints the
    #: river's bed and banks with stone tiles and draws the water over them, so a
    #: plain render of the preset shows a black channel where its river runs.  The
    #: bed cells are the water's footprint: they become the impassable part of the
    #: stream, except where a bridge is painted over them.  ``False`` leaves an
    #: ordinary map alone.
    stream: bool = False
    #: Keep the water art the preset authors in its wall layer even when the
    #: stream above is painted into the ground.  The Rogue Encampment's river
    #: bank is built from the preset's own water strips; dropping them leaves the
    #: band bare and moves every strip packed after them in the wall atlas.
    keep_water_walls: bool = False
    #: Build the mask out of the wall art instead of whole cells: every upper
    #: wall's drawn pixels inside its own cell, stamped from the sprites the wall
    #: atlas packs, with no share-of-the-cell threshold and no body margin (the
    #: client's nine-point probe is the body radius).  A room's walls fill their
    #: cell and stay solid either way; the sewer chunks are thin railings, arch
    #: bases and rubble standing on open floor, and fencing their cells put
    #: invisible walls across ground the hero can plainly see.
    wall_footprint: bool = False
    #: A seeded room graph selected from the native directional DS1 presets.
    #: (folder, filename prefix, columns, rows, seed).
    maze: tuple[str, str, int, int, int] | None = None
    #: Native terminal-room variants to place at separate leaves of that graph.
    #: For example Catacombs use their upward-warp and down-stairs presets.
    maze_exits: tuple[str, ...] = ()
    #: Open the doorway each room preset promises on a side it leaves open.  A
    #: preset's arch is art standing on the room's own rim, so the wall footprint
    #: keeps that cell solid and the room ends up sealed even though the graph
    #: joins it to its neighbours.  Every promised side gets a gap cleared at the
    #: middle of that side, so the rooms are one walk and every stair is reachable.
    open_rooms: bool = False
    #: The area reached by each native terminal, keyed by its exit tag.
    maze_exit_areas: tuple[tuple[str, str], ...] = ()
    #: Authored outdoor entrances, as (area, chunk column, chunk row, local x,
    #: local y). Coordinates inside a DS1 chunk are measured in tile cells.
    #: These keep a clickable transition on the visible cave mouth/tower door,
    #: rather than on an unrelated map edge.
    ways: tuple[tuple[str, int, int, float, float], ...] = ()
    #: Finished map-pixel overrides for generated ways, as (area, x, y).
    #: Applied after snapping so a hand-tuned way dot survives a rebuild.
    way_image_points: tuple[tuple[str, float, float], ...] = ()
    #: Move a 2x2 floor-tile set piece from one cell block to another, as
    #: (source, target) top-left cells.  The Inner Cloister's trapdoor down to
    #: Jail Level 3 is court floor tileset main 21 sub 0..3 (the four tiles D2
    #: paints in its cat_court.ds1 preset): moving it sets the same art under
    #: the exit the level shows, restores plain floor (main 1, sub 0) behind it
    #: and opens the old pit in collision.
    trapdoor_move: tuple[tuple[int, int], tuple[int, int]] | None = None
    #: Extra layout fields for a way, as (area, field, value) triples. They
    #: keep a native door's name, quiet label, stair art and walk-in rule in
    #: the map build instead of the client's pinned-door table.
    way_details: tuple[tuple[str, str, object], ...] = ()
    #: Where the hero starts, as a cell (column, row), for an area whose middle
    #: is not the place a hero should arrive: the Rogue Encampment's middle is
    #: the open ground east of the camp's fence.
    spawn_cell: tuple[float, float] | None = None
    #: Native ways that should be highlighted with the game's torch marker.
    torch_ways: tuple[str, ...] = ()
    #: An outdoor route through the map, as normalized points from its entry to
    #: its exit.  The builder clears its wall strips and collision along every
    #: leg and around the area's centre, so a waypoint and both ramps share
    #: walkable ground.  More than two points bend the road; the waypoint is
    #: placed in the middle of the list, so the route may wind on either side.
    walk_route: tuple[tuple[float, float], ...] | None = None
    #: Pave blank fraction-zero floor cells in fixed outdoor chunks with the
    #: field's own grass.  Act III jungle presets leave these cells flat and
    #: unpainted; removing trees beside a road would open dark holes there.
    pave_blank_floor: bool = False
    #: A second route through the same map, as normalized points.
    #: Both routes meet at the area's centre, so an area whose ground is cut into
    #: pockets - the deep wood's tree walls - is still one walk from every ramp to
    #: every other, and to the set piece that stands off its road.
    walk_route_extra: tuple[tuple[float, float], ...] | None = None
    #: Short lanes off the route, as map pixels: (x0, y0, x1, y1).  Each one is
    #: cut at the route's width with a clearing at both ends, so a set piece
    #: standing off the road - a cave mouth in the trees - is a walk from it.
    spurs: tuple[tuple[float, float, float, float], ...] = ()
    #: Props Diablo II draws from tiles instead of DCC sprites.  A preset lists its
    #: stone landmarks (the Cairn Stones) only as objects, and the game paints
    #: those out of the act's ``objects.dt1``; each entry is that tileset plus the
    #: world cells it stands on, as (column, row, orientation, main, sub).  They
    #: are packed as depth-sorted scenery, so the hero passes behind a stone he
    #: walks above and is stopped by the one he walks into.
    tile_props: tuple[str, tuple[tuple[int, int, int, int, int], ...]] | None = None
    #: A circle of clear ground kept around a set piece, in cells: (column, row,
    #: radius).  Props rooted inside it are dropped, so the landmark stands in the
    #: open the way the game places it instead of buried in the field's trees.
    clearing: tuple[int, int, int] | None = None
    #: A ring of clear ground kept around the spec's overlays, in cells.  Props
    #: rooted within it are dropped, but the overlay's own cells are kept, so an
    #: entrance set piece stands in the open instead of under the field's trees
    #: and stone fences - and its apron stays floor the hero can walk onto.
    entrance_clear: int | None = None
    #: Chunk cells the hero may walk through, as (chunk column, chunk row, local
    #: column, local row).  A preset's door is an object hung on a wall cell, so
    #: that cell stays walled while the picture shows a door; opening it lets the
    #: hero walk in through the door he sees instead of only clicking it.
    open_cells: tuple[tuple[int, int, int, int], ...] = ()
    #: A plot whose walls step aside while the hero stands inside it, as (chunk
    #: column, chunk row, column0, row0, column1, row1).  A small tower has no
    #: roof to lift, but its walls are drawn over the hero standing on its floor;
    #: the client hides those strips while he is in the plot.
    hide_walls: tuple[int, int, int, int, int, int] | None = None
    #: Paint the wall strips into the ground image as well as keeping their
    #: atlas entries, for areas whose walls otherwise do not show in play.
    bake_walls_to_ground: bool = False
    #: Move a preset's own object sprite so its art lands on a known point of the
    #: finished map, as (object column, object row, centre x, centre y): the
    #: column and row read the DS1 object the art came from, and the point is in
    #: the map's own pixels.  The Rogue Encampment's camp fire pit is painted at
    #: a fixed pixel and the preset's heap of coals sits beside it; the client
    #: burns the animated flame on that pixel, so the coals are centred there.
    object_points: tuple[tuple[float, float, float, float], ...] = ()
    #: Packed wall strips to drop from the layout, as (x, y, w, h, sx, sy).  A
    #: town can replace a stand of trees with its own fence and keep that choice
    #: on a rebuild.
    drop_wall_strips: tuple[tuple[int, int, int, int, int, int], ...] = ()
    #: Extra wall strips placed over the packed atlas, as (x, y, w, h, sx, sy,
    #: depth).  Each one takes the next draw order and blocks a whole cell
    #: diamond centred on (x, depth), so a fence built from atlas pieces keeps
    #: its collision on a rebuild.
    add_wall_strips: tuple[tuple[int, int, int, int, int, int, int], ...] = ()
    #: Roof strips to lower by a few pixels, as (x0, y0, x1, y1, dy).  A preset
    #: can hang a tent's canvas a little above its walls; the nudge keeps the
    #: roof attached without moving the tent's body or its walkable cells.
    roof_nudges: tuple[tuple[int, int, int, int, int], ...] = ()
    #: Tile sets whose art is left out of the map, by file name.  A town preset
    #: can carry pieces the area does not use: Rogue Encampment's preset names a
    #: river and a bridge at its east edge, and the camp has neither.
    drop_tilesets: tuple[str, ...] = ()
    #: Sets of ``drop_tilesets`` to drop only over the area's own walls: a
    #: town's border woods stay on the ground beyond its fence.
    spread_tilesets: tuple[str, ...] = ()
    #: Tile sets whose cells are the fence that encloses the area: a spread set
    #: is dropped inside that fence only.  Without one, the area's walls bound it.
    spread_enclosure: tuple[str, ...] = ()
    #: Bare ground beyond a town's fence dressed with the preset's own woods and
    #: boulders, as one or more regions: (column0, row0, column1, row1, seed,
    #: share of the region's free cells planted).
    dress_outside: tuple[tuple[int, int, int, int, int, float], ...] = ()
    #: Blend the preset's hard-edged shadow layer like the game does.
    blend_shadows: bool = False
    #: How far the preset's walls stand above their cells.  The preset's baked
    #: shadow layer is authored in that same plane, so this one lift moves the
    #: props and the shadows they cast together; a map drawn at one lift and
    #: shadowed at another floats its buildings above their own shadows.
    wall_lift: int = tristram.WALL_Y_OFFSET
    #: A town whose thatched roofs are baked into ordinary wall tiles instead of
    #: orientation-15 roof tiles.  This is the share of thatch-coloured pixels
    #: that marks a wall sprite as roof art.
    thatch_roof_share: float | None = None
    #: A level built from one whole preset is a rectangle of cells, not a field:
    #: size the client's fence from that rectangle instead of its inscribed
    #: diamond, or a wide level's own edges fall outside the walk.
    preset_diamond: bool = False
    #: Merge the game's own fifth-tile seed collision grid into the mask so
    #: cliffs painted into the ground art block the hero, while their stairs
    #: stay open.
    seed_cliff_collision: bool = False
    #: Let the walkable fence span the whole exported picture instead of the
    #: inscribed grid diamond. A cave plan fills its cell frame corner to corner,
    #: so the inscribed diamond clips rooms and exits near the map's edge.
    walkable_full_image: bool = False
    #: A room-plan dungeon fills its whole cell frame.  This fence is sized from
    #: the frame's longer side so every room, stair and edge stays inside it.
    walkable_room_frame: bool = False
    #: Roof cells this close (Chebyshev distance) belong to one hut.  Docks and
    #: open markets have gaps between roof strips that are still one canopy.
    roof_merge_distance: int = 1
    #: A roof cluster smaller than this is furniture or trim, not a hut.
    roof_min_cells: int = 1
    #: Extra trigger plots for a building whose entrance steps or courtyard have
    #: no roof cells of their own: (hut, column0, row0, column1, row1).  They are
    #: tested after the generated plots, so a real hut still wins where they meet.
    hut_plots: tuple[tuple[int, int, int, int, int], ...] = ()
    #: Roofed huts whose interior and doorway the generated walkable grid seals,
    #: as (hut, doorway_x, doorway_y, doorway_radius) in map pixels.  Their plot
    #: is rebuilt from the wall art clipped to its own cells so the roofed floor
    #: stays open and the painted doorway stays passable.
    open_huts: tuple[tuple[int, int, int, int], ...] = ()
    #: Complete house art copied from another exported field, replacing this
    #: field's partial house sprites and placeholder tile on every rebuild.
    house_art_repair: HouseArtRepair | None = None


def ds1(folder: str, *names: str) -> tuple[str, ...]:
    """Chunk presets as paths relative to the extraction's ``data`` folder."""
    return tuple(f"global/tiles/{folder}/{name}.ds1" for name in names)


def tile(*paths: str) -> tuple[str, ...]:
    """Chunks from several extract folders, for areas that mix them."""
    return tuple(f"global/tiles/{path}.ds1" for path in paths)


def seeded_field_grid(pool: tuple[str, ...], columns: int, rows: int, seed: int,
                      landmarks: dict[str, tuple[int, int]] | None = None
                      ) -> tuple[str, ...]:
    """Lay an Act I wilderness field at its native 8-cell preset step.

    D2's Act I fields are 80x80 levels built from 9x9 DS1 edge pieces whose
    LvlPrest SizeX/SizeY are 8: adjacent presets share their last row and
    column.  The old 5x5, edge-to-edge mosaic both halved the authored field
    and left tile seams where the game expects a shared cell.  This keeps the
    game's DS1 pieces, uses a fixed seed per level, and pins authored landmarks
    to stable cells while the surrounding terrain varies deterministically.
    """
    if len(pool) == 0 or columns < 1 or rows < 1:
        raise ValueError("A seeded field needs presets and a positive grid")
    rng = random.Random(seed)
    pinned = landmarks or {}
    grid: list[str | None] = [None] * (columns * rows)
    remaining = list(pool)
    for stem, (column, row) in pinned.items():
        if not (0 <= column < columns and 0 <= row < rows):
            raise ValueError(f"Landmark {stem} is outside the {columns}x{rows} field")
        matches = [path for path in remaining if Path(path).stem.lower() == stem.lower()]
        if not matches:
            raise ValueError(f"Landmark {stem} is missing from its field preset pool")
        chosen = matches[0]
        remaining.remove(chosen)
        grid[row * columns + column] = chosen

    candidates = list(dict.fromkeys(remaining or pool))
    if not candidates:
        raise ValueError("A seeded field needs at least one unpinned preset")
    # Shuffle once so equally used compatible chunks still have a stable,
    # seed-specific order rather than repeating the pool's hand-authored order.
    rng.shuffle(candidates)
    uses = {path: 0 for path in candidates}
    for index, current in enumerate(grid):
        if current is not None:
            uses.setdefault(current, 0)
            uses[current] += 1
            continue
        column, row = index % columns, index // columns
        adjacent = set()
        if column and grid[index - 1] is not None:
            adjacent.add(grid[index - 1])
        if row and grid[index - columns] is not None:
            adjacent.add(grid[index - columns])
        options = [path for path in candidates if path not in adjacent]
        # Least-used first spreads unique DS1 pieces across the static map;
        # the shuffled order resolves ties and is stable for this seed.
        chosen = min(options or candidates, key=lambda path: uses.get(path, 0))
        grid[index] = chosen
        uses[chosen] = uses.get(chosen, 0) + 1
    return tuple(path for path in grid if path is not None)


#: The plan ``d2_wilderness_seed.py`` writes: one seed, the real ring of border
#: pieces, the out rooms the game generates inside it, and the field's own
#: ``LvlSub`` stamps.  Every Act I field reads its chunks from this file, so the
#: whole party and every client draw one world from one seed.
WILDERNESS_PLAN = PROJECT_ROOT / "tools" / "d2-levels" / "act1-wilderness-seed1337.json"
#: The rooms the reference generator produced for seed 1337, by act and area.  A
#: world builds from these when its spec names a ``seed_area``, or when its area
#: is in its act's plan.
SEED_ROOM_PLANS = {
    1: PROJECT_ROOT / "tools" / "d2-levels" / "act1-seed1337-rooms.json",
    2: PROJECT_ROOT / "tools" / "d2-levels" / "act2-seed1337-rooms.json",
    3: PROJECT_ROOT / "tools" / "d2-levels" / "act3-seed1337-rooms.json",
    4: PROJECT_ROOT / "tools" / "d2-levels" / "act4-seed1337-rooms.json",
    5: PROJECT_ROOT / "tools" / "d2-levels" / "act5-seed1337-rooms.json",
}
SEED_ROOMS_PLAN = SEED_ROOM_PLANS[1]
#: The reference generator's seed dumps the room plans came from.  They keep
#: the level's collision at a fifth of a tile, which is the resolution the
#: game's own walk rules use.
SEED_DUMPS = {
    1: PROJECT_ROOT / "tools" / "d2-levels" / "seed1337-act1-normal.json",
    2: PROJECT_ROOT / "tools" / "d2-levels" / "seed1337-act2-normal.json",
    3: PROJECT_ROOT / "tools" / "d2-levels" / "seed1337-act3-normal.json",
    4: PROJECT_ROOT / "tools" / "d2-levels" / "seed1337-act4-normal.json",
    5: PROJECT_ROOT / "tools" / "d2-levels" / "seed1337-act5-normal.json",
}
SEED_UNIT = 5
SEED_DUMP_CACHE: dict[int, dict] = {}
#: Interior seed levels whose walls and cliffs are built from the seed's own
#: rooms.  Their walls are floor-layer art, so the wall-art collision misses
#: them; the game's own grid at fifth-tile resolution is the exact shape of
#: every wall, cliff and walkable stair.
RAW_SEED_COLLISION_AREAS = frozenset({
    # The Act III jungle fields are dense tree mazes: their walkable fifth-tile
    # grid is the road and clearing map the game itself uses, and the art
    # footprint alone left most trees open.  Use the game's own grid directly.
    "Spider Forest", "Great Marsh", "Flayer Jungle",
    "Den of Evil", "The Cave Level 1", "The Cave Level 2",
    "Underground Passage Level 1", "Underground Passage Level 2",
    "The Hole Level 1", "The Hole Level 2", "Pit Level 1", "Pit Level 2",
    "Claw Viper Temple Level 2", "Ancient Tunnels",
    "The Crypt", "Mausoleum", "Forgotten Tower",
    "Tower Cellar Level 1", "Tower Cellar Level 2", "Tower Cellar Level 3",
    "Tower Cellar Level 4", "Tower Cellar Level 5",
    "Catacombs Level 1", "Catacombs Level 2", "Catacombs Level 3",
    "Catacombs Level 4", "Barracks",
    "Jail Level 2",
    "Inner Cloister", "Cathedral",
    "Harem Level 2", "Palace Cellar Level 2", "Palace Cellar Level 3",
    "Stony Tomb Level 1", "Stony Tomb Level 2",
    "Halls of the Dead Level 2", "Halls of the Dead Level 3",
    "Maggot Lair", "Maggot Lair Level 2", "Maggot Lair Level 3",
    "Tal Rasha's Chamber",
    "Swampy Pit Level 1", "Swampy Pit Level 2", "Swampy Pit Level 3",
    "Flayer Dungeon Level 1", "Flayer Dungeon Level 2", "Flayer Dungeon Level 3",
    "Kurast Sewers Level 1", "Kurast Sewers Level 2",
    "Lower Kurast", "Kurast Bazaar", "Upper Kurast", "Kurast Causeway", "Travincal",
    "Durance of Hate Level 1", "Durance of Hate Level 2",
    "Durance of Hate Level 3",
    "Arachnid Lair", "Spider Cavern", "Ruined Temple", "Disused Fane",
    "Forgotten Reliquary", "Forgotten Temple", "Ruined Fane",
    "Disused Reliquary",
    "Crystalline Passage", "Glacial Trail", "Drifter Cavern",
    "Ancients' Way", "Icy Cellar", "Halls of Anguish", "Halls of Pain",
    "Abaddon", "Pit of Acheron", "Infernal Pit",
    "Worldstone Keep", "The Worldstone Chamber",
})
#: How many of a field's own floor variants the out rooms mix.  The game picks
#: its ground from the level type's tileset, so a field is grass made of the
#: family's own variants rather than a few tiles on a repeat.
OUT_ROOM_FLOORS = 12
#: The most a variant's average colour may differ from the field's own floor, per
#: channel, and still count as the same ground.  A blend tile of the same family
#: is half dirt and misses by tens; a grass variant misses by a few.
OUT_ROOM_COLOUR_SHIFT = 6
#: How much a variant's pixels may differ from the field's own floor, on average
#: per channel.  This keeps the ground texture the same and drops another ground
#: that happens to share the same average colour.
OUT_ROOM_PIXEL_SHIFT = 6.5
#: How much more of a variant may be dark, which is a blade clump or a small rock
#: rather than plain ground.  Those still come in, only far less often.
OUT_ROOM_DARK_SHARE = 0.05
#: How many cells of the field's plain floor come before one clump variant, which
#: sets how much of the ground carries a clump: about one cell in five.
OUT_ROOM_BASE_SHARE = 48


@dataclass(frozen=True)
class WildernessField:
    """One field from the plan: its ring pieces, its props and its out rooms."""

    #: One entry per chunk cell, in row order.  An empty string is an out room:
    #: the game generates its plain ground instead of stamping a DS1 there.
    chunks: tuple[str, ...]
    #: The field's ``LvlSub`` stamps - stone, trees, puddles, objects, the
    #: waypoint and the shrine - as (path, column, row, scatter) in chunk cells.
    #: ``scatter`` stamps are dropped off the chunk grid, as the engine drops
    #: ``LvlSub`` pieces; the waypoint and shrine keep their authored cell.
    props: tuple[tuple[str, int, int, bool], ...]


@dataclass(frozen=True)
class SeedField:
    """One area's rooms, as the reference seed generator placed them."""

    area: str
    size: tuple[int, int]
    #: (DS1 path, cell column, cell row, width, height) per plan rectangle, in
    #: the game's own order.  A room is split into the rectangles its walkable
    #: ground is made of - up to 8x8 cells each - and every rectangle names the
    #: room's own DS1, so one room can carry four or nine of them.
    rooms: tuple[tuple[str, int, int, int, int], ...]
    #: (area name, cell column, cell row, ramp width, keep walls) per road
    #: crossing the game itself built to a neighbouring area.  A crossing made
    #: of two dirt paths keeps the width of its whole ramp in cells; other
    #: crossings leave it None.  keepWalls marks a crossing that passes through
    #: an existing arch and must not hide the wall art around it.
    exits: tuple[tuple[str, int, int, int | None, bool], ...] = ()
    #: The walkable grid the game itself carries for the level: (columns, rows,
    #: packed bits) where a set bit is a cell the game blocks.
    walkable: tuple[int, int, bytes] | None = None


#: Areas the game does not generate from rooms.  Rogue Encampment is one
#: authored town preset - fences, tents, caravan, gate, stream and bridge - the
#: same on every seed, and the dump's room list leaves out its stream, its
#: bridge and its fire pit.  Such an area keeps its authored spec.
AUTHORED_AREAS = frozenset({
    # Towns: one authored preset, the same on every seed.
    "Rogue Encampment", "Lut Gholein", "The Pandemonium Fortress", "Harrogath",
    # Levels too big for one picture: a browser canvas stops at 16,384 pixels a
    # side, and these are wider than that at the game's own cell scale.
    "Arcane Sanctuary", "River of Flame", "Chaos Sanctuary",
    "Bloody Foothills", "Frigid Highlands", "Arreat Plateau", "Frozen Tundra",
})


def wilderness_area_names(plan_path: Path = WILDERNESS_PLAN) -> frozenset[str]:
    """The outdoor fields the shared plan lists, so their ground is a full sheet."""
    if not plan_path.is_file():
        return frozenset()
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    return frozenset(entry["name"] for entry in plan.get("areas", ()))


def seed_area_names(act: int = 1) -> frozenset[str]:
    """The areas the seed's room plan covers, so a spec needs no extra field."""
    plan_path = SEED_ROOM_PLANS.get(act)
    if plan_path is None or not plan_path.is_file():
        return frozenset()
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    return frozenset(entry["name"] for entry in plan["areas"]
                     if entry["name"] not in AUTHORED_AREAS)


def load_seed_field(area: str, act: int = 1) -> SeedField:
    """Read one area's rooms out of the seed's room plan for its act."""
    plan_path = SEED_ROOM_PLANS.get(act, SEED_ROOMS_PLAN)
    if not plan_path.is_file():
        raise SystemExit(f"Missing room plan {plan_path}: "
                         f"run tools/d2_seed_fields.py --act {act} --write")
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    for entry in plan["areas"]:
        if entry["name"] != area:
            continue
        rooms = tuple((room["path"], room["x"], room["y"],
                       room["width"], room["height"]) for room in entry["rooms"])
        exits = tuple((exit_point["area"], exit_point["x"], exit_point["y"],
                       exit_point.get("width"), bool(exit_point.get("keepWalls")))
                      for exit_point in entry.get("exits", ()))
        walkable = None
        grid = entry.get("walkable")
        if grid:
            walkable = (grid["width"], grid["height"],
                        base64.b64decode(grid["blocked"]))
        return SeedField(area, (entry["size"][0], entry["size"][1]), rooms, exits,
                         walkable)
    names = ", ".join(sorted(entry["name"] for entry in plan["areas"]))
    raise SystemExit(f"The room plan has no {area}; it has {names}")


def raw_seed_collision_units(area: str, act: int,
                             width: int, height: int) -> np.ndarray | None:
    """The game's own collision for one seed level, at a fifth of a cell.

    The room plans keep only a whole-cell majority of this grid, which turns a
    narrow tunnel or a stair into a blocked cell.  The seed dump still carries
    the level's real collision at fifth-tile units: bit 0 is the game's
    block-walk flag, while the other flags (such as a doorway or alternate
    floor tile) are walkable, so True is solid rock or wall and False is
    walkable floor, exactly as the game wrote it.
    """
    plan_path = SEED_ROOM_PLANS.get(act, SEED_ROOMS_PLAN)
    if not plan_path.is_file():
        return None
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    entry = next((item for item in plan["areas"] if item["name"] == area), None)
    if entry is None:
        return None
    document = SEED_DUMP_CACHE.get(act)
    if document is None:
        dump_path = SEED_DUMPS.get(act)
        if dump_path is None or not dump_path.is_file():
            return None
        document = json.loads(dump_path.read_text(encoding="latin-1"), strict=False)
        SEED_DUMP_CACHE[act] = document
    level = next((item for item in document.get("levels", ())
                  if item.get("levelNo") == entry.get("levelNo")), None)
    if level is None:
        return None
    encoded = level.get("collisionDeflateB64")
    unit_width = level.get("collisionWidth") or 0
    unit_height = level.get("collisionHeight") or 0
    if not encoded or unit_width <= 0 or unit_height <= 0:
        return None
    try:
        raw = zlib.decompress(base64.b64decode(encoded))
    except zlib.error:
        return None
    if len(raw) != unit_width * unit_height * 2:
        return None
    units = np.frombuffer(raw, dtype="<u2").reshape(unit_height, unit_width)
    rooms = level.get("rooms") or ()
    if not rooms:
        return None
    shift_left = min(room["x"] for room in rooms)
    shift_top = min(room["y"] for room in rooms)
    blocked = np.ones((height * SEED_UNIT, width * SEED_UNIT), dtype=bool)
    source_left = max(0, shift_left)
    source_top = max(0, shift_top)
    source_right = min(unit_width, shift_left + width * SEED_UNIT)
    source_bottom = min(unit_height, shift_top + height * SEED_UNIT)
    if source_right > source_left and source_bottom > source_top:
        blocked[source_top - shift_top:source_bottom - shift_top,
                source_left - shift_left:source_right - shift_left] = (
            (units[source_top:source_bottom, source_left:source_right]
             & 0x0001) != 0)
    return blocked


def load_wilderness_field(area: str, plan_path: Path = WILDERNESS_PLAN) -> WildernessField:
    """Read one area's plan out of the shared seed's file."""
    if not plan_path.is_file():
        raise SystemExit(f"Missing wilderness plan {plan_path}: "
                         "run tools/d2_wilderness_seed.py --write")
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    for entry in plan["areas"]:
        if entry["name"] != area:
            continue
        chunks = []
        for line in entry["cells"]:
            for cell in line:
                chunks.append(cell["path"] if cell else "")
        # A field's own stamps are thrown anywhere in the out room the way the
        # engine drops them, so they carry a scatter flag; the waypoint and the
        # shrine stand where they were authored.
        props = [(stamp["file"], stamp["column"], stamp["row"], True)
                 for stamp in entry["props"]]
        for key in ("waypoint", "shrine"):
            stamp = entry.get(key)
            if stamp:
                props.append((stamp["file"], stamp["column"], stamp["row"], False))
        return WildernessField(tuple(chunks), tuple(props))
    names = ", ".join(sorted(entry["name"] for entry in plan["areas"]))
    raise SystemExit(f"The wilderness plan has no {area}; it has {names}")


def tile_picture(tile: tristram.Tile, palette: list[tuple[int, int, int, int]]) -> Image.Image:
    """A floor tile drawn as the game draws it, on a transparent canvas."""
    canvas = Image.new("RGBA", (TILE_WIDTH, TILE_HEIGHT), (0, 0, 0, 0))
    tristram.draw_tile(canvas, tile, 0, 0, palette)
    return canvas


def tile_look(picture: Image.Image) -> tuple[float, tuple[int, int, int], float]:
    """A tile's painted share, average colour and share of dark pixels."""
    pixels = [pixel for pixel in picture.getdata() if pixel[3] > 0]
    if not pixels:
        return 0.0, (0, 0, 0), 0.0
    share = len(pixels) / (TILE_WIDTH * TILE_HEIGHT)
    average = tuple(sum(pixel[colour] for pixel in pixels) // len(pixels) for colour in range(3))
    dark = sum(1 for pixel in pixels if sum(pixel[:3]) < 120) / (TILE_WIDTH * TILE_HEIGHT)
    return share, average, dark


def field_floor_variants(counts: dict[int, int], catalogue: dict[tuple[int, int, int], tristram.Tile],
                         palette: list[tuple[int, int, int, int]] | None) -> list[int]:
    """The field's own floor tiles that read as the same ground, closest first.

    A floor main index holds a whole 5x5 family: one full grass tile, its blend
    neighbours towards the field's other ground, and a set of grass variants.
    The out rooms take the full tile and the variants that paint the same diamond
    with the same ground showing through, and leave the blend tiles to the
    presets that place them.
    """
    if not counts:
        return []
    base_cell = max(counts.items(), key=lambda item: (item[1], -item[0]))[0]
    main = (base_cell >> 20) & 0x3F
    base_sub = (base_cell >> 8) & 0x3F
    variants: list[int] = [base_cell]
    if palette is None:
        return variants
    base_tile = catalogue.get((0, main, base_sub))
    if base_tile is None:
        return variants
    base_picture = tile_picture(base_tile, palette)
    base_share, base_colour, base_dark = tile_look(base_picture)
    base_pixels = list(base_picture.getdata())
    scored: list[tuple[float, int]] = []
    for sub in range(64):
        tile = catalogue.get((0, main, sub))
        if tile is None or sub == base_sub:
            continue
        picture = tile_picture(tile, palette)
        share, colour, dark = tile_look(picture)
        if abs(share - base_share) > 0.02:
            continue  # a blend tile leaves part of its diamond open
        if any(abs(colour[channel] - base_colour[channel]) > OUT_ROOM_COLOUR_SHIFT
               for channel in range(3)):
            continue  # another ground, not a variant of this one
        if dark < base_dark - OUT_ROOM_DARK_SHARE:
            continue  # much more of a darker detail than the field's own floor
        pixels = list(picture.getdata())
        difference = sum(abs(a[channel] - b[channel])
                         for a, b in zip(pixels, base_pixels)
                         for channel in range(3)) / (len(pixels) * 3)
        if difference > OUT_ROOM_PIXEL_SHIFT:
            continue
        scored.append((difference, (base_cell & ~(0x3F << 8)) | (sub << 8)))
    scored.sort()
    variants.extend(cell for _, cell in scored[:OUT_ROOM_FLOORS - 1])
    return variants


def ground_noise(seed: int, column: int, row: int) -> int:
    """A stable value per cell, so one field's ground never reshuffles."""
    value = (column * 0x1F123BB5 ^ row * 0x27220A95 ^ seed * 0x165667B1) & 0xFFFFFFFF
    value ^= value >> 13
    value = (value * 0x5BD1E995) & 0xFFFFFFFF
    value ^= value >> 15
    return value


def pave_blank_field(layers: list[tristram.Layer], width: int, height: int,
                     catalogue: dict[tuple[int, int, int], tristram.Tile] | None,
                     palette: list[tuple[int, int, int, int]] | None,
                     seed: int = 0) -> int:
    """Replace flat blank floor cells with the field's own grass variants.

    Act III's fixed jungle chunks use floor main index 0 for the open field the
    engine fills with the level type's ground.  Left as the blank tile it reads
    as a dark hole wherever trees are cleared from it.
    """
    floors = [layer for layer in layers if layer.kind == "floor"]
    if not floors:
        return 0
    counts: dict[int, int] = {}
    for layer in floors:
        for cell in layer.cells:
            if not cell or cell & 0x80000000 or is_void_cell(cell):
                continue
            if (cell >> 20) & 0x3F == 0:
                continue
            counts[cell] = counts.get(cell, 0) + 1
    if not counts:
        return 0
    variants = field_floor_variants(counts, catalogue or {}, palette)
    if not variants:
        return 0
    pool = [variants[0]] * OUT_ROOM_BASE_SHARE + variants[1:]
    covered = bytearray(len(floors[0].cells))
    for layer in floors:
        cells = list(layer.cells)
        for index, cell in enumerate(cells):
            if not cell or cell & 0x80000000 or is_void_cell(cell):
                continue
            if (cell >> 20) & 0x3F == 0:
                cells[index] = 0
            else:
                covered[index] = 1
        layer.cells = tuple(cells)
    first = floors[0]
    cells = list(first.cells)
    paved = 0
    for index in range(min(len(cells), width * height)):
        if covered[index]:
            continue
        row, column = divmod(index, width)
        cells[index] = pool[ground_noise(seed, column, row) % len(pool)]
        paved += 1
    first.cells = tuple(cells)
    return paved


def pave_out_rooms(layers: list[tristram.Layer], width: int, columns: int, rows: int,
                   step_x: int, step_y: int,
                   catalogue: dict[tuple[int, int, int], tristram.Tile] | None = None,
                   palette: list[tuple[int, int, int, int]] | None = None,
                   seed: int = 0) -> int:
    """Pave the plain ground the game generates inside a field's ring.

    A wilderness level's border is a ring of DS1 pieces; everything inside it is
    out rooms, which have no DS1 at all - the engine fills them with the level
    type's own floor tiles and scatters its props over them.  This lays that
    ground under the ring out of the field's own grass and its variants, one
    grass with a sparse random scatter of clumps, which is what stops a field
    from reading as a tiled sheet.
    """
    floors = [layer for layer in layers if layer.kind == "floor"]
    if not floors or step_x <= 0 or step_y <= 0:
        return 0
    counts: dict[int, int] = {}
    for layer in floors:
        for cell in layer.cells:
            if not cell or cell & 0x80000000 or is_void_cell(cell):
                continue
            if (cell >> 20) & 0x3F == 0:
                continue  # the blank tile a preset uses to mean "no floor here"
            counts[cell] = counts.get(cell, 0) + 1
    if not counts:
        return 0
    base = [0] * len(layers[0].cells)
    height = len(base) // width if width else 0
    variants = field_floor_variants(counts, catalogue or {}, palette)
    if not variants:
        return 0
    # The field's own floor holds most cells and each variant takes one share of
    # the rest.  A variant is that floor with a clump of blades or a stone on it,
    # so a heavy scatter would put a clump in every cell, at the same spot in the
    # cell, and that reads as a grid.  A sparse scatter reads as the game's own
    # ground: one grass, a few clumps at random.
    pool: list[int] = [variants[0]] * OUT_ROOM_BASE_SHARE + variants[1:]
    paved = 0
    for row in range(step_y, min((rows - 1) * step_y, height)):
        for column in range(step_x, min((columns - 1) * step_x, width)):
            base[row * width + column] = pool[ground_noise(seed, column, row) % len(pool)]
            paved += 1
    if not paved:
        return 0
    # The base goes under the ring's own floor tiles, which still paint the
    # shared rim cells and their trails over it.
    first_floor = next(index for index, layer in enumerate(layers) if layer.kind == "floor")
    layers.insert(first_floor, tristram.Layer("floor", tuple(base), None))
    return paved


# Every campaign area is built from the real chunk presets for its act.  The
# presets are laid out in a fixed order (no random rolls), so an area renders the
# same world every run.  Each set offers one chunk size per world: the 9-cell
# desert and snowfield pieces tile into 5x5, the 17-cell outdoor and ice chunks
# into 3x3 (51x51 tiles), and the 13-cell rooms into 3x3 where they offer a
# four-way junction room.  The large single preset set pieces (25 cells and up)
# are still used one at a time, so the exported backdrops stay in proportion to
# Act I's.
ACT1_WORLDS: tuple[WorldSpec, ...] = (
    # The Rogue Encampment is the authored 57x41 town preset the game loads,
    # fences, tents, caravan and gate included.  The camp has no river and no
    # bridge: the water and the deck the preset carries at its east edge are the
    # next level's west rim, and the town's own way out runs west, along the
    # camp's road toward the Blood Moor.  The preset's tree set goes too: its
    # sprites stand over the camp's floor and roofs, so the town is drawn as the
    # camp the hero walks, not as a wood.
    # D2 builds the Rogue Encampment from the ``LvlPrest`` row "Act 1 - Town 1"
    # (Def 1, LevelId 1), whose File1..File4 are TownN1, TownE1, TownS1 and
    # TownW1.  Each letter is the side that holds the town's only wilderness
    # exit, and the engine picks the file that points its gate at the way out.
    # The seed 1337 dump puts that way out on the seed's own tell: its
    # ``CampExit`` value is "S", measured from the town's room links to Blood
    # Moor, and the exit cluster sits on the level's south edge at level pixel
    # 134,180 of 280x200 - level tile 26.8,36.  So the town is TownS1, the
    # south-facing art, and its gate road runs out through column 27, row 36.
    # SizeX/SizeY=0 in the prest table means the preset fills the whole 56x40
    # level - it is not tiled - so a single DS1 chunk makes the entire camp.
    WorldSpec("Rogue Encampment", "a1-rogue-encampment", 1,
              ("global/tiles/act1/town/towns1.ds1",), 1, 1,
              # The preset names the openscape river and bridge pieces, but the
              # camp has no water and no crossing, and the outdoor tree groups
              # stand over the camp floor and roofs.  Their sets are left out,
              # and the river bed they leave takes the town's own open ground.
              drop_tilesets=("bridge.dt1", "river.dt1", "treegroups.dt1"),
              # The preset names the openscape river and bridge pieces, but the
              # camp has no water and no crossing.  Its woods stay outside the fence.
              # The woods dress the ground beyond the fence: only the trees
              # that stand over the camp itself come out.  The fence is the
              # camp's own palisade, so the belt around it stays.
              spread_tilesets=("treegroups.dt1",),
              spread_enclosure=("fence.dt1",),
              # The field east of the fence and the band north of the border
              # woods take the preset's own trees and boulders, spread over the
              # grass the river band and the empty north half left bare.
              dress_outside=((45, 1, 56, 39, 1337, 0.5), (2, 0, 56, 10, 4242, 0.45),
                             (0, 11, 12, 40, 777, 0.45)),
              # The hero starts inside the camp, on the open ground south of the
              # fire pit: the middle of the preset is the grass east of the
              # fence, and the camp's own floor is where a hero belongs.
              spawn_cell=(27, 31),
              # The gate road leaves the camp through its south-west gate at
              # column 27, row 36 - the cell the seed's own exit names - and runs
              # on to the map's south-west edge.  The way out stands on the last
              # cell of that road, column 29, row 39, where its paint ends; the
              # rim cell past it is already bare black rock.  Blood Moor is laid
              # against it there.
              ways=(("Blood Moor", 0, 0, 29, 39),
                    ("Secret Cow Level", 0, 0, 39.29375, 35.28125)),
              way_details=(("Secret Cow Level", "name", "The red portal to the Secret Cow Level"),
                           ("Secret Cow Level", "quiet", True)),
              # The camp fire pit is part of the town's floor picture, and the
              # animated flame burns on its pixel.  The preset's heap of coals
              # (its object at column 27.4, row 27.4) stands beside that pit, so
              # it is centred on the pit; otherwise the fire burns off its coals.
              object_points=((27.4, 27.4, 3200.0, 2448.0),),
              # The old trees along the camp's east side give way to a fence,
              # with one corner piece on the north side.  Both use strips already
              # in the town's wall atlas, so a rebuild keeps the fence instead of
              # bringing the trees back.
              drop_wall_strips=(
                  (4160, 3392, 96, 288, 0, 736),
                  (4240, 3352, 96, 288, 0, 736),
                  (4320, 3712, 64, 288, 192, 736),
                  (4400, 3112, 96, 288, 0, 736),
                  (4400, 3352, 96, 288, 0, 736),
                  (4480, 3152, 64, 288, 192, 736),
                  (4480, 3312, 96, 288, 0, 736),
                  (4560, 3432, 96, 288, 0, 736),
                  (4640, 3712, 96, 288, 0, 736),
                  (4800, 3392, 96, 288, 96, 736),
                  (4960, 3472, 96, 288, 96, 736),
                  (5040, 3032, 96, 288, 96, 736),
                  (5200, 3032, 96, 288, 0, 736),
                  (5200, 3272, 96, 288, 0, 736),
                  (5440, 3312, 64, 288, 192, 736),
                  # The old east fence end by the Blood Moor gate is drawn as a
                  # floating cap with no post shaft.  Drop it so the intact end
                  # post beside it can close the fence.
                  (2320, 2616, 128, 256, 640, 736),
              ),
              add_wall_strips=tuple(
                  (5120 - index * 80, 2688 + index * 40, 128, 224, 256, 1504,
                   2896 + index * 40)
                  for index in range(16)
              ) + ((2960, 1368, 128, 224, 0, 1504, 1576),
                   # Close the Blood Moor gate fence with an intact end post in
                   # the same cell as the dropped cap-only strip.
                   (2320, 2648, 128, 224, 256, 1504, 2856),
                   # The west caravan's two halves leave a gap where its middle
                   # should be; this strip is the barrel cart that fills it.
                   (1980, 2200, 128, 160, 0, 2144, 2416),
                   # The low rock wall by the stash wagon leaves its corner open
                   # between the left rubble piece and the right wall start;
                   # this corner strip joins them.
                   (3200, 2064, 128, 128, 0, 2592, 2176)),
              # The small tent by the Blood Moor road hangs its canvas above the
              # body; lower the roof strips so the eaves meet the walls.
              roof_nudges=((2500, 2350, 2950, 2550, 20),)),
    # Blood Moor is the open ground outside the camp: mostly open wilderness
    # chunks with trails, a pond, boulder fields, ruined walls, the fallen camp
    # and lone trees on its rim.  No deep forest - that starts past the Cold
    # Plains, so only the outer rows carry the woodsy border chunks.
    # Its ring and its rooms come from the shared seed's plan; the size is the
    # 12x7 cells the act's own link builder writes, not a square field.
    WorldSpec("Blood Moor", "a1-blood-moor", 1, (), 12, 7, step=8,
              seed_area="Blood Moor",
              # The Den of Evil's mouth is the game's own entrance preset - the
              # one its LvlPrest table names "Act 1 - DOE Entrance" and loads
              # from ``Act1/Caves/DenEnt.ds1`` - not the cliff-cave preset other
              # cave mouths in a field reuse.  Its DS1 object is the exact
              # entrance hotspot (cell 4.8, 3.2 of the chunk), so the way below
              # stands on the painted hole.
              # The moor's own authored set pieces: the fallen camp, and the Den
              # of Evil's mouth, both dropped into a room the way the game does.
              overlays=(
                  ("global/tiles/act1/outdoors/fallcmp.ds1", 5, 4),
                  ("global/tiles/act1/caves/denent.ds1", 8, 4),
              ),
              ways=(("Den of Evil", 0, 0, 28.25, 29.175),),
              way_image_points=(("Cold Plains", 3180, 1220),),
              way_details=(("Den of Evil", "name", "The Den of Evil"),
                           ("Den of Evil", "quiet", True)),
              # Its trees and stone fences crowd the outcrop, hanging canopies
              # over the mouth: the clear keeps the entrance in the open, so the
              # hole is the one thing standing there to hover and click.
              entrance_clear=4),
    # Cold Plains is the treeline: the border chunks carry the woods on every
    # edge and the standing stones stand in the clearing at its heart.
    WorldSpec("Cold Plains", "a1-cold-plains", 1, (), 10, 10, step=8,
              seed_area="Cold Plains",
              # The standing stones are the plain's own authored set piece.
              overlays=(("global/tiles/act1/outdoors/circle.ds1", 5, 5),),
              # The roofed hut's wall art leans over its floor, and the seed's
              # walkable grid blocks that plot.  Rebuild this hut from clipped
              # wall footprints so its interior and doorway stay open on every
              # rebuild, without the separate house patch script.
              open_huts=((0, 7173, 4854, 14),)),
    # Stony Field is rock and ruin around the Cairn Stones, which stand in the
    # middle of the grid the way the cairn field sits in the real area.
    #
    # The cairn preset carries its stones as objects, and Diablo II paints
    # those out of the act's objects.dt1 rather than as sprites, so the preset
    # alone leaves the ring bare ground.  The client draws them at the cells the
    # preset gives them, in its own order and alternation: chunk 5,5 starts at
    # cell 40,40 on the eight-cell field, so the ring stands where the game puts
    # it, once, on open ground the hero can walk into from the field around it.
    WorldSpec("Stony Field", "a1-stony-field", 1, (), 10, 10, step=8,
              seed_area="Stony Field",
              # The ring stands in a clearing: trees and rock piles crowd the rest
              # of the field, and a cairn buried in them cannot be walked around.
              # The Underground Passage's mouth is the seed's own cliff-cave
              # room, clfcave2.ds1, already laid at cell (16, 8) with its
              # entrance object at cell (21.8, 13.8). The way stands on that
              # object, on the walkable cave floor in front of the mouth, so
              # the hero enters through the painted opening instead of an extra
              # preset on the field's eastern edge.
              overlays=(
                  # The cairn ring is the field's own authored set piece.
                  ("global/tiles/act1/outdoors/cairn2.ds1", 5, 5),
              ),
              # Keep the ring in the open: its cells are 40-48, and trees rooted
              # inside it hide the stones from the hero.
              clearing=(44, 44, 5),
              ways=(("Underground Passage Level 1", 0, 0, 21.8, 13.8),),
              torch_ways=("Underground Passage Level 1",),
              # The cliff corners leave a grass slot between the vertical and
              # horizontal rock faces; repeat the cliff strip to close both.
              add_wall_strips=(
                  (8240, 1336, 160, 416, 256, 0, 1720),
                  (6320, 1016, 160, 416, 256, 0, 1400),
              ),
              # The roofed hut's doorway stands at map pixel (7173, 3574).
              # Rebuild its plot from clipped wall art so the interior and
              # doorway stay open on every rebuild.
              open_huts=((0, 7173, 3574, 14),),
              blend_shadows=True),
    # Dark Wood is the deep forest: every chunk but one carries trees, and the
    # Tree of Inifuss stands in the single clearing.
    WorldSpec("Dark Wood", "a1-dark-wood", 1, (), 10, 10, step=8,
              seed_area="Dark Wood",
              # The seed plan already lays the cave entrance room
              # (cavedr1.ds1) at cell (56, 32), and its mouth sits at world X
              # 1598, Y 116 (chunk 2,0): map cell (58.5333, 35.8333), map pixel
              # (8216, 4070.667) on the 12800x6656 wood map. An extra DenEnt
              # overlay here put a second cave mouth west of the real one.
              #
              # The seed plan also lays the Tree of Inifuss room (funktree.ds1)
              # at cell (24,64), and its InifussTree object paints the real dead
              # tree into the walls atlas at map pixel (3120, 4128). The old
              # funktree overlay at chunk 5,5 added a second bare clearing at
              # the map centre and no tree, so it is gone.
              ways=(("Underground Passage Level 1", 0, 0,
                     58.53333333333333, 35.833333333333336),),
              way_image_points=(("Underground Passage Level 1", 8216.0,
                                 4070.6666666666665),),
              torch_ways=("Underground Passage Level 1",),
              # The roofed hut's doorway stands at map pixel (9093, 3254).
              # Rebuild its plot from clipped wall art so the interior and
              # doorway stay open on every rebuild.
              open_huts=((0, 9093, 3254, 14),),
              entrance_clear=4),
    # Tamoe Highland is the rocky climb to the monastery. Its seed plan already
    # lays the cave entrance room (cavedr1.ds1) at cell (16,16). The Pit way
    # stands on its cave mouth at map cell (18.5667, 19.9833), map pixel
    # (6286.667, 1838) on the 12800x6656 map. With the Dark Wood -> Black Marsh
    # -> Tamoe seam chain this reads as world X -4025, Y -6070 (chunk -6,-13).
    # An extra clfcave2 cliff-cave overlay here stood apart from the cliff
    # border it needs, so it showed loose rectangular rock slabs.
    WorldSpec("Tamoe Highland", "a1-tamoe-highland", 1, (), 10, 10, step=8,
              seed_area="Tamoe Highland",
              ways=(("Pit Level 1", 0, 0,
                     18.56666666666667, 19.983333333333334),),
              way_image_points=(("Pit Level 1", 6286.666666666667, 1838.0),)),
    # The Catacombs' rooms come from the shared seed's plan: the layout the
    # game's own map code made, not a hand-picked preset order or seed.
    WorldSpec("Catacombs Level 1", "a1-catacombs-level-1", 1,
              (), 5, 5, step=12,
              wall_footprint=True, open_rooms=True, walkable_room_frame=True,
              ways=(("Catacombs Level 2", 0, 0, 6.0, 30.0),)),
    # Black Marsh uses the swamp fill and the native Tower 1 approach found in
    # its wilderness level type. The cliff-cave piece marks the Hole entrance.
    WorldSpec("Black Marsh", "a1-black-marsh", 1, (), 10, 10, step=8,
              seed_area="Black Marsh",
              # The way down to the Hole is a rocky hole in the marsh floor, so
              # it uses the Den of Evil's own entrance preset - the game's "Act 1
              # - DOE Entrance", ``Act1/Caves/DenEnt.ds1``. Its painted hole
              # stands at map cell (58.4667, 28.0167), map pixel (8836,
              # 3755.333) on the 12800x6656 marsh map. With the Dark Wood seam
              # alignment this reads as world X -2591, Y -1268 (chunk -4,-3).
              overlays=(
                  # The marsh's own authored pieces: the tower, its ponds and the
                  # swamps, plus the Hole's mouth.
                  ("global/tiles/act1/outdoors/tower1.ds1", 3, 3),
                  ("global/tiles/act1/outdoors/pond1.ds1", 6, 5),
                  ("global/tiles/act1/outdoors/swamp3.ds1", 2, 7),
                  ("global/tiles/act1/outdoors/swamp4.ds1", 7, 7),
                  ("global/tiles/act1/caves/denent.ds1", 7, 3),
              ),
              # The tower's door is an object at local cell (6.4, 2.0) of the
              # overlay stamped at chunk (3, 3) = seed cell (24, 24), so the
              # entrance is absolute seed cell (30.4, 26.0) and map pixel
              # (6752, 2552). On a seed-plan field the way's local x/y are
              # absolute seed cells, not chunk-local cells: the old (4.5, 3.5)
              # put the way in open marsh far north-west of the tower.
              # The tower's own plot of walls steps aside while the hero stands
              # on its floor, so he can be seen inside.
              open_cells=((3, 3, 6, 2),)
                           + tuple((3, 3, column, row)
                                   for column in range(2, 6) for row in range(2, 5)),
              hide_walls=(3, 3, 1, 1, 7, 5),
              ways=(("The Hole Level 1", 0, 0,
                     58.46666666666667, 28.016666666666666),
                    ("Forgotten Tower", 0, 0, 30.4, 26.0)),
              way_image_points=(("The Hole Level 1", 8836.0,
                                 3755.333333333333),
                                ("Forgotten Tower", 6752.0, 2552.0)),
              torch_ways=("The Hole Level 1", "Forgotten Tower"),
              # The roofed hut's doorway stands at map pixel (7173, 2294),
              # the Cold Plains house art shifted 2560 pixels higher. Rebuild
              # its plot from clipped wall art so the interior and doorway
              # stay open on every rebuild.
              open_huts=((0, 7173, 2294, 14),),
              # The marsh seed ships only part of this hut's walls and a flat
              # teal tile for a roof cell.  Copy the complete Cold Plains house
              # art on every rebuild so the repair survives a full map build.
              house_art_repair=HouseArtRepair(
                  donor_slug="a1-cold-plains",
                  y_shift=-2560,
                  donor_box=(6600, 4450, 7350, 4950),
                  target_box=(6700, 1920, 7320, 2320),
                  expected_sprites=30,
                  order_base=138.0,
                  donor_order_base=973.0,
                  order_scale=0.25,
                  hut_plot=(0, 25, 18, 29, 21),
              ),
              entrance_clear=4),
    # The Monastery Gate is the facade the hero walks through to reach the
    # cloister.  D2 builds it from one preset, not a grid: LvlPrest row 165,
    # "Act 1 - Mon Front", LevelId 26 (the level whose LevelName is "Monastery
    # Gate"), Def 165, loads ``Act1/Monastry/facade1.ds1`` once, and its
    # SizeX/SizeY of 0 means the piece is the whole 64x18 level.  The DS1 is one
    # long walled road with a gate at each end: its torches stand in pairs at
    # column 27/30, row 17 (the Tamoe Highland mouth) and column 52/55, row 11
    # (the Outer Cloister mouth), so the roads out sit between each pair.
    # The way on to the cloister is the courtyard door the preset paints on its
    # north edge, at cell (28.2, 0.4), not the torch gate at the east end: the
    # level origins put that door against the cloister's south arch.
    WorldSpec("Monastery Gate", "a1-monastery-gate", 1,
              ("global/tiles/act1/Monastry/facade1.ds1",), 1, 1,
              preset_diamond=True, wall_footprint=True,
              ways=(("Tamoe Highland", 0, 0, 28.6, 17.2),
                    ("Outer Cloister", 0, 0, 28.2, 0.4)),
              way_details=(("Outer Cloister", "hideSeamWall", True),),
              torch_ways=("Tamoe Highland",)),
    # The Outer Cloister is one preset too, not a grid.  LvlPrest row 166, "Act 1
    # - Courtyard 1", LevelId 27, lists three files - CourtW, CourtN, CourtE -
    # and the engine picks the one whose second gate stands on the side the
    # Barracks lies.  All three pieces are the same cross of courts; only the
    # arches move.  Each one paints the monastery's gate in its south wall, at
    # column 27/28, row 40, and a second arch in a different wing tip:
    # CourtW's in the west tip (column 0, rows 27/28), CourtN's in the north tip
    # (columns 27/28, row 0), CourtE's in the east tip (column 56, rows 27/28).
    # The seed 1337 plan puts the way on into the Barracks at cell (52,28) - the
    # east wing, which is the south-east of the picture - so CourtE is the
    # piece: the hero leaves the court by the door in the wall the Barracks'
    # own court stands beyond.  The piece is the whole 56x40 level (Levels.txt
    # SizeX/SizeY 56x40), so it is placed once.
    # The ways stand on the arches the preset paints, not on the room joins a
    # few cells inside them: the south arch at cell (27.5, 40) meets the gate's
    # north door, and the east arch at cell (56, 27.5) meets the Barracks door.
    # The level origins put the three maps edge to edge, so these are ramps
    # between the maps, not doors inside either map.
    WorldSpec("Outer Cloister", "a1-outer-cloister", 1,
              ("global/tiles/act1/Court/courte.ds1",), 1, 1,
              preset_diamond=True,
              # The preset paints garden trees and bushes from plants2 into the
              # courtyard floor; the cloister's stone court has no place for them.
              drop_tilesets=("plants2.dt1",),
              ways=(("Monastery Gate", 0, 0, 27.5, 40.0),
                    ("Barracks", 0, 0, 56.0, 27.5)),
              way_details=(("Barracks", "quiet", True),
                           ("Monastery Gate", "hideSeamWall", True),
                           ("Barracks", "hideSeamWall", True))),
    # The Barracks' halls come from the shared seed's plan, so its east, west,
    # north and south rooms are the game's own choice.  Its doorways and stairs
    # are arches and steps the presets paint, so the mask is that wall art, like
    # the Jail's, not the whole cell: stamped whole, the arch closed the way it
    # stands over.  The blank rim two rooms share is paved and each open side
    # gets its doorway cleared, as on the Jail floors.
    # The Barracks is a maze level: LvlMaze row "Act 1 - Barracks" asks for 10
    # rooms on a 10x14 grid with Merge 500, so the halls stand on a 5x5 grid of
    # 10x14 cells - 50x70 tiles, the size the plan gives.  The old 5x2 spec laid
    # ten rooms on two rows and left two thirds of the level empty.
    # The way in from the cloister stands on the room's west door, at cell
    # (0.5, 35.5), not on the open floor four cells inside it.  That door is the
    # one the map paints at the edge of the seam with the Outer Cloister, so the
    # hero enters through it from the ramp between the two maps.  The doorway
    # arch is a tile along the wall from the first cell; its torches and floor
    # gap centre on this cell, so the seam mouth sits in the middle of the door.
    WorldSpec("Barracks", "a1-barracks", 1,
              (), 5, 5, step=(10, 14),
              wall_footprint=True, pave_seams=True, walkable_room_frame=True,
              ways=(("Jail Level 1", 0, 0, -5.0, 28.0),
                    ("Outer Cloister", 0, 0, 0.5, 35.5)),
              way_details=(("Outer Cloister", "name", "Outer Cloister"),
                           ("Outer Cloister", "walkIn", False),
                           ("Outer Cloister", "native", False),
                           ("Outer Cloister", "keepDoor", True))),
    # Every Jail floor is its own level, its rooms taken from the shared seed's
    # plan, as in the game.
    # The Jail's rooms are joined by the arches its presets paint, and an arch's
    # wall cell hides only part of its cell's diamond.  Stamping the whole
    # diamond put a wall across the doorway the picture shows open, so each
    # floor's mask is the wall art itself, clipped to the cell it stands on.
    # 13-cell rooms on the 12-cell step share a rim both presets leave blank, so
    # that rim is a black seam through the level until it is paved, and the arch
    # standing on a room's open side fills its cell with art.  A stepped floor
    # therefore also paves its seams and clears one doorway per open room side.
    WorldSpec("Jail Level 1", "a1-jail-level-1", 1,
              (), 4, 4, step=12,
              wall_footprint=True, pave_seams=True, walkable_room_frame=True,
              ways=(("Barracks", 0, 0, 54.5, 31.5),
                    ("Jail Level 2", 0, 0, 28.31875, 4.78125)),
              # The stairs up to the Barracks stand at world X 1779, Y 706
              # (chunk 2,1): map pixel (5590.667, 3544.667) at the foot of
              # the stairway.  The stairs down to Jail Level 2 stand at world
              # X 469, Y -700 (chunk 0,-2): map pixel (5718.667, 1734).
              way_image_points=(("Barracks", 5590.666666666667,
                                 3544.666666666667),
                                ("Jail Level 2", 5718.666666666667, 1734.0))),
    WorldSpec("Jail Level 2", "a1-jail-level-2", 1,
              (), 4, 4, step=12,
              wall_footprint=True, pave_seams=True, walkable_room_frame=True,
              # Keep the hero starting at cell (29,21) (map pixel 4480, 2296)
              # where the area started before the real stair tiles came back.
              spawn_cell=(29, 21),
              # The stairs up to Jail Level 1 stand at world X -947, Y -209
              # (chunk -2,-1): map pixel (3176, 1117.333) on the stair tiles
              # of the jailewarpprev room.  The stairs down to Jail Level 3
              # stand at world X 1958, Y 550 (chunk 2,1): map pixel
              # (6037.333, 3560) on the jailwwarpnext room's stairwell.
              way_image_points=(("Jail Level 1", 3176.0, 1117.3333333333333),
                                ("Jail Level 3", 6037.333333333333, 3560.0))),
    WorldSpec("Jail Level 3", "a1-jail-level-3", 1,
              (), 4, 4, step=12,
              wall_footprint=True, pave_seams=True, walkable_room_frame=True,
              # Keep the hero starting at cell (60,18) (map pixel 8160, 3416).
              spawn_cell=(60, 18),
              # The stairs up to the Inner Cloister stand at world X -1684,
              # Y 143 (chunk -3,0): map pixel (3164, 1580.667) at the foot of
              # the jailewarpcath room's stairway.  The stairs up to Jail Level
              # 2 stand at world X 1800, Y 1828 (chunk 2,3): map pixel
              # (5562.667, 5026.667) on the jailnwarpprev room's stairway.
              way_image_points=(("Inner Cloister", 3164.0, 1580.6666666666667),
                                ("Jail Level 2", 5562.666666666667, 5026.666666666667))),
    # The Inner Cloister is the cathedral's own court, the walled yard the
    # monastery's waypoint stands in.  Its piece comes from the shared seed's
    # plan.
    WorldSpec("Inner Cloister", "a1-inner-cloister", 1,
              (), 1, 1, walkable_room_frame=True,
              # Moving the trapdoor opens its old cells and would move a spawn
              # read from the mask; keep the hero starting at cell (5,9)
              # (map pixel 1280, 856) where the area always started.
              spawn_cell=(5, 9),
              # The trapdoor down to Jail Level 3 is the court floor's own 2x2
              # set piece (main 21).  Move it from the preset's cells (1,2) to
              # cells (1,4) so it sits under the exit at world X 75, Y 33
              # (chunk 0,0): map pixel (1416, 560).
              trapdoor_move=((1, 2), (1, 4)),
              way_image_points=(("Cathedral", 2356.0, 719.0),
                                ("Jail Level 3", 1416.0, 560.0)),
              way_details=(("Cathedral", "keepDoor", True),)),
    # The Cathedral's nave is the 29x35 piece the shared seed's plan places.
    WorldSpec("Cathedral", "a1-cathedral", 1,
              (), 1, 1, walkable_room_frame=True,
              way_details=(("Inner Cloister", "hideSeamWall", True),)),
    # The remaining Act I levels are their own static worlds too, each built
    # from the shared seed's plan: the rooms, the exits and the landmarks are
    # the game's own, so no preset order or seed is set here.
    WorldSpec("Den of Evil", "a1-den-of-evil", 1,
              (), 3, 3, step=24),
    # The way back up to Cold Plains stands on the painted cave stairs at
    # world X -1288, Y -916 (chunk -2,-2): map pixel (6064, 1618.667)
    # on the 13440x6976 cave map.
    WorldSpec("The Cave Level 1", "a1-cave-level-1", 1,
              (), 3, 3, step=24,
              way_image_points=(("Cold Plains", 6064.0, 1618.6666666666667),)),
    WorldSpec("The Cave Level 2", "a1-cave-level-2", 1,
              (), 1, 1),
    WorldSpec("Underground Passage Level 1", "a1-underground-passage-level-1", 1,
              (), 3, 3, step=24,
              # The Stony Field stairs stand at world X -1351, Y -2300
              # (chunk -2,-5): map cell (5.3833, 3.5667), map pixel
              # (7825.333, 654) on the 13440x6976 passage map.
              ways=(("Stony Field", 0, 0, 5.383333333333334, 3.566666666666667),),
              way_image_points=(("Stony Field", 7825.333333333333, 654.0),),
              torch_ways=("Stony Field", "Dark Wood"),
              walkable_full_image=True),
    WorldSpec("Underground Passage Level 2", "a1-underground-passage-level-2", 1,
              (), 1, 1,
              ways=(("Underground Passage Level 1", 0, 0, 12.0, 12.0),),
              way_details=(("Underground Passage Level 1", "name", "The stairs back up"),
                           ("Underground Passage Level 1", "quiet", True))),
    WorldSpec("The Hole Level 1", "a1-hole-level-1", 1,
              (), 3, 3, step=24),
    WorldSpec("The Hole Level 2", "a1-hole-level-2", 1,
              (), 1, 1),
    WorldSpec("Pit Level 1", "a1-pit-level-1", 1,
              (), 3, 3, step=24,
              # Both stairs take the game's own spots instead of the middle of
              # their terminal room. The way back up to Tamoe Highland is world
              # X -1448, Y 1413 (chunk -3,2); the way down to Pit Level 2 is
              # world X -1109, Y -1273 (chunk -2,-3). A map pixel is read back
              # into cells by (5840 + 80 * (cellX - cellY), 296 + 40 * (cellX +
              # cellY)) on this 11680-wide map, so the two points give the cells
              # below.
              ways=(("Tamoe Highland", 0, 2, 4.2667, 5.95),
                    ("Pit Level 2", 0, 0, 9.9167, 9.1833))),
    WorldSpec("Pit Level 2", "a1-pit-level-2", 1,
              (), 1, 1),
    WorldSpec("Burial Grounds", "a1-burial-grounds", 1,
              (), 1, 1),
    WorldSpec("The Crypt", "a1-crypt", 1,
              (), 7, 7, step=8, walkable_room_frame=True),
    WorldSpec("Mausoleum", "a1-mausoleum", 1,
              (), 7, 7, step=8, walkable_room_frame=True,
              ways=(("Burial Grounds", 0, 0, 29.0, 49.0),),
              way_details=(("Burial Grounds", "quiet", True),
                           ("Burial Grounds", "stair", True))),
    WorldSpec("Forgotten Tower", "a1-forgotten-tower", 1,
              (), 1, 1, walkable_room_frame=True),
    WorldSpec("Tower Cellar Level 1", "a1-tower-cellar-level-1", 1,
              (), 7, 7, step=8, walkable_room_frame=True),
    WorldSpec("Tower Cellar Level 2", "a1-tower-cellar-level-2", 1,
              (), 7, 7, step=8, walkable_room_frame=True),
    WorldSpec("Tower Cellar Level 3", "a1-tower-cellar-level-3", 1,
              (), 7, 7, step=8, walkable_room_frame=True),
    WorldSpec("Tower Cellar Level 4", "a1-tower-cellar-level-4", 1,
              (), 7, 7, step=8, walkable_room_frame=True),
    WorldSpec("Tower Cellar Level 5", "a1-tower-cellar-level-5", 1,
              (), 1, 1, walkable_room_frame=True),
    WorldSpec("Catacombs Level 2", "a1-catacombs-level-2", 1,
              (), 5, 5, step=12,
              wall_footprint=True, open_rooms=True, walkable_room_frame=True,
              ways=(("Catacombs Level 1", 0, 0, 30.10625, 18.31875),
                    ("Catacombs Level 3", 0, 0, 5.85, 17.95)),
              way_details=(("Catacombs Level 1", "quiet", True),
                           ("Catacombs Level 1", "stair", True))),
    WorldSpec("Catacombs Level 3", "a1-catacombs-level-3", 1,
              (), 5, 5, step=12,
              wall_footprint=True, open_rooms=True, walkable_room_frame=True),
    WorldSpec("Catacombs Level 4", "a1-catacombs-level-4", 1,
              (), 1, 1, wall_footprint=True, walkable_room_frame=True,
              ways=(("Catacombs Level 3", 0, 0, 19.65625, 21.91875),),
              way_details=(("Catacombs Level 3", "quiet", True),
                           ("Catacombs Level 3", "stair", True))),
    WorldSpec("Tristram", "a1-tristram", 1,
              (), 1, 1),
    # Moo Moo Farm uses the Act I outdoor wilderness set; the cows are the
    # area's monsters, while the game's map itself is the seeded open ground.
    WorldSpec("Secret Cow Level", "a1-secret-cow-level", 1,
              (), 10, 10, step=8),
)

# Act II: the desert and city chunks are 9-cell squares, so their areas are 5x5;
# the oasis and the tomb presets are 17-cell squares; and the sewers, Sanctuary
# and Durance rooms are 13-cell presets whose only piece with a doorway on all
# four sides is their junction room (sewnsew, sanctnsew, mephnsew), so those
# areas repeat it.  The tomb preset set works the same way: most pieces are
# sealed rooms with a single doorway (tombn, tombe, tombstalrasha, ...), and
# Diablo II joins them with corridors laid out at run time.  The four nsew
# variants are the set's four-way rooms: their doorways all sit on the same
# boundary cells, so a 3x3 grid of them joins every hall to its neighbours and
# the level is one connected tomb instead of a scatter of sealed chambers around
# black rock.  Their collision comes from the wall art itself, because fencing
# whole cells put invisible walls across doorway cells the ground clearly opens.
ACT2_WORLDS: tuple[WorldSpec, ...] = (
    # Lut Gholein is the town map itself: one authored 57x57 preset with the
    # palace, the market, the walls, the gate and the docks.  The harbour is the
    # preset's own flat water colour, and it is impassable: the hero walks the
    # quay, not the sea, while the stone quay, its sewer ramp and the landing at
    # the bottom of the ramp stay open.
    # The town takes the same storey lift as every other preset: its baked
    # shadow layer is authored in the plane its walls stand in, so drawing the
    # shops, huts and palms at the floor while their shadows hang a storey lower
    # stood the whole town above the shadows it casts.
    # LutW is the west-facing town preset: its gate arch (column 2, row 13)
    # opens through the north-west wall onto the Rocky Waste road.  LutN puts
    # the gate on the north wall instead, so the north-west exit had no arch
    # and the campaign seam crossed a blank stretch of wall.
    WorldSpec("Lut Gholein", "a2-lut-gholein", 2,
              ("global/tiles/act2/town/lutw.ds1",), 1, 1, water=(52, 61, 40),
              water_cells=True,
              # The sewer steps: the quay's ramp down to the landing the town
              # paints its sewer door on, kept open through the sea wall.
              open_ramps=(((5455, 3230), (5165, 3455)),),
              # The west gate's arch is a wall cell in the preset; open its
              # footprint so the hero walks under the arch to the road.
              open_cells=((0, 0, 2, 13),),
              # The way out stands just outside the arch on the rim cell
              # (column 0, row 13) in map pixels (3520, 816); its ring of rim
              # seals is kept open so the seam to the Rocky Waste leaves here.
              ways=(("Rocky Waste", 0, 0, 0, 13),),
              # Jerhyn's palace roof ends at the head of its stairs.  Its steps
              # and the court below them are inside the palace gate but carry no
              # roof cells, so give the palace plot that ground as well.  The
              # plot starts at row 26, where the roof ends, so the whole stair
              # and the court at its foot lift the roof with them.
              hut_plots=((1, 14, 26, 21, 34),)),
    WorldSpec("Sewers", "a2-sewers", 2,
              ds1("act2/sewer", "sewnsew", "sewsew", "sewsw",
                  "sewnse", "sewnsewtheme", "sewnsw",
                  "sewne", "sewnew2", "sewnw2"), 3, 3,
              step=12, wall_footprint=True,
              # The stair down to level 2: World X 1858, Y -1606 (chunk 2,-4).
              way_image_points=(("Sewers Level 2", 9738.666666666667, 2536.0),)),
    # Sewers Level 2 is the floor below Level 1: the same junction rooms, taken
    # from the set's second cut of them, so every doorway meets the room beside
    # it and the whole floor is one walk, while the stone underfoot is not the
    # stretch the hero has already walked.
    WorldSpec("Sewers Level 2", "a2-sewers-level-2", 2,
              ds1("act2/sewer", "sewnsew2", "sewsew2", "sewsw2",
                  "sewnse2", "sewnsewtheme", "sewnsw2",
                  "sewne2", "sewnew2", "sewnw2"), 3, 3,
              step=12, wall_footprint=True,
              # The doorway between the entrance from Sewers and the corridor:
              # the wall footprints leave it too narrow to walk through.
              open_passages=((2085, 1680, 2070, 1720, 60),),
              # The stair down to Sewers Level 3 stays at the authored corner.
              way_image_points=(("Sewers Level 3", 6870.666666666667, 3964.666666666667),)),
    # Radament's lair is the bottom of the sewers: the drain's own chamber, the
    # room the game hangs the mummy lord in, standing alone as his arena.
    WorldSpec("Sewers Level 3", "a2-sewers-level-3", 2,
              ds1("act2/sewer", "sewnrad"), 1, 1,
              seed_area="Sewers Level 3",
              step=12, wall_footprint=True, walkable_room_frame=True),
    # The Harem is the palace's back rooms: 17-cell quarters opening onto the
    # stair the hero takes down into the cellars.
    WorldSpec("Harem", "a2-harem", 2,
              ds1("act2/palace", "subne", "subnw", "subse", "subsw"), 2, 2,
              wall_footprint=True, bake_walls_to_ground=True),
    # The Palace Cellar is the way down under the palace, its junction rooms
    # joined like the sanctuary's.
    WorldSpec("Palace Cellar", "a2-palace-cellar", 2,
              ds1("act2/palace", "celne", "celnw", "celse", "celsw"), 2, 2,
              wall_footprint=True),
    WorldSpec("Palace Cellar Level 2", "a2-palace-cellar-level-2", 2,
              ds1("act2/palace", "celne", "celnw", "celse", "celsw"), 2, 2,
              wall_footprint=True,
              # The round pit down to Level 3 and the stair up to the palace
              # stand on floor the seed marks solid; open both in collision.
              open_circles=((2551, 2409, 130), (241, 1646, 30))),
    WorldSpec("Palace Cellar Level 3", "a2-palace-cellar-level-3", 2,
              ds1("act2/palace", "celne", "celnw", "celse", "celsw"), 2, 2,
              wall_footprint=True,
              # The stair up to Level 2 stands beside the map's edge; open it
              # in collision like the stair on Level 1.
              open_circles=((241, 1646, 30),)),
    # Rocky Waste is open dune country ringed by the mesa cliffs that close the
    # real area off: border pieces on the rim, open sand, boulder fields and a
    # bone field inside, with one of the ancient heads standing in the dunes.
    WorldSpec("Rocky Waste", "a2-rocky-waste", 2,
              ds1("act2/outdoors", "edge9", "edge10", "edge11", "edge12", "edge3", "edge5",
                  "edge1", "oasis3", "burm1", "burm7", "bone1", "edge6",
                  "burm3", "bone1", "bone2", "burm4", "burm5", "bone2",
                  "desert6", "oasis1", "oasis4", "head1", "bone1", "burm6",
                  "edge7", "oasis3", "burm2", "burm6", "oasis2", "edge4",
                  "edge8", "edge2", "burm4", "desert10", "burm7", "edge3"), 6, 6,
              # The road from Lut Gholein meets the rim at this way.  Cut a
              # sand pass through the rim's painted rock ridge so the ridge
              # does not cover the town's gate arch when the maps are joined.
              way_image_points=(("Lut Gholein", 10240.0, 4456.0),),
              ground_passes=((10105, 4421, 10704, 4576, 190, -900, -250),),
              seed_cliff_collision=True),
    # The Dry Hills are a switchback canyon: rock walls and burm outcrops crowd
    # the sand down to the trails that wind between them.
    WorldSpec("Dry Hills", "a2-dry-hills", 2,
              ds1("act2/outdoors", "edge5", "edge3", "edge10", "edge6", "edge11", "edge2",
                  "edge12", "burm1", "burm2", "burm5", "burm3", "edge1",
                  "edge4", "burm4", "edge3", "burm5", "edge7", "edge9",
                  "edge8", "burm1", "burm6", "burm4", "burm7", "edge7",
                  "edge3", "burm2", "burm5", "burm1", "burm6", "edge12",
                  "edge6", "edge1", "burm4", "desert5", "burm3", "edge5"), 6, 6,
              # The Halls of the Dead entrance: one tomb entrance preset near the
              # target doorway.  The seed's own tomb room is replaced by sand so
              # the map does not show a second door.
              seed_overlays=(("global/tiles/act2/outdoors/tombent1.ds1", 57, 40),),
              seed_room_replacements=(("global/tiles/act2/outdoors/tombent1.ds1",
                                       "global/tiles/act2/outdoors/desert2.ds1"),),
              ways=(("Halls of the Dead", 2, 4, 6.25, 5.0),),
              way_image_points=(("Halls of the Dead", 7833.333333333333, 4594.0),),
              seed_cliff_collision=True),
    # Far Oasis is the palm basin: the oasis chunks carry the scrub and pools,
    # and the basin preset itself is stamped into the middle where the water is.
    WorldSpec("Far Oasis", "a2-far-oasis", 2,
              ds1("act2/outdoors", "desert3", "desert7", "oasis1", "desert4", "desert9",
                  "desert1", "oasis2", "desert6", "oasis3", "desert8",
                  "oasis4", "desert2", "desert5", "oasis1", "desert10",
                  "desert7", "oasis3", "desert9", "oasis2", "desert1",
                  "desert4", "desert8", "oasis4", "desert5", "desert6"), 5, 5,
              overlays=(("global/tiles/act2/outdoors/oasis5.ds1", 1, 1),),
              # The seed's own hole room already paints the lair entrance in the
              # south-west basin.  Its door dot stands at world X -5664, Y -6636
              # (chunk -8,-14); the old duplicate hole at the map corner is gone.
              # Keep the other exits and the arrival spot where they were so the
              # seam maps and anchor coordinates do not move with the rebuild.
              spawn_cell=(29, 58),
              ways=(("Maggot Lair", 3, 3, 18.85, 43.666666666666664),),
              way_image_points=(("Dry Hills", 6880.0, 5896.0),
                                ("Maggot Lair", 4414.666666666667, 2796.666666666667),
                                ("Lost City", 10720.0, 3976.0)),
              seed_cliff_collision=True, blend_shadows=True),
    # Maggot Lair Level 1 is the seed's own 18-room tunnel maze.  The rooms
    # already carry both stair mouths (the Far Oasis climb up and the Level 2
    # hole down), so no set-piece overlay or authored door may be stamped over
    # them: that old overlay put a stone slab across a tunnel and moved the
    # Far Oasis way off its real room.
    WorldSpec("Maggot Lair", "a2-maggot-lair", 2,
              (), 1, 1, step=8,
              # The Level 2 stair lives in the big south-west chamber, at the
              # hole this preset paints there. The old north-west stair room is
              # left as plain rock once the way moves.
              ways=(("Maggot Lair Level 2", 0, 0,
                     24.216666666666665, 56.13333333333333),),
              seed_floor_stamps=((
                  "global/tiles/act2/maggot/magn.ds1", 3, 5,
                  "global/tiles/act2/maggot/magewarpnext.ds1", 4, 4, 3, 3),
                 ("global/tiles/act2/maggot/magewarpnext.ds1", 4, 4,
                  "global/tiles/act2/maggot/magn.ds1", 1, 4, 3, 3)),
              wall_footprint=True, trim_unreachable_floor=True,
              walkable_room_frame=True),
    # The Halls of the Dead are the tombs under the Dry Hills. They are built
    # from the game's own junction rooms (17 cells square): a room's letter names
    # the sides its corridor runs out on, and the rooms share their boundary
    # cells, so every doorway meets the room beside it and the halls are one
    # connected level instead of sealed boxes. The top row opens south and east
    # or west, the bottom row north, and nothing opens onto the level's rim.
    WorldSpec("Halls of the Dead", "a2-halls-of-the-dead", 2,
              ds1("act2/tomb", "tombse", "tombsw",
                  "tombnse", "tombnsw",
                  "tombntheme", "tombn"), 2, 3,
              wall_footprint=True, walkable_room_frame=True,
              # The stairs down to Level 2 at World X 542, Y 2015 (chunk 0,4).
              way_image_points=(("Halls of the Dead Level 2",
                                 2356.0, 3672.666666666667),)),
    # The Lost City is a city grid: ruined blocks and colonnades standing on
    # streets of sand, the way the real area's walled quarters are laid out.
    WorldSpec("Lost City", "a2-lost-city", 2,
              tile("act2/ruin/ruin1", "act2/ruin/ruin2", "act2/outdoors/ruin4",
                   "act2/ruin/ruin3", "act2/ruin/ruin4", "act2/ruin/ruin5",
                   "act2/ruin/ruin6", "act2/outdoors/desert2", "act2/ruin/ruin7",
                   "act2/outdoors/ruin5", "act2/ruin/ruin8", "act2/outdoors/desert4",
                   "act2/outdoors/ruin6", "act2/ruin/ruin9", "act2/ruin/ruin10",
                   "act2/outdoors/desert6", "act2/ruin/ruin1", "act2/outdoors/ruin4",
                   "act2/ruin/ruin2", "act2/outdoors/desert8", "act2/ruin/ruin3",
                   "act2/ruin/ruin4", "act2/outdoors/desert9", "act2/ruin/ruin5",
                   "act2/ruin/ruin6", "act2/ruin/ruin7", "act2/outdoors/desert10",
                   "act2/ruin/ruin8", "act2/ruin/ruin9", "act2/outdoors/desert1",
                   "act2/ruin/ruin10", "act2/outdoors/desert2", "act2/ruin/ruin1",
                   "act2/ruin/ruin2", "act2/outdoors/desert3", "act2/ruin/ruin3"), 6, 6,
              seed_cliff_collision=True, blend_shadows=True),
    # The Valley of Snakes is the temple approach: cliff walls, a sand floor and
    # the temple plateau stamped in the middle of the valley.
    WorldSpec("Valley of Snakes", "a2-valley-of-snakes", 2,
              ds1("act2/outdoors", "edge1", "edge5", "edge9", "edge2", "edge6",
                  "edge10", "burm1", "desert2", "burm2", "edge3",
                  "edge11", "desert7", "desert4", "desert9", "edge7",
                  "edge12", "burm3", "desert5", "burm4", "edge8",
                  "edge4", "edge6", "edge12", "edge1", "edge5"), 5, 5,
              overlays=(("global/tiles/act2/outdoors/viper1.ds1", 1, 1),),
              seed_cliff_collision=True, blend_shadows=True),
    # A tomb preset's letter names the sides its corridor opens on, and every
    # corridor runs the four cells to the chunk edge, so the rooms join where
    # the letters meet: south and east over north and west, and north only
    # along the bottom.  Two rows of two junction rooms over a pair of north
    # rooms is one connected level whose doorways all face each other - no
    # doorway opens onto the level's rim, and nothing has to be paved over
    # between the rooms.  Stepped by their own size instead (the trap this
    # level fell into), every room is a sealed box in a black moat: the hero
    # drops in at the spawn and the rest of the temple is unreachable.
    #
    # The Tainted Sun altar preset (Serpent1.ds1) is not used: its own top row
    # is blank, so its single north corridor stops a cell short of the room
    # above, and its doorway arch is drawn as a wall cell that the collision
    # mask blocks - it cannot be joined to any neighbour in this grid.
    WorldSpec("Claw Viper Temple", "a2-claw-viper-temple", 2,
              ds1("act2/tomb", "tombse", "tombsw",
                  "tombnse", "tombnsw",
                  "tombntheme", "tombn"), 2, 3,
              wall_footprint=True),
    # The Sanctuary is the game's own four-wing cross: a central junction room
    # with four three-room loop wings, each ending on its own platform.  The
    # wing rooms are the real Arcane presets at the game's 12-cell stride, in
    # the order seed 1337 lays them; the south platform is the Summoner's room
    # (summn.ds1), and the other three ends are the empty platforms.  The real
    # 15x15 room field is too wide for one browser canvas, so the wings keep the
    # same loop structure and presets at three rooms from the centre, which is
    # a 7x7 grid and a 13600x7056 ground sheet.
    # The Sanctuary is imported from the game's own seed 1337 room field:
    # all 61 Arcane presets in their real cross-shaped four-wing layout, with
    # the Summoner's platform (summn.ds1) at the south end where the seed puts
    # it.  The full field is 180x180 cells; write_arcane_sanctuary_world draws
    # it at half the game's tile scale so the ground sheet stays under the
    # browser canvas limit while keeping the whole real map and its rooms.
    WorldSpec("Arcane Sanctuary", "a2-arcane-sanctuary", 2, (), 1, 1,
              seed_area="Arcane Sanctuary", walkable_room_frame=True),
    # The Canyon of the Magi is the valley of the seven tombs: desert country
    # walled by the canyon's mesa edges, with the tomb entrances cut into it.
    WorldSpec("Canyon of the Magi", "a2-canyon-of-the-magi", 2,
              ds1("act2/outdoors", "edge9", "edge10", "edge11", "edge12", "edge3", "edge5",
                  "edge1", "oasis3", "burm1", "burm7", "bone1", "edge6",
                  "burm3", "bone1", "bone2", "burm4", "burm5", "bone2",
                  "desert6", "oasis1", "oasis4", "head1", "bone1", "burm6",
                  "edge7", "oasis3", "burm2", "burm6", "oasis2", "edge4",
                  "edge8", "edge2", "burm4", "desert10", "burm7", "edge3"), 6, 6,
              seed_cliff_collision=True),
    # The Seven Tombs are the seed's seven real tomb layouts.  Tomb2 is the
    # true Tal Rasha's Tomb (its own Talrasha chamber with the Orifice), Tomb1
    # is Ancient Kaa's tomb, and Tomb3-7 are the five ordinary false tombs.
    WorldSpec("Tal Rasha's Tomb", "a2-tal-rashas-tomb", 2, (), 1, 1,
              step=8, seed_area="Tal Rasha's Tomb", walkable_room_frame=True),
    *(
        WorldSpec(area, slug, 2, (), 1, 1, step=8,
                  seed_area=area, walkable_room_frame=True)
        for area, slug in (
            ("Tal Rasha's Tomb (Kaa)", "a2-tal-rashas-tomb-kaa"),
            ("Tal Rasha's Tomb (False 1)", "a2-tal-rashas-tomb-false-1"),
            ("Tal Rasha's Tomb (False 2)", "a2-tal-rashas-tomb-false-2"),
            ("Tal Rasha's Tomb (False 3)", "a2-tal-rashas-tomb-false-3"),
            ("Tal Rasha's Tomb (False 4)", "a2-tal-rashas-tomb-false-4"),
            ("Tal Rasha's Tomb (False 5)", "a2-tal-rashas-tomb-false-5"),
        )
    ),
    # The rest of Act II's dungeons, built from the game's own rooms for seed
    # 1337 exactly as Act I's maps are: every room is its DS1 at the cell the
    # generator put it, the map walks on the game's own collision grid, and its
    # ways are the joins the game made.
    *(
        WorldSpec(area, slug, 2, (), 1, 1, step=8,
                  trim_unreachable_floor=area.startswith("Maggot Lair"),
                  walkable_room_frame=True)
        for area, slug in (
            ("Harem Level 2", "a2-harem-level-2"),
            ("Stony Tomb Level 1", "a2-stony-tomb-level-1"),
            ("Stony Tomb Level 2", "a2-stony-tomb-level-2"),
            ("Halls of the Dead Level 2", "a2-halls-of-the-dead-level-2"),
            ("Halls of the Dead Level 3", "a2-halls-of-the-dead-level-3"),
            ("Claw Viper Temple Level 2", "a2-claw-viper-temple-level-2"),
            ("Maggot Lair Level 2", "a2-maggot-lair-level-2"),
            ("Maggot Lair Level 3", "a2-maggot-lair-level-3"),
            ("Ancient Tunnels", "a2-ancient-tunnels"),
            ("Tal Rasha's Chamber", "a2-tal-rashas-chamber"),
        )
    ),
)

# Act III: the jungle quarters are 33-cell presets, so each jungle area is the
# four quarters of its own set (66x66 tiles); Kurast's city chunks are 17-cell
# rooms laid out 3x3, Travincal is one authored square, and the Durance repeats
# its four-way junction room like the other 13-cell dungeons.
#
# Every jungle quarter bakes its landmark into the preset: a spider nest, a
# marsh bridge or a pygmy pit.  The base four repeat that landmark four times.
# The alternate variant at each corner keeps the seam layout but changes the
# clearing, its props and the landmark's pose.  One S-shaped road joins the
# clearings and flows north, so each area is walked as a winding forest and not
# as four stamped rooms with two straight roads.
JUNGLE_WALK_ROUTE = ((0.56, 0.90), (0.28, 0.66), (0.72, 0.34), (0.70, 0.10))
# The water family in the Act III city tileset: frames 0-12 are all open water.
ACT3_WATER_BED_TILES = tuple((29, sub) for sub in range(13))
# The dark flat water in the jungle preset renders in this colour after the
# map's gamma pass.  Bridges are painted over it with their own wood tiles, so
# a colour mask blocks the water and leaves every crossing dry.
ACT3_JUNGLE_WATER = (21, 13, 8)
JUNGLE_BORDER_TILE = "global/tiles/act3/jungle/border8.ds1"
def jungle_border_overlays(skip: tuple[tuple[int, int], ...] = ()) -> tuple[tuple[str, int, int], ...]:
    """Tree border chunks along the two long edges, with openings for exits."""
    return tuple(
        (JUNGLE_BORDER_TILE, column, row)
        for column in (0, 56) for row in range(0, 192, 8)
        if (column, row) not in skip
    )
ACT3_WORLDS: tuple[WorldSpec, ...] = (
    # Kurast Docks is the town map itself: the authored 65x49 dock preset, its
    # shacks, market, quays and the boat lying over open water.  The sea is a
    # backdrop because the preset leaves it transparent, and it blocks movement.
    # The sea keeps the map's own water: the preset's water is what D2 draws,
    # and a fill over it covered the harbour in a flat blue sheet.  The mask still
    # comes back from the preset's flat water tile, so the sea stays impassable.
    WorldSpec("Kurast Docks", "a3-kurast-docks", 3,
              ("global/tiles/act3/docktown/docktown3.ds1",), 1, 1,
              backdrop=(26, 58, 66), backdrop_from=(8, 4, 4),
              paint_sea=False,
              # The docktown preset bakes its thatched canopies into ordinary
              # wall tiles.  Treat the thatch-heavy sprites as roofs, join roof
              # strips across small gaps, and drop tiny clusters of furniture.
              thatch_roof_share=0.24, roof_merge_distance=2, roof_min_cells=3),
    # The three jungle fields use the seed 1337 room plan exactly: every room
    # is its own DS1 at the cell the game placed it, and every exit comes from
    # the real open road crossing on the shared border.  Their collision is the
    # game's own fifth-tile grid, so the tree maze and its doorways match the
    # map art and no invisible wall stands where the art shows open ground.
    WorldSpec("Spider Forest", "a3-spider-forest", 3, (), 0, 0,
              seed_area="Spider Forest",
              # The seed rooms leave the two long map edges bare of trees.  Lay
              # the jungle border chunk along both edges so the forest closes
              # at the edge of the map, as it does in the game.
              seed_overlays=jungle_border_overlays(),
              # The Kurast Docks bridge lands on the stone crossing at
              # (3250, 8290).  Its ground runs open past the crossing and across
              # the field, while the seed grid fences that corner off; cut the
              # lane the hero walks there and pin the way marker to the landing.
              way_image_points=(("Kurast Docks", 3250, 8290),),
              spurs=((3250, 8290, 3620, 8060),
                     (3620, 8060, 4250, 7380),
                     (3620, 8060, 4350, 8140))),
    WorldSpec("Great Marsh", "a3-great-marsh", 3, (), 0, 0,
              seed_area="Great Marsh", pave_blank_floor=True,
              # Leave the opening for the Flayer Jungle ramp on the left edge.
              seed_overlays=jungle_border_overlays(skip=((0, 104), (0, 112)))),
    WorldSpec("Flayer Jungle", "a3-flayer-jungle", 3, (), 0, 0,
              seed_area="Flayer Jungle", pave_blank_floor=True,
              # Center the Gidbinn decoy object on the circular root spot at
              # cell (38, 72); the DS1 puts its object at (37.4, 72.4).
              object_points=((38.4, 72.4, 12640.0, 4696.0),),
              # Flayer Dungeon Level 1 entrance at world X 1744, Y -1056
              # (chunk 2,-3 when the Flayer Jungle map is anchored at the origin).
              way_image_points=(("Flayer Dungeon Level 1", 13813.333333333334, 5306.666666666667),),
              # Leave the opening for the Great Marsh ramp on the right edge.
              seed_overlays=jungle_border_overlays(skip=((56, 168), (56, 176)))),
    # The five Kurast surface areas use the seed's own room plans: the slum and
    # city border rooms paint the tree lines beside the jungle and Lower
    # Kurast, and the river-bed cells paint the moats around the city quarters
    # and Travincal.  Bridges stay dry because they use their own floor tiles.
    WorldSpec("Lower Kurast", "a3-lower-kurast", 3,
              ds1("act3/kurast", "slums16x16_0", "slums16x16_1", "slums16x16_2",
                  "slums16x16_2", "slums16x16_0", "slums16x16_1",
                  "slums16x16_1", "slums16x16_2", "slums16x16_0"), 3, 3,
              water_bed_tiles=ACT3_WATER_BED_TILES,
              paint_region_water=False),
    WorldSpec("Kurast Bazaar", "a3-kurast-bazaar", 3,
              ds1("act3/kurast", "metro16x16_0", "metro16x16_1", "metro16x16_2",
                  "metro16x16_3",
                  "metro16x16_4", "metro16x16_5", "metro16x16_6", "metro16x16_0",
                  "metro16x16_1", "metro16x16_2", "metro16x16_3", "metro16x16_4",
                  "metro16x16_5", "metro16x16_6", "metro16x16_0", "metro16x16_1",
                  "metro16x16_2", "metro16x16_3", "metro16x16_4", "metro16x16_5"),
              4, 5,
              wall_footprint=True,
              water_bed_tiles=ACT3_WATER_BED_TILES,
              paint_region_water=False,
              # The Bazaar seed places the flat-roofed BurbsTemple2 room at
              # Ruined Temple.  Swap it for the stepped MetroTemple3 ziggurat so
              # the city's temples read as stepped towers, not plain boxes.
              seed_room_replacements=(("global/tiles/act3/kurast/burbstemple2.ds1",
                                       "global/tiles/act3/kurast/metrotemple3.ds1"),)),
    WorldSpec("Upper Kurast", "a3-upper-kurast", 3,
              ds1("act3/kurast", "burbs16x16_0", "burbs16x16_1", "burbs16x16_2",
                  "burbs16x16_3", "burbstemple2", "burbs16x16_0",
                  "burbs16x16_1", "burbs16x16_3", "burbs16x16_2"), 3, 3,
              water_bed_tiles=ACT3_WATER_BED_TILES,
              paint_region_water=False),
    WorldSpec("Kurast Causeway", "a3-kurast-causeway", 3,
              ds1("act3/kurast", "metro16x16_4", "metro16x16_5", "metro16x16_6",
                  "metro16x16_1", "metrogaten", "metro16x16_2",
                  "metro16x16_3", "metro16x16_0", "metro16x16_5"), 3, 3,
              # The seed's Causeway is one 48x16 bridge preset straddling the
              # bay.  Its flat river-bed ground becomes open water, leaving the
              # stone span and both temples dry.
              water_bed_tiles=ACT3_WATER_BED_TILES,
              paint_region_water=False),
    WorldSpec("Travincal", "a3-travincal", 3,
              ds1("act3/travincal", "travs"), 1, 1,
              seed_area="Travincal",
              water_bed_tiles=ACT3_WATER_BED_TILES,
              paint_region_water=False,
              # The seed's own Durance stair object stands at cell (31, 17);
              # its join midpoint lands 480px left on the temple roof.
              ways=(("Durance of Hate Level 1", 0, 0, 31, 17),)),
    # The Durance is one long hall in the game, not a square of rooms: its rooms
    # open on all four sides and are laid end to end here, on the level's own
    # 12-cell grid so the doorways share a cell and the hall is one walk.
    # Act III's caves, temples and the Durance, built from the game's own rooms
    # for seed 1337 exactly as Act I's fields are: every room is its DS1 at the
    # cell the generator put it, and the map's ways are the joins it made.
    *(
        WorldSpec(area, slug, 3, (), 1, 1, step=8, walkable_room_frame=True)
        for area, slug in (
            ("Arachnid Lair", "a3-arachnid-lair"),
            ("Spider Cavern", "a3-spider-cavern"),
            ("Swampy Pit Level 1", "a3-swampy-pit-level-1"),
            ("Swampy Pit Level 2", "a3-swampy-pit-level-2"),
            ("Swampy Pit Level 3", "a3-swampy-pit-level-3"),
        )
    ),
    WorldSpec("Flayer Dungeon Level 1", "a3-flayer-dungeon-level-1", 3, (), 1, 1,
              step=8, walkable_room_frame=True,
              # Flayer Dungeon Level 2 stairs at world X -381, Y 1378
              # (chunk -1,2 when the dungeon map is anchored at the origin).
              way_image_points=(("Flayer Dungeon Level 2", 854.6666666666667, 2072.6666666666665),)),
    WorldSpec("Flayer Dungeon Level 2", "a3-flayer-dungeon-level-2", 3, (), 1, 1,
              step=8, walkable_room_frame=True,
              # Flayer Dungeon Level 1 stairs at world X -488, Y 906
              # (chunk -1,1 when the dungeon map is anchored at the origin).
              # Flayer Dungeon Level 3 stairs at world X 453, Y -662
              # (chunk 0,-2 at the same placement).
              way_image_points=(
                  ("Flayer Dungeon Level 1", 1341.3333333333333, 1686.6666666666667),
                  ("Flayer Dungeon Level 3", 4686.666666666667, 1268.6666666666667),
              )),
    *(
        WorldSpec(area, slug, 3, (), 1, 1, step=8, walkable_room_frame=True)
        for area, slug in (
            ("Flayer Dungeon Level 3", "a3-flayer-dungeon-level-3"),
            ("Ruined Temple", "a3-ruined-temple"),
            ("Disused Fane", "a3-disused-fane"),
            ("Forgotten Reliquary", "a3-forgotten-reliquary"),
            ("Forgotten Temple", "a3-forgotten-temple"),
            ("Kurast Sewers Level 1", "a3-sewers-level-1"),
            ("Kurast Sewers Level 2", "a3-sewers-level-2"),
            ("Ruined Fane", "a3-ruined-fane"),
            ("Disused Reliquary", "a3-disused-reliquary"),
            ("Durance of Hate Level 1", "a3-durance-of-hate-level-1"),
            ("Durance of Hate Level 2", "a3-durance-of-hate-level-2"),
            ("Durance of Hate Level 3", "a3-durance-of-hate-level-3"),
        )
    ),
    WorldSpec("Durance of Hate", "a3-durance-of-hate", 3,
              ds1("act3/travincal", "mephnsew", "mephnsew2", "mephnsew",
                  "mephnsewtheme", "mephnsew", "mephnsew2"), 1, 6, step=12,
              walk_route=((0.06, 0.88), (0.91, 0.12))),
)

# Act IV: the steppes and city are 17-cell mesa chunks laid out 3x3; the River of
# Flame and the Chaos Sanctuary are single 25-cell set pieces (the lava river and
# the pentagram), whose quarters are complete scenes and so cannot be joined.
# Each mesa set has five distinct quarters, so the areas rotate them rather than
# repeating one piece.
ACT4_WORLDS: tuple[WorldSpec, ...] = (
    # The Pandemonium Fortress is the town preset itself: the courtyard, the
    # cathedral, the stairs down to the lava rock it stands on.
    WorldSpec("Pandemonium Fortress", "a4-pandemonium-fortress", 4,
              ("global/tiles/act4/fort/fortress.ds1",), 1, 1),
    # levels.txt gives the steppes an 80x64 field: five 16-cell blocks across
    # and four down.  Diablo II fills that field from the Outer mesa set's 24,
    # 16 and 8-cell pieces on an 8-cell block grid, and rolls the arrangement
    # again every game.  This is one fixed laying of the same pieces at the
    # game's own size, with the set's broken cliff strips along the east edge.
    # Stamping at cell offsets (not chunk steps) lets the three piece sizes
    # share their boundary cells the way the level generator lays them.
    WorldSpec("Outer Steppes", "a4-outer-steppes", 4,
              ("global/tiles/act4/mesa/outer24x24_0.ds1",), 1, 1,
              attachments=(
                  ("global/tiles/act4/mesa/outer24x24_1.ds1", 24, 0),
                  ("global/tiles/act4/mesa/outer24x24_2.ds1", 48, 0),
                  ("global/tiles/act4/mesa/outer08x16_0.ds1", 72, 0),
                  ("global/tiles/act4/mesa/outer08x08_0.ds1", 72, 16),
                  ("global/tiles/act4/mesa/outer24x24_3.ds1", 0, 24),
                  ("global/tiles/act4/mesa/outer24x24_4.ds1", 24, 24),
                  ("global/tiles/act4/mesa/outer24x24_0.ds1", 48, 24),
                  ("global/tiles/act4/mesa/outer08x16_1.ds1", 72, 24),
                  ("global/tiles/act4/mesa/outer08x08_1.ds1", 72, 40),
                  ("global/tiles/act4/mesa/outer16x16_0.ds1", 0, 48),
                  ("global/tiles/act4/mesa/outer16x16_1.ds1", 16, 48),
                  ("global/tiles/act4/mesa/outer16x16_2.ds1", 32, 48),
                  ("global/tiles/act4/mesa/outer16x16_3.ds1", 48, 48),
                  ("global/tiles/act4/mesa/outer16x16_4.ds1", 64, 48)),
              # The plateaus' rim art is a low broken wall with gaps, not a solid
              # fence: build the mask from the drawn wall pixels so the seams
              # stay open where the game leaves a gap, and the field is one walk.
              wall_footprint=True),
    # levels.txt gives the Plains a 64x80 field: four 16-cell blocks across and
    # five down. Diablo II fills that field from the Mid mesa set's 24, 16 and
    # 8-cell pieces, and rolls the arrangement again every game. This is one
    # fixed laying of the same pieces at the game's own size, with the set's
    # small broken pieces along the south edge. Stamping at cell offsets (not
    # chunk steps) lets the three piece sizes share their boundary cells the
    # way the level generator lays them.
    WorldSpec("Plains of Despair", "a4-plains-of-despair", 4,
              ("global/tiles/act4/mesa/mid24x24_0.ds1",), 1, 1,
              attachments=(
                  ("global/tiles/act4/mesa/mid24x24_1.ds1", 24, 0),
                  ("global/tiles/act4/mesa/mid16x16_0.ds1", 48, 0),
                  ("global/tiles/act4/mesa/mid16x08_0.ds1", 48, 16),
                  ("global/tiles/act4/mesa/mid24x24_2.ds1", 0, 24),
                  ("global/tiles/act4/mesa/mid24x24_3.ds1", 24, 24),
                  ("global/tiles/act4/mesa/mid16x16_1.ds1", 48, 24),
                  ("global/tiles/act4/mesa/mid16x08_1.ds1", 48, 40),
                  ("global/tiles/act4/mesa/mid24x24_4.ds1", 0, 48),
                  ("global/tiles/act4/mesa/mid24x24_0.ds1", 24, 48),
                  ("global/tiles/act4/mesa/mid16x16_2.ds1", 48, 48),
                  ("global/tiles/act4/mesa/mid16x08_2.ds1", 48, 64),
                  ("global/tiles/act4/mesa/mid08x08_0.ds1", 0, 72),
                  ("global/tiles/act4/mesa/mid08x08_1.ds1", 8, 72),
                  ("global/tiles/act4/mesa/mid08x08_2.ds1", 16, 72),
                  ("global/tiles/act4/mesa/mid08x08_3.ds1", 24, 72),
                  ("global/tiles/act4/mesa/mid08x08_4.ds1", 32, 72),
                  ("global/tiles/act4/mesa/mid08x08_0.ds1", 40, 72),
                  ("global/tiles/act4/mesa/mid08x08_1.ds1", 48, 72),
                  ("global/tiles/act4/mesa/mid08x08_2.ds1", 56, 72)),
              # The plateaus' rim art is a low broken wall with gaps, not a solid
              # fence: build the mask from the drawn wall pixels so the seams
              # stay open where the game leaves a gap, and the plain is one walk.
              wall_footprint=True),
    # levels.txt gives the city an 80x64 field: five 16-cell blocks across and
    # four down. Diablo II fills that field from the Chaos mesa set's 24, 16 and
    # 8-cell pieces, and rolls the arrangement again every game. This is one
    # fixed laying of the same pieces at the game's own size, with the ruined
    # compounds sharing their boundary cells the way the level generator lays
    # them.
    WorldSpec("City of the Damned", "a4-city-of-the-damned", 4,
              ("global/tiles/act4/mesa/chaos24x24_0.ds1",), 1, 1,
              attachments=(
                  ("global/tiles/act4/mesa/chaos16x16_0.ds1", 24, 0),
                  ("global/tiles/act4/mesa/chaos16x08_0.ds1", 24, 16),
                  ("global/tiles/act4/mesa/chaos24x24_1.ds1", 40, 0),
                  ("global/tiles/act4/mesa/chaos16x16_1.ds1", 64, 0),
                  ("global/tiles/act4/mesa/chaos16x08_1.ds1", 64, 16),
                  ("global/tiles/act4/mesa/chaos16x16_2.ds1", 0, 24),
                  ("global/tiles/act4/mesa/chaos16x08_2.ds1", 0, 40),
                  ("global/tiles/act4/mesa/chaos24x24_2.ds1", 16, 24),
                  ("global/tiles/act4/mesa/chaos24x24_3.ds1", 40, 24),
                  ("global/tiles/act4/mesa/chaos16x16_3.ds1", 64, 24),
                  ("global/tiles/act4/mesa/chaos16x08_3.ds1", 64, 40),
                  ("global/tiles/act4/mesa/chaos16x16_0.ds1", 0, 48),
                  ("global/tiles/act4/mesa/chaos16x16_1.ds1", 16, 48),
                  ("global/tiles/act4/mesa/chaos16x16_2.ds1", 32, 48),
                  ("global/tiles/act4/mesa/chaos16x16_3.ds1", 48, 48),
                  ("global/tiles/act4/mesa/chaos16x16_0.ds1", 64, 48)),
              # The ruined compounds' rim art is a low broken wall with gaps, not
              # a solid fence: build the mask from the drawn wall pixels so the
              # seams stay open where the game leaves a gap, and the city is one
              # walk.
              wall_footprint=True),
    # levels.txt gives the river a 200x200 field, and its own lava generator
    # fills it from the 24x24 Lava set: basalt islands joined by bridges over a
    # lava sea, with the entry from the city at one end and the Hellforge at the
    # other. The renderer holds the ground as one texture, so this is the largest
    # 24-cell grid that fits: 4x4 pieces (97x97 cells). The original 200x200
    # field is 8x8 pieces and would need a 31040x16032 texture. The pieces and
    # their seams are the game's own: the entry, a bend and the forge pair, with
    # pure lava everywhere else.
    WorldSpec("River of Flame", "a4-river-of-flame", 4,
              tuple(ds1("act4/lava", {
                  1: "entry1", 5: "lavanw", 4: "lavase",
                  8: "forgew", 12: "forgee",
              }.get(index, "lavax"))[0] for index in range(16)),
              4, 4, step=24,
              # The islands' rock rims are low broken walls with gaps: build the
              # mask from the drawn wall pixels so the bridge seams stay open.
              wall_footprint=True),
    # levels.txt gives the sanctuary a 120x120 field: a 5x5 grid of 24-cell
    # pieces with the pentagram heart in the middle, the four wings around it
    # and the entry from the river at the south. The renderer holds one ground
    # texture, so this is the largest plus that fits: the same heart, wings and
    # entry on a 4x4 grid (97x97 cells), with lava in the corners. The original
    # 120x120 field would need a 19520-pixel-wide texture.
    WorldSpec("Chaos Sanctuary", "a4-chaos-sanctuary", 4,
              tuple({
                  5: ds1("act4/diab", "heart")[0],
                  1: ds1("act4/diab", "wingn1")[0],
                  6: ds1("act4/diab", "winge1")[0],
                  9: ds1("act4/diab", "wings1")[0],
                  4: ds1("act4/diab", "wingw1")[0],
                  13: ds1("act4/diab", "entry1")[0],
              }.get(index, ds1("act4/lava", "lavax")[0]) for index in range(16)),
              4, 4, step=24,
              # The cathedral's walls are solid, but the doorways between the
              # heart and the wings are gaps in the art: build the mask from the
              # drawn wall pixels so those gaps stay open.
              wall_footprint=True),
)

# Act V: the snowfield areas are the siege set's 9-cell ground pieces laid out
# 5x5 (its 17-cell border chunks are cliff faces that leave a level 15% floor and
# split it into islands when more than a quad is used); the ice caves are their
# 17-cell passages 3x3, rotating the three passage dressings; and the Summit is a
# single authored preset.  Nihlathak's temple and the Halls of Vaught use the
# siege prison yards instead of Baal's lair: those quarters are 89% floor in one
# connected piece.  The Keep and the Throne use Baal's lair's four-way rooms.
CAVE_DIRECTIONS = {"n": "N", "s": "S", "e": "E", "w": "W"}
#: Presets that carry a stairs, a cave mouth or a monster slot instead of a plain
#: room: they are named after the nearest side too, so a side parser would file
#: them as corridors and break a grid on them.
CAVE_SPECIAL = (
    "ahead", "back", "down", "up", "dreh", "test", "theme", "warp", "prev",
    "next", "cath", "forge", "way", "exit", "portal", "bonebreak", "consol",
    "rakanishu", "crow", "spec", "countess", "ent", "queen",
)


def cave_openings(stem: str, prefix: str) -> frozenset[str]:
    """Read the directional room mask before a preset's special-room suffix."""
    tail = stem[len(prefix):].lower()
    markers = ("warpprev", "warpnext", "warpcath", "bonebreak", "rakanishu",
               "countess", "portal", "consol", "forge", "theme", "ahead",
               "back", "down", "next", "prev", "cath", "crow", "spec",
               "exit", "test", "dreh", "way", "warp", "up")
    cuts = [tail.find(marker) for marker in markers if marker in tail]
    if cuts:
        tail = tail[:min(cuts)]
    sides = set()
    for char in tail:
        if char not in CAVE_DIRECTIONS:
            break
        sides.add(CAVE_DIRECTIONS[char])
    return frozenset(sides)


def scatter(names: tuple[str, ...], columns: int, rows: int, seed: int) -> tuple[str, ...]:
    """Spread presets over the grid, never repeating one beside another.

    The siege wilderness has thirty-two 9x9 chunks; a six-by-six field uses each
    of them once and only repeats one when both its left and upper neighbour
    already use it, so no two neighbouring squares show the same farm.
    """
    pool = list(names)
    random.Random(seed).shuffle(pool)
    order = {name: index for index, name in enumerate(pool)}
    used = {name: 0 for name in pool}
    grid: list[str] = []
    for index in range(columns * rows):
        column, row = index % columns, index // columns
        blocked = set()
        if column:
            blocked.add(grid[index - 1])
        if row:
            blocked.add(grid[index - columns])
        options = [name for name in pool if name not in blocked]
        name = min(options, key=lambda candidate: (used[candidate], order[candidate]))
        used[name] += 1
        grid.append(name)
    return tuple(grid)


def cave_chunks(source: Path, folder: str, prefix: str, columns: int, rows: int,
                seed: int, exit_tags: tuple[str, ...] = (),
                return_terminals: bool = False):
    """Lay out a cave or keep whose rooms all join.

    The extracted cave and Worldstone presets are named after the sides they
    leave open - ``icensew03`` opens north, south, east and west - so a random
    spanning tree over the chunk grid tells every cell exactly which piece it
    needs, and each room opens straight into the room beside it instead of
    repeating one corner preset into a lattice.
    """
    table: dict[frozenset[str], list[str]] = {}
    for path in sorted((source / "global" / "tiles" / folder).glob("*.ds1")):
        stem = path.stem
        if not stem.startswith(prefix) or any(word in stem for word in CAVE_SPECIAL):
            continue
        sides = cave_openings(stem, prefix)
        if sides:
            table.setdefault(sides, []).append(stem)
    rng = random.Random(seed)
    opposite = {"N": "S", "S": "N", "E": "W", "W": "E"}
    steps = {"N": (0, -1), "S": (0, 1), "E": (1, 0), "W": (-1, 0)}
    sides = {(column, row): set() for column in range(columns) for row in range(rows)}
    cells = list(sides)
    start = cells[rng.randrange(len(cells))]
    seen = {start}
    stack = [start]
    while stack:
        cell = stack[-1]
        options = []
        for side, (dx, dy) in steps.items():
            neighbour = (cell[0] + dx, cell[1] + dy)
            if neighbour in sides and neighbour not in seen:
                options.append((side, neighbour))
        if not options:
            stack.pop()
            continue
        side, neighbour = rng.choice(options)
        sides[cell].add(side)
        sides[neighbour].add(opposite[side])
        seen.add(neighbour)
        stack.append(neighbour)
    terminals: dict[tuple[int, int], str] = {}
    terminal_locations: dict[str, tuple[int, int]] = {}
    rng.shuffle(cells)
    for tag in exit_tags:
        options_by_cell = []
        for cell in cells:
            if cell in terminals:
                continue
            openings = frozenset(sides[cell])
            choices = [path for path in sorted((source / "global" / "tiles" / folder).glob("*.ds1"))
                       if path.stem.startswith(prefix)
                       and tag in path.stem.lower()
                       and cave_openings(path.stem, prefix) == openings]
            if choices:
                distance = min((abs(cell[0] - chosen[0]) + abs(cell[1] - chosen[1])
                                for chosen in terminals), default=0)
                options_by_cell.append((distance, rng.random(), cell, choices))
        if not options_by_cell:
            raise SystemExit(f"{folder} has no {tag} transition room for {prefix} openings")
        _, _, cell, choices = max(options_by_cell, key=lambda option: (option[0], option[1]))
        terminals[cell] = rng.choice(choices).relative_to(source).as_posix()
        terminal_locations[tag] = cell
    chunks: list[str] = []
    for row in range(rows):
        for column in range(columns):
            terminal = terminals.get((column, row))
            if terminal:
                chunks.append(terminal)
                continue
            want = frozenset(sides[(column, row)])
            choices = table.get(want)
            if not choices:
                raise SystemExit(f"{folder} has no preset opening exactly {sorted(want)}")
            chunks.append(
                f"global/tiles/{folder}/{rng.choice(choices)}.ds1"
            )
    if return_terminals:
        return tuple(chunks), terminal_locations
    return tuple(chunks)


#: The Act V siege wilderness presets, split the way the presets themselves are
#: painted: the landmarks and frozen lakes are snow-covered (half to three
#: quarters of each chunk is snow), while the farms and cliff faces are bare
#: ground.  Mixing the two makes a white-and-brown chequerboard, so each field
#: takes one family.
SIEGE_SNOW = (
    "landmark1", "landmark1a", "landmark2", "landmark2a", "landmark3", "landmark4",
    "landmark5", "lake1", "lake2", "lake3", "lake4", "lake5", "lake6", "lake7", "lake8",
)
SIEGE_BARE = (
    "cliff2", "cliff3", "cliff3a", "cliff6", "cliff10",
    "farm1", "farm1a", "farm2", "farm2a", "farm3", "farm3a", "farm4", "farm4a",
    "farm5", "farm5a", "farm6", "farm6a",
)


def siege_grid(names: tuple[str, ...], seed: int) -> tuple[str, ...]:
    return ds1("expansion/siege", *scatter(names, 4, 4, seed))


ACT5_WORLDS: tuple[WorldSpec, ...] = (
    # Harrogath is the walled town preset itself, gate and all.
    WorldSpec("Harrogath", "a5-harrogath", 5,
              ds1("expansion/town", "townwest"), 1, 1),
    # The Bloody Foothills are the authored siege of Harrogath: the town wall,
    # the barricades, the catapult camps and the road down the mountainside.
    WorldSpec("Bloody Foothills", "a5-bloody-foothills", 5,
              ds1("expansion/siege", "townsiege"), 1, 1),
    # The highlands, the plateau and the tundra are the siege wilderness: every
    # farm, frozen lake, cliff face and landmark preset once per field.
    WorldSpec("Frigid Highlands", "a5-frigid-highlands", 5,
              siege_grid(SIEGE_SNOW, 3), 4, 4),
    WorldSpec("Arreat Plateau", "a5-arreat-plateau", 5,
              siege_grid(SIEGE_SNOW, 8), 4, 4),
    WorldSpec("Frozen Tundra", "a5-frozen-tundra", 5,
              siege_grid(SIEGE_SNOW, 19), 4, 4),
    # The ice caves are laid as joined passages: each room opens onto the next.
    WorldSpec("Crystalline Passage", "a5-crystalline-passage", 5,
              cave_chunks(DEFAULT_SOURCE, "expansion/icecave", "ice", 4, 4, 11), 4, 4),
    # The Frozen River is its own authored map: the river, its icy banks and the
    # bridges across it are painted into the preset.  Its water is flat art, so
    # the art colour is what makes the river impassable away from the bridges.
    WorldSpec("Frozen River", "a5-frozen-river", 5,
              ds1("expansion/icecave", "riverice01"), 1, 1, water=(40, 52, 52)),
    # Nihlathak's temple door under the ice cliff, and the hall below it.
    WorldSpec("Nihlathak's Temple", "a5-nihlathaks-temple", 5,
              ds1("expansion/wildtemple", "tempenter"), 1, 1),
    WorldSpec("Halls of Vaught", "a5-halls-of-vaught", 5,
              ds1("expansion/wildtemple", "temple01"), 1, 1),
    WorldSpec("Glacial Trail", "a5-glacial-trail", 5,
              cave_chunks(DEFAULT_SOURCE, "expansion/icecave", "ice", 4, 4, 23), 4, 4),
    WorldSpec("Ancients' Way", "a5-ancients-way", 5,
              cave_chunks(DEFAULT_SOURCE, "expansion/icecave", "ice", 5, 3, 31), 5, 3),
    WorldSpec("Arreat Summit", "a5-arreat-summit", 5,
              ds1("expansion/mountaintop", "mtntop"), 1, 1),
    # The keep is the Worldstone's own gate rooms: joined chambers, not one room
    # repeated nine times.
    WorldSpec("Worldstone Keep", "a5-worldstone-keep", 5,
              cave_chunks(DEFAULT_SOURCE, "expansion/baallair", "baal", 4, 4, 5), 4, 4),
    # Baal's throne room is its own preset.
    WorldSpec("Throne of Destruction", "a5-throne-of-destruction", 5,
              ds1("expansion/baallair", "wthrone"), 1, 1),
    # The rest of Act V's caves and halls, built from the game's own rooms for
    # seed 1337 as the other acts are: every room is its DS1 at the cell the
    # generator put it, the map walks on the game's collision grid, and its ways
    # are the joins the game made.
    *(
        WorldSpec(area, slug, 5, (), 1, 1, step=8)
        for area, slug in (
            ("Drifter Cavern", "a5-drifter-cavern"),
            ("Icy Cellar", "a5-icy-cellar"),
            ("Halls of Anguish", "a5-halls-of-anguish"),
            ("Halls of Pain", "a5-halls-of-pain"),
            ("Abaddon", "a5-abaddon"),
            ("Pit of Acheron", "a5-pit-of-acheron"),
            ("Infernal Pit", "a5-infernal-pit"),
            ("The Worldstone Chamber", "a5-worldstone-chamber"),
        )
    ),
)

ACT6_WORLDS: tuple[WorldSpec, ...] = (
    WorldSpec("Forgotten Sands", "a6-forgotten-sands", 2,
              ds1("act2/outdoors", "ruin4", "desert3", "ruin5",
                  "desert7", "ruin6", "desert1",
                  "ruin7", "desert5", "ruin4"), 3, 3),
)

WORLDS: dict[int, tuple[WorldSpec, ...]] = {
    1: ACT1_WORLDS,
    2: ACT2_WORLDS,
    3: ACT3_WORLDS,
    4: ACT4_WORLDS,
    5: ACT5_WORLDS,
    6: ACT6_WORLDS,
}


def load_palette(source: Path, act: int) -> list[tuple[int, int, int, int]]:
    return tristram.load_palette(source / "global" / "palette" / f"act{act}" / "pal.dat")


def write_campaign_ramp_torch(source: Path) -> None:
    """Export Act I's own Tiki Torch, lit, as the walk seam markers' animation.

    The object ships two states: ``totrlitnuhth.dcc``, the torch standing cold,
    and ``totrlitonhth.dcc``, the same torch with its flame burning through a
    twenty frame loop.  The markers take the lit loop, so the fire flickers at
    the foot of a ramp instead of standing there as an unlit prop.  Every frame
    of the loop shares its foot, so one cell the size of the tallest flame holds
    them all and the stand never moves while the fire grows and dies.
    """
    object_palette = tristram.load_object_palette(source, load_palette(source, 1))
    path = source / tristram.OBJECT_ART_RELATIVE / "to" / "tr" / "totrlitonhth.dcc"
    if not path.is_file():
        raise SystemExit("The D2R extraction has no lit Tiki Torch animation "
                         "(totrlitonhth.dcc)")
    animation = tristram.d2r_dcc.parse(path.read_bytes())
    if not animation["dirs"] or not animation["dirs"][0]["frames"]:
        raise SystemExit("The lit Tiki Torch animation has no frames")
    direction = animation["dirs"][0]
    frames = direction["frames"]
    images = [tristram.d2r_dcc.frame_image(bitmap, frame["width"], frame["height"],
                                           object_palette)
              for frame, bitmap in zip(frames, direction["bitmaps"])]
    left = min(frame["xmin"] for frame in frames)
    top = min(frame["ymin"] for frame in frames)
    width = max(frame["xmin"] + frame["width"] for frame in frames) - left
    height = max(frame["ymin"] + frame["height"] for frame in frames) - top
    sheet = Image.new("RGBA", (width * len(frames), height), (0, 0, 0, 0))
    for index, (frame, image) in enumerate(zip(frames, images)):
        sheet.alpha_composite(image, (index * width + frame["xmin"] - left,
                                      frame["ymin"] - top))
    RAMP_TORCH.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(RAMP_TORCH, optimize=True)
    RAMP_TORCH_TS.write_text(
        "// Generated by tools/build_d2_worlds.py. Do not edit by hand.\n"
        "// Act I's own Tiki Torch, lit (objects.txt token `to`): the flame's loop.\n\n"
        "export const D2_RAMP_TORCH_ART = {\n"
        f'  path: "assets/d2survivors/maps/worlds/{RAMP_TORCH.name}",\n'
        f"  frameWidth: {width},\n"
        f"  frameHeight: {height},\n"
        f"  frames: {len(frames)},\n"
        f"  frameSeconds: {RAMP_TORCH_FRAME_SECONDS},\n"
        "} as const;\n",
        encoding="utf-8",
    )
    print(f"ramp torch {RAMP_TORCH.name} {width}x{height} x{len(frames)} frames")


def load_chunk_tiles(source: Path, relative: str,
                     catalogue: dict[tuple[int, int, int], tristram.Tile],
                     origins: dict[tuple[int, int, int], str] | None = None
                     ) -> tristram.Scene:
    """Read one preset and register the DT1 sets it names.

    ``origins`` records which DT1 file each tile key came from, so a cell can be
    traced back to the set that painted it - the river bed tiles are told apart
    from the bank tiles that way, without guessing at their colours.
    """
    path = source / relative
    if not path.is_file():
        raise SystemExit(f"Missing DS1 chunk {relative}")
    scene = tristram.read_scene(path)
    # warp.tg1 holds solid green engine markers that share a key with real
    # scenery in another set of the same or a neighbouring preset (the Jail's
    # stairway up is stairup.tg1's (11,0,0)).  Warp tiles therefore never
    # replace real art: a real tile always takes the shared key back, and only
    # markers no real set defines are registered for the marker filter.
    for name in scene.tilesets:
        tile_path = tristram.resolve_path(source, name)
        if not tile_path and name.lower().endswith(".tg1"):
            # The presets spell their DT1 sets ".tg1"; the extraction keeps
            # them as ".dt1".
            tile_path = tristram.resolve_path(source, name[:-4] + ".dt1")
        if not tile_path:
            raise SystemExit(f"Missing tileset {name} named by {relative}")
        tile_set = tile_path.name.lower()
        is_warp = tile_set == "warp.dt1"
        for tile in tristram.read_dt1(tile_path):
            key = (tile.orientation, tile.main, tile.sub)
            existing = catalogue.get(key)
            if existing is None:
                catalogue[key] = tile
                if origins is not None:
                    origins.setdefault(key, tile_set)
            elif is_warp:
                continue
            elif origins is not None and origins.get(key) == "warp.dt1":
                # A real tile replaces the marker another preset registered
                # under the same key.
                catalogue[key] = tile
                origins[key] = tile_set
    return scene


def _tileset_stem(name: str) -> str:
    """A tile set's file name without its folder or its .dt1/.tg1 extension."""
    base = name.lower().replace("\\", "/").rsplit("/", 1)[-1]
    return base[:-4] if base.endswith((".dt1", ".tg1")) else base


def drop_tileset_cells(scene: tristram.Scene, source: Path,
                       names: tuple[str, ...],
                       tilesets: tuple[str, ...] = (),
                       spread: tuple[str, ...] = (),
                       enclosure: tuple[str, ...] = ()) -> int:
    """Blank every cell whose art comes from one of the named tile sets.

    A preset names every tile set it can use, and some of its cells paint pieces
    of a set the area does not want.  Only tiles that no other set of the same
    preset also offers are dropped, so shared art stays.

    A set named in ``spread`` is dropped only inside the area's fence, the
    cells of the sets named in ``enclosure``: the tile itself stays on the
    ground beyond the fence.  A camp's border woods are left where they dress
    the ground outside its fence, and only the trees that stand over the camp
    itself come out.  Without an enclosure the drop keeps to the cells past
    every wall the drop leaves standing.
    """
    # A DS1 names its sets as .tg1 while the spec names the .dt1 file beside
    # them, so the extension is dropped from both sides before they are matched.
    # TownN1 names river.tg1 and treegroups.tg1: matched by name alone, the
    # town's river and bridge and its border woods all survived the drop.
    wanted = {_tileset_stem(name) for name in names}
    dropped: set[tuple[int, int, int]] = set()
    spread_keys: set[tuple[int, int, int]] = set()
    enclosure_keys: set[tuple[int, int, int]] = set()
    shared: set[tuple[int, int, int]] = set()
    spread_stems = {_tileset_stem(name) for name in spread}
    enclosure_stems = {_tileset_stem(name) for name in enclosure}
    for name in tilesets or tuple(scene.tilesets):
        path = tristram.resolve_path(source, name)
        if not path and name.lower().endswith(".tg1"):
            path = tristram.resolve_path(source, name[:-4] + ".dt1")
        if not path:
            continue
        keys = {(tile.orientation, tile.main, tile.sub)
                for tile in tristram.read_dt1(path)}
        if _tileset_stem(name) in wanted:
            dropped |= keys
            if _tileset_stem(name) in spread_stems:
                spread_keys |= keys
        else:
            shared |= keys
        if _tileset_stem(name) in enclosure_stems:
            enclosure_keys |= keys
    dropped -= shared
    spread_keys -= shared
    enclosure_keys -= dropped
    if not dropped:
        return 0
    # The fence's own cells enclose the camp; without one, the area's walls the
    # drop leaves standing do, one cell out.
    bounds: tuple[int, int, int, int] | None = None
    if spread_keys:
        columns: list[int] = []
        rows: list[int] = []
        for layer in scene.layers:
            if layer.kind != "wall":
                continue
            orientations = layer.orientations or (0,) * len(layer.cells)
            for index, (cell, orientation) in enumerate(zip(layer.cells, orientations)):
                key = (orientation, (cell >> 20) & 0x3F, (cell >> 8) & 0x3F)
                if not cell or key in dropped:
                    continue
                if enclosure_keys and key not in enclosure_keys:
                    continue
                columns.append(index % scene.width)
                rows.append(index // scene.width)
        if columns:
            margin = 0 if enclosure_keys else 1
            bounds = (min(columns) - margin, min(rows) - margin,
                      max(columns) + margin, max(rows) + margin)
    removed = 0
    for layer in scene.layers:
        orientations = layer.orientations or (0,) * len(layer.cells)
        cells = []
        blanked: set[int] = set()
        for index, (cell, orientation) in enumerate(zip(layer.cells, orientations)):
            key = (orientation, (cell >> 20) & 0x3F, (cell >> 8) & 0x3F)
            if cell and key in dropped:
                if key in spread_keys and bounds is not None:
                    column = index % scene.width
                    row = index // scene.width
                    if (column < bounds[0] or column > bounds[2]
                            or row < bounds[1] or row > bounds[3]):
                        cells.append(cell)
                        continue
                cells.append(0)
                blanked.add(index)
                removed += 1
            else:
                cells.append(cell)
        layer.cells = tuple(cells)
        # The town's river held the camp's only water, and its bed is the map's
        # black edge.  Blanked, it would cut a black band through the town, so
        # every blanked floor cell takes the open ground the rest of the town
        # stands on: the floor tile that covers most of the map.
        if blanked and layer.kind == "floor":
            counts: dict[tuple[int, int], int] = {}
            for index, (cell, orientation) in enumerate(zip(layer.cells, orientations)):
                if not cell or index in blanked:
                    continue
                key = (cell, orientation)
                counts[key] = counts.get(key, 0) + 1
            if counts:
                ground = max(counts, key=lambda key: counts[key])
                # A dropped patch takes the floor that surrounds it, so a
                # garden's plants give way to its lawn instead of to the stone
                # that covers the rest of the map.  Connected patches are
                # filled as one, from the tiles along their edge.
                fills: dict[int, tuple[int, int]] = {}
                pending = set(blanked)
                while pending:
                    start = pending.pop()
                    component = [start]
                    edge = 0
                    while edge < len(component):
                        index = component[edge]
                        edge += 1
                        column = index % scene.width
                        row = index // scene.width
                        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                            nx = column + dx
                            ny = row + dy
                            if nx < 0 or ny < 0 or nx >= scene.width or ny >= scene.height:
                                continue
                            neighbour = ny * scene.width + nx
                            if neighbour in pending:
                                pending.remove(neighbour)
                                component.append(neighbour)
                    border: dict[tuple[int, int], int] = {}
                    for index in component:
                        column = index % scene.width
                        row = index // scene.width
                        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                            nx = column + dx
                            ny = row + dy
                            if nx < 0 or ny < 0 or nx >= scene.width or ny >= scene.height:
                                continue
                            neighbour = ny * scene.width + nx
                            if neighbour in blanked or not layer.cells[neighbour]:
                                continue
                            key = (layer.cells[neighbour], orientations[neighbour])
                            border[key] = border.get(key, 0) + 1
                    fill = max(border, key=lambda key: border[key]) if border else ground
                    for index in component:
                        fills[index] = fill
                filled = list(layer.cells)
                filled_orientations = list(orientations)
                for index, fill in fills.items():
                    filled[index] = fill[0]
                    filled_orientations[index] = fill[1]
                layer.cells = tuple(filled)
                if layer.orientations:
                    layer.orientations = tuple(filled_orientations)
    return removed


def dress_outside_cells(scene: tristram.Scene, source: Path,
                        regions: tuple[tuple[int, int, int, int, int, float], ...],
                        tilesets: tuple[str, ...] = ()) -> int:
    """Plant the preset's own woods and boulders on bare ground beyond its fence.

    A town preset's trees stand in one belt around the camp and the field past
    it is plain grass.  The trees come from the preset's own ``treegroups``
    cells.  The boulders are the single-cell rocks of the act's outdoor
    ``objects`` set, the same set the preset's own rocks come from.  Each
    region's free cells, (column0, row0, column1, row1), take a seeded pick of
    them at the given share of the region's cells.
    """
    owner: dict[tuple[int, int, int], str] = {}
    for name in tilesets or tuple(scene.tilesets):
        path = tristram.resolve_path(source, name)
        if not path:
            continue
        stem = _tileset_stem(name)
        for tile in tristram.read_dt1(path):
            owner.setdefault((tile.orientation, tile.main, tile.sub), stem)
    layer_index = -1
    sources: list[tuple[int, int]] = []
    for index, layer in enumerate(scene.layers):
        if layer.kind != "wall":
            continue
        orientations = layer.orientations or (0,) * len(layer.cells)
        found: list[tuple[int, int]] = []
        for cell, orientation in zip(layer.cells, orientations):
            if not cell or not (cell & 0xFF):
                continue
            key = (orientation, (cell >> 20) & 0x3F, (cell >> 8) & 0x3F)
            if owner.get(key) == "treegroups":
                found.append((cell, orientation))
        if len(found) > len(sources):
            sources = found
            layer_index = index
    if not sources:
        return 0
    # The act's two single-cell boulders, in the outdoor objects set: (12, 5, 0)
    # and (12, 5, 1).  The cells carry the same flag byte as the preset's rocks.
    rocks = [((5 << 20) | (sub << 8) | 0x81, 12) for sub in (0, 1)]
    pool = sources + rocks * max(1, len(sources) // 16)
    layer = scene.layers[layer_index]
    cells = list(layer.cells)
    orientations = list(layer.orientations or (0,) * len(layer.cells))
    planted = 0
    for column0, row0, column1, row1, seed, share in regions:
        rng = random.Random(seed)
        for row in range(max(0, row0), min(scene.height - 1, row1) + 1):
            for column in range(max(0, column0), min(scene.width - 1, column1) + 1):
                at = row * scene.width + column
                if cells[at] and (cells[at] & 0xFF):
                    continue
                if rng.random() > share:
                    continue
                cell, orientation = rng.choice(pool)
                cells[at] = cell
                orientations[at] = orientation
                planted += 1
    layer.cells = tuple(cells)
    if layer.orientations:
        layer.orientations = tuple(orientations)
    return planted


def assemble(spec: WorldSpec, source: Path,
             origins: dict[tuple[int, int, int], str] | None = None,
             palette: list[tuple[int, int, int, int]] | None = None,
             ) -> tuple[tristram.Scene, dict[tuple[int, int, int], tristram.Tile], int]:
    """Lay the spec's DS1 chunks on the level grid, the way the editor does.

    Each chunk is copied into one virtual scene at its grid cell, so the floors,
    walls and shadows of neighbouring chunks keep the exact adjacency the game
    builds them with.  The spec's overlay pieces are then stamped on top of the
    grid, painting only the cells they actually fill, exactly like a set piece
    dropped into a wilderness room.  Nothing is random: the same chunk list
    always produces the same world.
    """
    columns, rows = spec.columns, spec.rows
    chunks = spec.chunks
    if origins is None:
        origins = {}
    field: WildernessField | None = None
    seed_field: SeedField | None = None
    seed_name = spec.seed_area
    if seed_name is None and spec.area in seed_area_names(spec.act):
        seed_name = spec.area
    if (len(chunks) == 1 and columns == 1 and rows == 1
            and spec.seed_area is None):
        # A level D2 builds from one preset is that preset's own size, not a
        # grid: LvlPrest writes SizeX/SizeY = 0 for it, so its single DS1 is the
        # whole area.  The Rogue Encampment and the Monastery Gate are both
        # built this way, and neither is laid over a plan of rooms.  A spec that
        # names its seed area keeps the seed's rooms even when its own preset is
        # a single chamber (Act II's Radament floor).
        seed_name = None
    if seed_name:
        # The reference generator's rooms for this area: every room is its own
        # DS1 at the cell the game put it, and a room it left empty stays black.
        seed_field = load_seed_field(seed_name, spec.act)
        columns, rows = seed_field.size
        chunks = ()
    elif spec.wilderness:
        field = load_wilderness_field(spec.wilderness)
        chunks = field.chunks
    terminal_locations: dict[str, tuple[int, int]] = {}
    if spec.maze and seed_field is None:
        folder, prefix, columns, rows, seed = spec.maze
        chunks, terminal_locations = cave_chunks(
            source, folder, prefix, columns, rows, seed, spec.maze_exits, True)
    if seed_field is None and len(chunks) != columns * rows:
        raise SystemExit(f"{spec.area} lists {len(chunks)} chunks for a "
                         f"{columns}x{rows} grid")
    catalogue: dict[tuple[int, int, int], tristram.Tile] = {}
    grid: list[tuple[tristram.Scene, int, int, bool]] = []
    objects: list[tristram.SceneObject] = []
    maze_way_cells: dict[str, tuple[float, float]] = {}
    chunk_width = chunk_height = None
    if isinstance(spec.step, tuple):
        step_x, step_y = spec.step
    else:
        step_x = step_y = spec.step or 0
    for index, relative in enumerate(chunks):
        if not relative:
            # An out room: no DS1 piece stands here at all.  Its ground is laid
            # under the ring after the pieces are copied.
            continue
        scene = load_chunk_tiles(source, relative, catalogue, origins)
        if chunk_width is None:
            chunk_width, chunk_height = scene.width, scene.height
        elif (scene.width, scene.height) != (chunk_width, chunk_height) and not spec.step:
            raise SystemExit(
                f"{relative} is {scene.width}x{scene.height}; every chunk in {spec.area} "
                f"must be {chunk_width}x{chunk_height}")
        cell_step_x = step_x or scene.width
        cell_step_y = step_y or scene.height
        offset_x = (index % columns) * cell_step_x
        offset_y = (index // columns) * cell_step_y
        grid.append((scene, offset_x, offset_y, False))
        # DS1 object coordinates are measured in fifths of a tile. Move the
        # original prop with its preset so doors, stairs, trees and landmarks
        # keep the position the map author gave them in the assembled level.
        objects.extend(tristram.SceneObject(obj.kind, obj.object_id,
                                             obj.x + offset_x * 5,
                                             obj.y + offset_y * 5, obj.flags)
                       for obj in scene.objects)

    step_x = step_x or chunk_width or 0
    step_y = step_y or chunk_height or 0
    if seed_field is not None:
        # Every room at the cell the game put it, moved as one with its own
        # objects, exactly like a chunk on a grid but on no fixed step.
        # A room on the plan is not the room: it is the rectangles the room's
        # walkable ground is made of - a 24x24 cave nine 8x8 ones, a 10x14 hall
        # four - and each rectangle names the room's own DS1.  Laid down per
        # rectangle a cave stood nine times over, a few cells apart, which is
        # the scatter of rock that was seen in game.  So the run of rectangles
        # behind one room gathers into the box they tile, and the DS1 is laid
        # once at that box's corner.  The box never grows past the DS1 it names,
        # so two rooms that share one DS1 stay two rooms.
        room_scenes: dict[str, tristram.Scene] = {}
        room_boxes: list[list] = []
        room_replacements = dict(spec.seed_room_replacements)
        for relative, column, row, width, height in seed_field.rooms:
            relative = room_replacements.get(relative, relative)
            if relative not in room_scenes:
                room_scenes[relative] = load_chunk_tiles(source, relative, catalogue, origins)
            piece = room_scenes[relative]
            piece_width = max(1, piece.width - 1)
            piece_height = max(1, piece.height - 1)
            if room_boxes and room_boxes[-1][0] == relative:
                box = room_boxes[-1]
                left = min(box[1], column)
                top = min(box[2], row)
                right = max(box[3], column + width)
                bottom = max(box[4], row + height)
                if right - left <= piece_width and bottom - top <= piece_height:
                    room_boxes[-1] = [relative, left, top, right, bottom]
                    continue
            room_boxes.append([relative, column, row, column + width, row + height])
        if spec.seed_floor_stamps:
            # A room that loses its stairway keeps the plain floor the other
            # room's hole art covered, and the room that gains it takes the
            # same authored hole. Read every source before any target changes.
            floor_snapshots = {
                relative: next(layer for layer in scene.layers if layer.kind == "floor").cells
                for relative, scene in room_scenes.items()
            }
            for (target_relative, target_column, target_row,
                 source_relative, source_column, source_row,
                 patch_width, patch_height) in spec.seed_floor_stamps:
                target_scene = room_scenes[target_relative]
                source_cells = floor_snapshots[source_relative]
                source_width = room_scenes[source_relative].width
                target_layer = next(layer for layer in target_scene.layers
                                    if layer.kind == "floor")
                cells = list(target_layer.cells)
                for row in range(patch_height):
                    for column in range(patch_width):
                        cells[(target_row + row) * target_scene.width + target_column + column] = \
                            source_cells[(source_row + row) * source_width + source_column + column]
                target_layer.cells = tuple(cells)
        for relative, column, row, _, _ in room_boxes:
            scene = room_scenes[relative]
            grid.append((scene, column, row, False))
            objects.extend(tristram.SceneObject(obj.kind, obj.object_id,
                                                obj.x + column * 5,
                                                obj.y + row * 5, obj.flags)
                           for obj in scene.objects)
    # A field's `LvlSub` stamps are laid before its own overlay set pieces, so a
    # landmark still stands on top of the field's scattered rock and trees.  On
    # the chunk grid every stamp would repeat its ground cells on an 8-cell
    # lattice, so a scattered stamp is nudged off that grid by its own stable
    # roll: the ground under it is the field's generated ground, and the stamp
    # only lays its picture there.
    scatter_seed = zlib.crc32(spec.slug.encode("utf-8"))
    stamps = []
    for index, (relative, column, row, scatter) in enumerate(field.props if field else ()):
        scene = load_chunk_tiles(source, relative, catalogue, origins)
        step_cell_x = step_x or scene.width
        step_cell_y = step_y or scene.height
        stamps.append((scene, column * step_cell_x, row * step_cell_y,
                       scatter, index, column, row))
    # The picture's right and bottom edges come from the widest stamps, so the
    # stamps that make those edges stay where they are: a scatter is only ever
    # inward, and nudging the edge stamp would shrink the field.
    edge_x = max([offset_x + scene.width for scene, offset_x, _, _, _, _, _ in stamps]
                 + [offset_x + scene.width for scene, offset_x, _, _ in grid])
    edge_y = max([offset_y + scene.height for scene, _, offset_y, _, _, _, _ in stamps]
                 + [offset_y + scene.height for scene, _, offset_y, _ in grid])
    for scene, offset_x, offset_y, scatter, index, column, row in stamps:
        if scatter and step_x and step_y:
            # The stamps next to the ring keep their authored spot: they carry
            # the ground where two areas join, and the way in and out is cut
            # there.  Only the ones well inside the ring move.
            if (2 <= column <= columns - 3 and offset_x + scene.width < edge_x):
                offset_x = max(0, offset_x - ground_noise(scatter_seed, index, 1) % step_x)
            if (2 <= row <= rows - 3 and offset_y + scene.height < edge_y):
                offset_y = max(0, offset_y - ground_noise(scatter_seed, index, 2) % step_y)
        grid.append((scene, offset_x, offset_y, True))

    # A stamp is authored larger than one room and would otherwise widen the
    # world past its ring, so field overlays are clipped to the out rooms.
    clip: tuple[int, int, int, int] | None = None
    if field is not None:
        clip = (step_x, step_y, (columns - 1) * step_x, (rows - 1) * step_y)

    for tag, (column, row) in terminal_locations.items():
        room, offset_x, offset_y, _ = grid[row * columns + column]
        maze_way_cells[tag] = (offset_x + room.width / 2,
                               offset_y + room.height / 2)

    maze_way_areas = dict(spec.maze_exit_areas)
    way_extras: dict[str, dict[str, object]] = {}
    for area, key, value in spec.way_details:
        way_extras.setdefault(area, {})[key] = value
    campaign_way_points = []
    for tag, (x, y) in maze_way_cells.items():
        way = {"x": x, "y": y}
        area = maze_way_areas.get(tag)
        if area:
            way["area"] = area
            way.update(way_extras.get(area, {}))
            if area in spec.torch_ways:
                way["torch"] = True
        campaign_way_points.append(way)
    # A stair the map paints stands where the area's own spec puts it: an
    # authored way for an area replaces the maze terminal's stand there, so the
    # floor keeps one door per way on instead of two.
    authored_way_areas = {area for area, *_ in spec.ways}
    campaign_way_points = [way for way in campaign_way_points
                           if way.get("area") not in authored_way_areas]
    if seed_field is not None:
        # The game's own joins: one way per neighbouring area, at the middle of
        # the crossing the generator built between them.
        # The client's floor is read as a diamond, while the game's area is a
        # rectangle: a crossing at a far corner of that rectangle (the moor's
        # west tip, the tower's south end) lies outside the diamond and could
        # never be walked to. The crossing keeps its side of the map and steps
        # in along that side until it stands inside the diamond.
        plan_width, plan_height = seed_field.size
        reach_cells = (plan_width + plan_height) / 4 - 2
        authored_ways = {area: (local_x, local_y)
                         for area, _, _, local_x, local_y in spec.ways}
        seed_exits = list(seed_field.exits)
        if spec.area in ("Flayer Jungle", "Lower Kurast"):
            # The gate opening that keeps its walls is the real archway path.
            # Put it first so the seam gate sits on the doorway, not in a wall.
            seed_exits.sort(key=lambda item: 0 if item[4] else 1)
        for exit_index, (area, exit_x, exit_y, ramp_width, keep_walls) in enumerate(seed_exits):
            authored = area in authored_ways
            if authored:
                # The plan names the crossing the game's warp stands on, a few
                # cells inside the door the two levels share.  A spec that names
                # the door itself has the join stand on its arch, so the seam
                # runs through the doorway the picture paints.
                exit_x, exit_y = authored_ways[area]
            if not authored and spec.act != 3:
                if (abs(exit_x - plan_width / 2) > reach_cells
                        or abs(exit_y - plan_height / 2) > reach_cells):
                    print(f"  the way to {area} steps in from ({exit_x:.0f},{exit_y:.0f}) "
                          f"onto the map's diamond")
                exit_x = min(max(exit_x, plan_width / 2 - reach_cells), plan_width / 2 + reach_cells)
                exit_y = min(max(exit_y, plan_height / 2 - reach_cells), plan_height / 2 + reach_cells)
            way = {"x": exit_x, "y": exit_y, "area": area}
            if ramp_width:
                way["rampWidth"] = ramp_width
            if keep_walls:
                way["keepWalls"] = True
            way.update(way_extras.get(area, {}))
            if area in spec.torch_ways:
                way["torch"] = True
            campaign_way_points.append(way)
            way_cell = (exit_x, exit_y)
            maze_way_cells[f"seed:{area}:{exit_index}"] = way_cell
    for area, column, row, local_x, local_y in (() if seed_field is not None else spec.ways):
        if not (0 <= column < columns and 0 <= row < rows):
            raise SystemExit(f"{area} transition is outside the {columns}x{rows} field")
        chunk_x = column * step_x
        chunk_y = row * step_y
        way = {
            "x": chunk_x + local_x,
            "y": chunk_y + local_y,
            "area": area,
        }
        way.update(way_extras.get(area, {}))
        if area in spec.torch_ways:
            way["torch"] = True
        campaign_way_points.append(way)
        if spec.maze:
            # An authored way on a maze level can sit on one of the presets'
            # stair holes (the Maggot Lair's way up into the Far Oasis), so open
            # the same door dot there that the terminal rooms get.
            maze_way_cells[f"way:{area}"] = (chunk_x + local_x, chunk_y + local_y)

    # A preset that runs on past the map's edge (the town's east transition
    # strip, which carries its stream and bridge to the far bank) widens the
    # world it joins, so the overlays are placed before the grid is measured.
    overlay_cells: set[tuple[int, int]] = set()
    seed_overlay_wall_cells: set[tuple[int, int]] = set()
    for relative, column, row in spec.overlays:
        scene = load_chunk_tiles(source, relative, catalogue, origins)
        offset_x = column * step_x
        offset_y = row * step_y
        if offset_x < 0 or offset_y < 0:
            raise SystemExit(f"{relative} sits off the grid in {spec.area} at "
                             f"column {column} row {row}")
        # The set piece's own cells: a clear ring drawn around the overlay must
        # never eat the piece it is keeping the field off.
        overlay_cells.update((offset_x + cell_x, offset_y + cell_y)
                             for cell_y in range(scene.height)
                             for cell_x in range(scene.width))
        grid.append((scene, offset_x, offset_y, True))
    for relative, column, row in spec.seed_overlays:
        scene = load_chunk_tiles(source, relative, catalogue, origins)
        if column < 0 or row < 0:
            raise SystemExit(f"{relative} sits off the grid in {spec.area} at "
                             f"column {column} row {row}")
        overlay_cells.update((column + cell_x, row + cell_y)
                             for cell_y in range(scene.height)
                             for cell_x in range(scene.width))
        for layer in scene.layers:
            if layer.kind != "wall":
                continue
            for cell_y in range(scene.height):
                for cell_x in range(scene.width):
                    if layer.cells[cell_y * scene.width + cell_x]:
                        seed_overlay_wall_cells.add((column + cell_x, row + cell_y))
        grid.append((scene, column, row, True))

    attachment_stamps = []
    for relative, cell_x, cell_y in spec.attachments:
        scene = load_chunk_tiles(source, relative, catalogue, origins)
        # An attachment may sit partly outside the grid; the layer copier clips
        # it, which lets two maps share one half of a border preset each.
        grid.append((scene, cell_x, cell_y, True))
        attachment_stamps.append((scene, cell_x, cell_y))

    width = max(offset_x + scene.width for scene, offset_x, _, _ in grid)
    height = max(offset_y + scene.height for scene, _, offset_y, _ in grid)
    if seed_field is not None:
        # The area is the size the game gives it: a room authored wider than its
        # cell is cut at the level's edge, never allowed to push the edge out.
        width, height = seed_field.size
    if field is not None:
        # Empty out rooms leave no scene to measure, so the grid's own size keeps
        # the last ring column and row whole.
        width = max(width, (columns - 1) * step_x + (chunk_width or 0))
        height = max(height, (rows - 1) * step_y + (chunk_height or 0))

    cells = width * height
    wall_layers = max(len([layer for layer in scene.layers if layer.kind == "wall"])
                      for scene, _, _, _ in grid)
    floor_layers = max(len([layer for layer in scene.layers if layer.kind == "floor"])
                       for scene, _, _, _ in grid)

    def copy_layer(kind: str, layer_index: int, with_orientation: bool):
        cells_out = [0] * cells
        orientations_out = [0] * cells
        attachment_start = len(grid) - len(spec.attachments)
        for grid_index, (scene, offset_x, offset_y, overlay) in enumerate(grid):
            if grid_index == attachment_start and kind in ("wall", "shadow") and spec.clear_wall_rects:
                for column0, row0, column1, row1 in spec.clear_wall_rects:
                    for target_row in range(max(0, row0), min(height, row1)):
                        for target_column in range(max(0, column0), min(width, column1)):
                            target = target_row * width + target_column
                            cells_out[target] = 0
                            if with_orientation:
                                orientations_out[target] = 0
            matching = [layer for layer in scene.layers if layer.kind == kind]
            if layer_index >= len(matching):
                continue
            layer = matching[layer_index]
            for row in range(scene.height):
                for column in range(scene.width):
                    source_index = row * scene.width + column
                    cell = layer.cells[source_index]
                    # Presets on the native 8/10/12-cell step share their
                    # boundary row and column. A blank cell at that shared rim
                    # means "this piece has no art here", not "erase the
                    # neighbouring piece's floor/wall"; only occupied DS1
                    # cells are authoritative when chunks overlap.
                    if not cell:
                        continue
                    if (kind == "wall" and layer.orientations
                            and is_pop_marker(cell, layer.orientations[source_index])):
                        continue  # the game never draws a preset's pop trigger
                    target_column = offset_x + column
                    target_row = offset_y + row
                    if not (0 <= target_column < width and 0 <= target_row < height):
                        continue  # a room authored wider than the level's edge
                    if clip is not None and overlay and not (
                            clip[0] <= target_column < clip[2]
                            and clip[1] <= target_row < clip[3]):
                        continue
                    target = target_row * width + target_column
                    cells_out[target] = cell
                    if with_orientation and layer.orientations:
                        orientations_out[target] = layer.orientations[source_index]
        return cells_out, orientations_out

    layers: list[tristram.Layer] = []
    for layer_index in range(wall_layers):
        cells_out, orientations_out = copy_layer("wall", layer_index, True)
        layers.append(tristram.Layer("wall", tuple(cells_out), tuple(orientations_out)))
    for layer_index in range(floor_layers):
        cells_out, _ = copy_layer("floor", layer_index, False)
        layers.append(tristram.Layer("floor", tuple(cells_out), None))
    shadow_cells, _ = copy_layer("shadow", 0, False)
    layers.append(tristram.Layer("shadow", tuple(shadow_cells), None))

    water_bed_cells: list[int] = []
    if spec.water_bed_tiles:
        floor_layer = next((layer for layer in layers if layer.kind == "floor"), None)
        bed_tiles = set(spec.water_bed_tiles)
        seen_bed: set[int] = set()
        if floor_layer is not None:
            if attachment_stamps:
                candidates = []
                for piece, offset_x, offset_y in attachment_stamps:
                    for row in range(piece.height):
                        for column in range(piece.width):
                            target_column = offset_x + column
                            target_row = offset_y + row
                            if 0 <= target_column < width and 0 <= target_row < height:
                                candidates.append(target_row * width + target_column)
            else:
                # A level built from the bridge preset itself has no attachment:
                # every flat river-bed cell in its single room is water.
                candidates = list(range(width * height))
            for index in candidates:
                if index in seen_bed:
                    continue
                cell = floor_layer.cells[index]
                if not cell or cell & 0x80000000:
                    continue
                key = tristram.cell_key(cell, 0)
                if (key[1], key[2]) in bed_tiles:
                    seen_bed.add(index)
                    water_bed_cells.append(index)

    if field is not None:
        out_room_cells = pave_out_rooms(layers, width, columns, rows, step_x, step_y,
                                        catalogue, palette,
                                        zlib.crc32(spec.slug.encode("utf-8")))
        print(f"  {out_room_cells} out-room cells paved")
    # An outdoor field is a full sheet of ground: the game fills every cell its
    # rooms leave empty with the field's own floor, so the area reads as one
    # field instead of rooms floating in black.  Indoors the black beyond the
    # halls is the area's edge and stays.
    outdoor_seed = seed_field is not None and spec.area in wilderness_area_names()
    authored_floor = floor_cells(layers, cells)
    void_cells = 0
    if not (seed_field is not None and cave_rock_void(seed_field.rooms)) and spec.area != "Arcane Sanctuary":
        void_cells = fill_ground_holes(layers, width, height,
                                       spec.pave_outside or outdoor_seed)
    if spec.pave_blank_floor:
        paved = pave_blank_field(layers, width, height, catalogue, palette,
                                 zlib.crc32(spec.slug.encode("utf-8")))
        print(f"  {paved} blank field floor cells paved")
    if spec.pave_seams:
        pave_seam_cells(layers, width, height, columns, rows, step_x, step_y)
    if spec.pave_seams and spec.area.startswith("Jail"):
        corner_gaps = fill_room_corner_gaps(layers, width, height)
        if corner_gaps:
            print(f"  {corner_gaps} corner gap cells paved")
    scene = tristram.Scene(width, height, layers, [], max(0, spec.act - 1),
                           tuple(objects))
    scene.room_doors = []
    if seed_field is not None and spec.area.startswith("Jail"):
        # A jail preset spells the sides it leaves open in its name (jailnew,
        # jailsew, ...).  Neighbouring rooms share a rim at every 12-cell step,
        # and the arch painting an open side fills that cell with wall art.
        starts = {(column, row) for _, column, row, _, _ in room_boxes}
        doors: set[tuple[int, int]] = set()
        for relative, column, row, _, _ in room_boxes:
            stem = Path(relative).stem.lower()
            if not stem.startswith("jail"):
                continue
            openings = cave_openings(stem, "jail")
            if "E" in openings and (column + step_x, row) in starts:
                doors.add((column + step_x, row + step_y // 2))
            if "W" in openings and (column - step_x, row) in starts:
                doors.add((column, row + step_y // 2))
            if "S" in openings and (column, row + step_y) in starts:
                doors.add((column + step_x // 2, row + step_y))
            if "N" in openings and (column, row - step_y) in starts:
                doors.add((column + step_x // 2, row))
        scene.room_doors = sorted(doors)
    if spec.maze is not None and (spec.pave_seams or spec.open_rooms):
        # Where each room's open side meets the seam: one doorway per promised
        # opening, at the middle of that side.
        prefix = spec.maze[1]
        for index in range(min(len(chunks), columns * rows)):
            openings = cave_openings(Path(chunks[index]).stem, prefix)
            offset_x = (index % columns) * step_x
            offset_y = (index // columns) * step_y
            if "E" in openings:
                scene.room_doors.append((offset_x + step_x, offset_y + step_y // 2))
            if "S" in openings:
                scene.room_doors.append((offset_x + step_x // 2, offset_y + step_y))
    scene.campaign_ways = campaign_way_points
    scene.water_bed_cells = tuple(water_bed_cells)
    scene.authored_floor = authored_floor
    # The cells a maze's warp stairs stand in: their door dot sits on art the
    # preset paints, so the mask opens that dot after the walls are stamped.
    way_cells = list(maze_way_cells.values())
    if field is not None or seed_field is not None:
        # A tree or a rock can stand on an area's door dot, so a field's own ways
        # are opened the same way a maze's stairs are.
        way_cells.extend((column * step_x + local_x, row * step_y + local_y)
                         for _, column, row, local_x, local_y in spec.ways)
    if spec.drop_tilesets:
        # The stamped scene names no tile sets: they come from the chunks.
        preset_tilesets: tuple[str, ...] = ()
        for relative in chunks[:1]:
            if relative:
                preset_tilesets = tuple(tristram.read_scene(source / relative).tilesets)
        removed = drop_tileset_cells(scene, source, spec.drop_tilesets, preset_tilesets,
                                     spec.spread_tilesets, spec.spread_enclosure)
        if removed:
            print(f"  left out {removed} cells of {', '.join(spec.drop_tilesets)}")
    if spec.dress_outside:
        # The stamped scene names no tile sets: they come from the chunks.
        dress_tilesets: tuple[str, ...] = tuple(scene.tilesets)
        for relative in chunks[:1]:
            if relative and not dress_tilesets:
                dress_tilesets = tuple(tristram.read_scene(source / relative).tilesets)
        dressed = dress_outside_cells(scene, source, spec.dress_outside, dress_tilesets)
        if dressed:
            print(f"  dressed {dressed} cells outside the fence")
    scene.maze_way_cells = tuple(way_cells)
    scene.tile_props = spec.tile_props
    scene.clearing = spec.clearing
    scene.overlay_cells = overlay_cells
    scene.seed_overlay_wall_cells = tuple(sorted(seed_overlay_wall_cells))
    scene.entrance_clear = spec.entrance_clear
    return scene, catalogue, void_cells


def tile_prop_objects(scene: tristram.Scene, source: Path,
                      palette: list[tuple[int, int, int, int]],
                      ) -> list[tristram.ObjectSprite]:
    """The spec's tile-drawn props, as sprites the wall atlas can depth-sort."""
    props = getattr(scene, "tile_props", None)
    if not props:
        return []
    relative, cells = props
    path = source / relative
    if not path.is_file():
        raise SystemExit(f"Missing prop tileset {relative}")
    tiles = {(tile.orientation, tile.main, tile.sub): tile
             for tile in tristram.read_dt1(path)}
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    sprites: list[tristram.ObjectSprite] = []
    for column, row, orientation, main, sub in cells:
        tile = tiles.get((orientation, main, sub))
        if tile is None:
            raise SystemExit(f"{relative} has no tile {orientation}/{main:#x}/{sub:#x}")
        image, (x0, y0, _, _) = tristram.render_wall_sprite(tile, palette)
        tile_x = origin_x + (column - row) * TILE_WIDTH // 2
        tile_y = origin_y + (column + row) * TILE_HEIGHT // 2
        sprites.append(tristram.ObjectSprite(float(row), float(column),
                                             tile_x + x0, tile_y + y0, image))
    return sprites


def render_world(spec: WorldSpec, source: Path,
                 palette: list[tuple[int, int, int, int]]
                 ) -> tuple[Image.Image, tristram.Scene, dict[tuple[int, int, int], tristram.Tile]]:
    """Render the assembled chunks with the editor's layer order."""
    scene, catalogue, _ = assemble(spec, source)
    sprites = tile_prop_objects(scene, source, palette)
    image = tristram.render_scene(scene, catalogue, palette, sprites or None, True,
                                  spec.wall_lift)
    return image, scene, catalogue


def crop_origin(scene: tristram.Scene) -> tuple[int, int, int, int]:
    """Image-space crop: the whole assembled world plus a wall margin on top."""
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    # Tile (0, 0) sits at origin_x; the world's leftmost diamond is the one in
    # the last row, so the crop has to start one half-width per row before it.
    left = origin_x - (scene.height - 1) * TILE_WIDTH // 2
    top = origin_y - TOP_MARGIN
    width = (scene.width + scene.height) * TILE_WIDTH // 2
    height = (scene.width + scene.height) * TILE_HEIGHT // 2 + TOP_MARGIN
    return left, top, width, height


def walkable_diamond(scene: tristram.Scene) -> dict[str, float]:
    """The diamond the assembled grid covers, in exported image pixels.

    The client fences the hero inside it (and draws its rim) so an area can
    never be walked off the tiles, however open the chunk presets are.  The
    spawn search has to use the same edge: outside the diamond is void, not floor.
    """
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    half_step_x = TILE_WIDTH // 2
    half_step_y = TILE_HEIGHT // 2
    left_apex_x = origin_x - (scene.height - 1) * half_step_x - left
    right_apex_x = origin_x + (scene.width - 1) * half_step_x + half_step_x - left
    return {
        "x": (left_apex_x + right_apex_x) / 2,
        # The diamond's top apex sits one TOP_MARGIN below the picture's top and
        # its bottom apex on the picture's bottom edge, so its centre is half its
        # height below that margin.  Counting the rows alone put the centre too
        # high on a grid wider than it is tall: the monastery gate's 65x19 grid
        # put its rim through the middle of its own courtyard.
        "y": TOP_MARGIN + (scene.width + scene.height) * half_step_y / 2,
        "halfWidth": (right_apex_x - left_apex_x) / 2,
        "halfHeight": (scene.width + scene.height) * half_step_y / 2,
    }


def room_frame_diamond(scene: tristram.Scene) -> dict[str, float]:
    """The diamond that holds a room-plan dungeon's whole cell frame."""
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    first_x = origin_x - left + TILE_WIDTH // 2
    first_y = origin_y - top + TILE_HEIGHT // 2
    columns = scene.width - 1
    rows = scene.height - 1
    span = max(scene.width, scene.height)
    return {
        "x": first_x + (columns - rows) * TILE_WIDTH // 4,
        "y": first_y + (columns + rows) * TILE_HEIGHT // 4,
        "halfWidth": span * TILE_WIDTH // 2,
        "halfHeight": span * TILE_HEIGHT // 2,
    }


def preset_level_diamond(scene: tristram.Scene) -> dict[str, float]:
    """The diamond that holds a whole-preset level's cell frame.

    A level the game builds from one preset (LvlPrest SizeX/SizeY = 0) is one
    rectangle of cells: the Monastery Gate is 64x18, twice as wide as it is
    thick.  The inscribed diamond ``walkable_diamond`` draws cuts the long sides
    of such a rectangle off, and both of the gate's arches stood outside it, so
    the client could cut no seam at either gate.  This diamond takes its size
    from the frame's own width, which puts the whole road inside the fence.
    """
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    first_x = origin_x - left + TILE_WIDTH // 2
    first_y = origin_y - top + TILE_HEIGHT // 2
    columns = scene.width - 1
    rows = scene.height - 1
    return {
        "x": first_x + (columns - rows) * TILE_WIDTH // 4,
        "y": first_y + (columns + rows) * TILE_HEIGHT // 4,
        "halfWidth": columns * TILE_WIDTH // 2,
        "halfHeight": columns * TILE_HEIGHT // 2,
    }


#: The DT1 sets whose floor tiles are the bed of a preset's stream.  Act I's
#: town names them ``river.dt1``.
STREAM_BED_TILESETS = ("river.dt1", "water.dt1")
#: A river-bed tile is darker than the banks around it: the town's bed tiles
#: render at a mean luma of 20-30 and its bank and edging tiles at 46 and up, so
#: this cut tells the water from the stones without touching either.
STREAM_BED_CUT = 40
# The preset's shadow art is solid black; the game blends it at low opacity.
SHADOW_LAYER_ALPHA = 0.45


def tile_mean_luma(tile: tristram.Tile, palette: list[tuple[int, int, int, int]]) -> float:
    """Mean brightness of a tile's own paint, ignoring its transparent margin."""
    image, _ = tristram.render_wall_sprite(tile, palette)
    rgb = np.asarray(image.convert("RGB"), dtype=np.float32)
    alpha = np.asarray(image.getchannel("A"), dtype=np.float32)
    weight = float(alpha.sum())
    if weight <= 0:
        return 255.0
    return float((rgb.mean(axis=2) * alpha).sum() / weight)


def stream_water_cells(scene: tristram.Scene,
                       catalogue: dict[tuple[int, int, int], tristram.Tile],
                       palette: list[tuple[int, int, int, int]],
                       origins: dict[tuple[int, int, int], str]) -> list[int]:
    """The grid cells the preset's own river-bed tiles fill.

    The game draws its water as a flat sheet over the bed the preset paints, so
    reading exactly the bed cells gives the stream the shape the level author
    gave it - no guessing at dark pixels, no speckles where the bed shows
    through.  The bridge, its parapets and the rocks in the shallows are their
    own tiles in their own cells, so they stay dry and are drawn over the water
    by the wall pass as the preset places them.
    """
    wet: dict[tuple[int, int, int], bool] = {}
    cells: set[int] = set()
    for layer in scene.layers:
        if layer.kind != "floor":
            continue
        for index, cell in enumerate(layer.cells):
            if cell & 0x80000000 or cell & 0xFF == 0:
                continue
            key = tristram.cell_key(cell, 0)
            if origins.get(key, "") not in STREAM_BED_TILESETS:
                continue
            if key not in wet:
                tile = catalogue.get(key)
                wet[key] = bool(tile) and tile_mean_luma(tile, palette) < STREAM_BED_CUT
            if wet[key]:
                cells.add(index)
    return sorted(cells)


def bridge_floor_cells(scene: tristram.Scene,
                       origins: dict[tuple[int, int, int], str]) -> list[int]:
    """Floor cells carrying a bridge deck over water, which stay dry."""
    cells: list[int] = []
    for layer in scene.layers:
        if layer.kind != "floor":
            continue
        for index, cell in enumerate(layer.cells):
            if cell & 0x80000000 or cell & 0xFF == 0:
                continue
            name = origins.get(tristram.cell_key(cell, 0), "")
            name = name.replace("\\", "/").split("/")[-1].lower()
            if name.startswith("bridge"):
                cells.append(index)
    return sorted(cells)


def region_water_mask(scene: tristram.Scene,
                      regions: tuple[tuple[int, int, int, int], ...],
                      cells: tuple[int, ...] = ()) -> Image.Image | None:
    """Mask of rectangular regions and listed cells flooded with open water."""
    if not regions and not cells:
        return None
    left, top, width, height = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    selected: set[int] = set(cells)
    for column0, row0, column1, row1 in regions:
        for row in range(max(0, row0), min(scene.height, row1)):
            for column in range(max(0, column0), min(scene.width, column1)):
                selected.add(row * scene.width + column)
    for index in selected:
        row, column = divmod(index, scene.width)
        centre_x = origin_x + (column - row) * TILE_WIDTH // 2 - left + TILE_WIDTH // 2
        centre_y = origin_y + (column + row) * TILE_HEIGHT // 2 - top + TILE_HEIGHT // 2
        draw.polygon([
            (centre_x, centre_y - TILE_HEIGHT // 2 - 1),
            (centre_x + TILE_WIDTH // 2 + 1, centre_y),
            (centre_x, centre_y + TILE_HEIGHT // 2 + 1),
            (centre_x - TILE_WIDTH // 2 - 1, centre_y),
        ], fill=255)
    return mask


def walkable_inside_mask(layout: dict) -> Image.Image:
    """The map's own walkable fence, as a mask.

    Act III fields carry a rotated cell rectangle (``cells``), not the centred
    diamond the other maps use.  Clipping lanes to the diamond there cut them off
    before the real map edge: Spider Forest's spur lanes stopped at the entry.
    """
    width, height = layout["imageWidth"], layout["imageHeight"]
    floor = layout["walkable"]
    inside = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(inside)
    cells = floor.get("cells")
    columns = cells.get("columns", 0) if isinstance(cells, dict) else 0
    rows = cells.get("rows", 0) if isinstance(cells, dict) else 0
    if columns > 0 and rows > 0:
        corners = []
        for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            corners.append((
                floor["x"] + 40 * (s * columns - t * rows),
                floor["y"] + 20 * (s * columns + t * rows),
            ))
        draw.polygon(corners, fill=255)
    else:
        draw.polygon([
            (floor["x"], floor["y"] - floor["halfHeight"]),
            (floor["x"] + floor["halfWidth"], floor["y"]),
            (floor["x"], floor["y"] + floor["halfHeight"]),
            (floor["x"] - floor["halfWidth"], floor["y"]),
        ], fill=255)
    return inside


def spur_lane_mask(layout: dict,
                   spurs: tuple[tuple[float, float, float, float], ...]) -> Image.Image | None:
    """The cleared lane of each spur, for collision opened after seed masking."""
    if not spurs:
        return None
    width, height = layout["imageWidth"], layout["imageHeight"]
    lane = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(lane)
    for x0, y0, x1, y1 in spurs:
        draw.line([(x0, y0), (x1, y1)], fill=255, width=WALK_ROUTE_WIDTH)
        for x, y in ((x0, y0), (x1, y1)):
            draw.ellipse((x - SPUR_CLEARING_RADIUS, y - SPUR_CLEARING_RADIUS,
                          x + SPUR_CLEARING_RADIUS, y + SPUR_CLEARING_RADIUS), fill=255)
    inside = walkable_inside_mask(layout)
    return ImageChops.multiply(lane, inside)


def stream_mask(scene: tristram.Scene, cells: list[int]) -> Image.Image:
    """The mask of the preset's own river bed: the impassable part of the stream.

    The game draws its water over the bed the preset paints, so the bed cells are
    the water's footprint and nothing else has to be guessed: one diamond per
    bed cell, and the hero stops at the bank.  The bridge, its parapets and the
    rocks in the shallows are their own tiles in their own cells, so the mask
    leaves them dry and walkable, exactly as the preset places them.
    """
    left, top, width, height = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    for index in cells:
        column, row = index % scene.width, index // scene.width
        centre_x = origin_x + (column - row) * TILE_WIDTH // 2 - left + TILE_WIDTH // 2
        centre_y = origin_y + (column + row) * TILE_HEIGHT // 2 - top + TILE_HEIGHT // 2
        # The diamond is a pixel wider than the cell so neighbouring water cells
        # meet without a hairline of bed between them.
        diamond = [
            (centre_x, centre_y - TILE_HEIGHT // 2 - 1),
            (centre_x + TILE_WIDTH // 2 + 1, centre_y),
            (centre_x, centre_y + TILE_HEIGHT // 2 + 1),
            (centre_x - TILE_WIDTH // 2 - 1, centre_y),
        ]
        draw.polygon(diamond, fill=255)
    return mask


def sea_water(source: Path, folder: str, body: tuple[int, int, int]) -> Image.Image:
    """The open sea, painted with the game's own water art.

    A D2R water plane is drawn, not painted: its preset names the harbour's
    grain, the ocean's ripple normal and its foam, and the shader lights that
    normal with the act's sun.  The tile below is built the same way from the
    same three textures - the grain carries the harbour's own detail, the
    ripple normal gives the waves their light, and the foam sits on the crests.

    The water's colour is the map's own: the preset paints its sea with one
    flat water tile, and that tile is the colour the engine tints the plane
    with.  ``body`` is that colour, so the sea is the game's own teal and not a
    shade this tool invented.
    """
    import numpy as np

    from import_d2r_holy_shield import decode_texture
    from import_d2r_weapon_art import decode_image

    def load(relative: str) -> Image.Image:
        path = source / "hd" / "env" / "texture" / relative
        try:
            return decode_texture(path.with_suffix(".texture")).convert("RGB")
        except Exception:
            _, _, _, image = decode_image(path.with_suffix(".texture"))
            return image.convert("RGB")

    try:
        grain = load(SEA_GRAIN)
    except Exception as error:  # the plane's own folder is the fallback
        albedos = sorted((source / folder).glob("*_alb.texture"))
        if not albedos:
            raise SystemExit(f"Missing water art under {folder}") from error
        _, _, _, grain = decode_image(albedos[0])
    size = (SEA_TILE, SEA_TILE)
    grain = np.asarray(grain.convert("L").resize(size, Image.Resampling.LANCZOS), dtype=np.float64) / 255.0
    ripples = np.asarray(load(SEA_RIPPLES).convert("L").resize(size, Image.Resampling.LANCZOS),
                         dtype=np.float64) / 255.0
    foam = np.asarray(load(SEA_FOAM).convert("L").resize(size, Image.Resampling.LANCZOS),
                      dtype=np.float64) / 255.0

    # The wave field is the ocean's own ripple normal, read as height.
    height = np.asarray(
        Image.fromarray((ripples * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2)),
        dtype=np.float64,
    ) / 255.0
    height = (height - height.mean()) * 5.0
    slope_y, slope_x = np.gradient(height)
    flat = np.sqrt(slope_x * slope_x + slope_y * slope_y + 1.0)
    sun = np.array([0.35, 0.45, 0.82])
    sun /= np.linalg.norm(sun)
    half = sun + np.array([0.0, 0.0, 1.0])
    half /= np.linalg.norm(half)
    diffuse = np.clip((-slope_x / flat) * sun[0] + (-slope_y / flat) * sun[1]
                      + (1.0 / flat) * sun[2], 0.0, 1.0)
    glint = np.clip((-slope_x / flat) * half[0] + (-slope_y / flat) * half[1]
                    + (1.0 / flat) * half[2], 0.0, 1.0) ** 220

    # The preset's own water colour, lit by the waves: crests catch the sun and
    # troughs stay dark, the harbour's fine grain shows through the middle, and
    # the foam whitens the crests.  Only the grain's fine detail is used, so the
    # sea does not read as the harbour floor's own patches.
    body_colour = np.array(body, dtype=np.float64) * 1.7
    fine = grain - np.asarray(
        Image.fromarray((grain * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(40)),
        dtype=np.float64,
    ) / 255.0
    shade = (0.45 + 0.55 * diffuse) * (1.0 + 0.10 * np.clip(fine * 6.0, -1.0, 1.0))
    colour = body_colour[None, None, :] * shade[..., None]
    colour = colour + glint[..., None] * 70.0
    colour = colour + np.clip(foam - 0.75, 0.0, 1.0)[..., None] * 90.0
    art = Image.fromarray(np.clip(colour, 0, 255).astype(np.uint8), "RGB")
    # A single tile repeats five times across the harbour, so its grain is kept
    # fine and its murk cut to a few dozen shades of its own: the whole picture
    # is drawn under the ground's palette, and a grainy sea only makes it huge.
    art = art.filter(ImageFilter.GaussianBlur(1))
    return art.quantize(colors=48, method=Image.Quantize.MEDIANCUT,
                        dither=Image.Dither.NONE).convert("RGB")


def tiled_sea(art: Image.Image, size: tuple[int, int], mirrored: bool = True) -> Image.Image:
    """One sheet of the sea art, tiled to cover the whole exported picture.

    Every other tile is mirrored, so the sea does not show one lump repeated
    across the harbour: a mirrored neighbour meets the first tile edge to edge.
    """
    sheet = Image.new("RGB", size)
    rows = range(0, size[1], art.height)
    for row, top in enumerate(rows):
        for column, left in enumerate(range(0, size[0], art.width)):
            tile = art
            if mirrored and column % 2:
                tile = tile.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            if mirrored and row % 2:
                tile = tile.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
            sheet.paste(tile, (left, top))
    return sheet


def export_ground(scene: tristram.Scene, catalogue: dict[tuple[int, int, int], tristram.Tile],
                  palette: list[tuple[int, int, int, int]],
                  backdrop: tuple[int, int, int] | None = None,
                  backdrop_from: tuple[int, int, int] | None = None,
                  stream: bool = False,
                  water_cells: list[int] | None = None,
                  shadow_alpha: float | None = None,
                  wall_lift: int = tristram.WALL_Y_OFFSET,
                  sea: Image.Image | None = None,
                  paint_sea: bool = True,
                  region_water: Image.Image | None = None,
                  region_art: Image.Image | None = None,
                  paint_region_water: bool = True,
                  ) -> tuple[Image.Image, Image.Image | None, Image.Image | None]:
    """Crop the shared base terrain pass and flatten it for the client.

    ``render_scene`` already paints the base terrain in the editor's order
    (lower walls first, then floors, then shadows) and leaves every upper wall
    to the depth-sorted sprites.  This tool only adds the crop and the client's
    flattening, so there is no second renderer to keep in sync with it.

    Returns the picture and, for a map whose preset leaves its stream as a bare
    stone bed, the mask of that bed, which is the impassable part of the water.
    A town built over the sea also returns the mask of that sea, so its collision
    does not have to guess the water back out of a shaded surface.
    """
    left, top, width, height = crop_origin(scene)
    shadow_layers = [layer for layer in scene.layers if layer.kind == "shadow"] \
        if shadow_alpha is not None else []
    base_layers = [layer for layer in scene.layers if layer.kind != "shadow"] if shadow_layers else scene.layers
    base_scene = tristram.Scene(scene.width, scene.height, base_layers, scene.tilesets, scene.act, scene.objects)
    cropped = tristram.render_scene(base_scene, catalogue, palette, None, False,
                                    wall_lift).crop(
        (left, top, left + width, top + height))
    background = Image.new("RGBA", cropped.size, backdrop or ARENA_BACKGROUND)
    background.alpha_composite(cropped)
    rgb = background.convert("RGB")
    sea_mask = None
    if backdrop is not None and backdrop_from is not None:
        # The dock presets paint their sea with one flat dark tile, so the
        # harbour would read as a hole.  That tile becomes the sea; the quays,
        # boats and huts are painted over it.
        hole = ImageChops.difference(rgb, Image.new("RGB", rgb.size, backdrop_from))
        near: Image.Image | None = None
        for band in hole.split():
            band = band.point(lambda value: 255 if value <= 3 else 0)
            near = band if near is None else ImageChops.multiply(near, band)
        assert near is not None
        sea_mask = near
        if paint_sea:
            fill = tiled_sea(sea, rgb.size) if sea is not None else Image.new("RGB", rgb.size, backdrop)
            rgb = Image.composite(fill, rgb, near)
    brightened = rgb.point(lambda value: round(255 * (value / 255) ** BACKDROP_GAMMA))
    if region_water is not None and paint_region_water:
        sheet = (tiled_sea(region_art, brightened.size) if region_art is not None
                 else Image.new("RGB", brightened.size, (26, 58, 66)))
        brightened = Image.composite(sheet, brightened, region_water)
    water = None
    if stream:
        if not water_cells:
            raise SystemExit("the preset's stream found no river-bed cells")
        water = stream_mask(scene, water_cells)
    if shadow_layers:
        shadow_scene = tristram.Scene(scene.width, scene.height, shadow_layers,
                                      scene.tilesets, scene.act, ())
        shadows = tristram.render_scene(shadow_scene, catalogue, palette, None, False,
                                        wall_lift).crop(
            (left, top, left + width, top + height))
        shadows.putalpha(shadows.getchannel("A").point(
            lambda value: round(value * shadow_alpha)))
        brightened = Image.alpha_composite(brightened.convert("RGBA"), shadows).convert("RGB")
    return (brightened.quantize(colors=256, method=Image.Quantize.FASTOCTREE,
                                dither=Image.Dither.NONE), water, sea_mask)


CLEARANCE_STRIDE = 8


def clearance_depth(mask: Image.Image) -> np.ndarray:
    """Free space tagged with how many erosion steps fit inside it, by pixel.

    A doorway between two wall runs is free ground as much as a courtyard is, so
    connectivity alone cannot tell them apart.  The number of erosion steps a
    patch of floor survives is its distance to the nearest solid pixel, in
    ``CLEARANCE_STRIDE``-pixel units, which is what a hero standing in it feels.
    """
    small = np.asarray(mask.resize(
        (max(1, mask.width // CLEARANCE_STRIDE), max(1, mask.height // CLEARANCE_STRIDE)),
        Image.BOX,
    )) <= 127
    depth = np.zeros(small.shape, dtype=np.int16)
    current = small.copy()
    current[0, :] = current[-1, :] = False
    current[:, 0] = current[:, -1] = False
    steps = 0
    while current.any() and steps < 512:
        depth[current] = steps
        eroded = current.copy()
        eroded[1:, :] &= current[:-1, :]
        eroded[:-1, :] &= current[1:, :]
        eroded[:, 1:] &= current[:, :-1]
        eroded[:, :-1] &= current[:, 1:]
        current = eroded
        steps += 1
    return depth


def spawn_anchor(scene: tristram.Scene, mask: Image.Image | None = None) -> tuple[int, int]:
    """Grid cell the hero should start on: the open floor nearest the middle.

    An area change drops the hero on the middle of the map, but a level built
    from room presets can have a walled-off pocket exactly there - the catacomb
    rooms close up the corner where four of them meet.  Only the largest
    connected run of floor counts, so the hero always lands somewhere they can
    walk out of.

    Being in that region is not enough on its own: a junction cell is a gap in a
    wall band, and starting there reads as being boxed in even though every
    direction is technically walkable.  With the exported collision mask in hand
    the widest cell wins, measured by the clearance around it.
    """
    width, height = scene.width, scene.height
    count = width * height
    covered = floor_cells(scene.layers, count)
    walls = wall_cells(scene.layers, count)
    walkable = [bool(covered[index]) and index not in walls for index in range(count)]
    region = [-1] * count
    best_region = -1
    best_cells: list[int] = []
    for index in range(count):
        if not walkable[index] or region[index] >= 0:
            continue
        region[index] = index
        stack = [index]
        cells = [index]
        while stack:
            current = stack.pop()
            row, column = divmod(current, width)
            for next_row, next_column in ((row - 1, column), (row + 1, column),
                                          (row, column - 1), (row, column + 1)):
                if not (0 <= next_row < height and 0 <= next_column < width):
                    continue
                neighbour = next_row * width + next_column
                if not walkable[neighbour] or region[neighbour] >= 0:
                    continue
                region[neighbour] = index
                stack.append(neighbour)
                cells.append(neighbour)
        if len(cells) > len(best_cells):
            best_region = index
            best_cells = cells
    if best_region < 0:
        return width // 2, height // 2
    middle_x, middle_y = (width - 1) / 2, (height - 1) / 2
    candidates = [divmod(index, width) for index in best_cells]

    def to_middle(cell: tuple[int, int]) -> int:
        return -abs(cell[1] - middle_x) - abs(cell[0] - middle_y)

    if mask is None:
        row, column = max(candidates, key=to_middle)
        return column, row

    # Outside the tile diamond is void, not open floor, so the search has to see
    # the same wall the client fences the hero with; otherwise a corner of the
    # map scores as the widest space there is.
    diamond = walkable_diamond(scene)
    inside = Image.new("L", mask.size, 0)
    ImageDraw.Draw(inside).polygon([
        (diamond["x"], diamond["y"] - diamond["halfHeight"]),
        (diamond["x"] + diamond["halfWidth"], diamond["y"]),
        (diamond["x"], diamond["y"] + diamond["halfHeight"]),
        (diamond["x"] - diamond["halfWidth"], diamond["y"]),
    ], fill=255)
    depth = clearance_depth(ImageChops.lighter(mask, ImageChops.invert(inside)))
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512

    def clearance(cell: tuple[int, int]) -> int:
        row, column = cell
        x = origin_x + (column - row) * TILE_WIDTH // 2 - left + TILE_WIDTH // 2
        y = origin_y + (column + row) * TILE_HEIGHT // 2 - top + TILE_HEIGHT // 2
        row_index = min(depth.shape[0] - 1, max(0, y // CLEARANCE_STRIDE))
        column_index = min(depth.shape[1] - 1, max(0, x // CLEARANCE_STRIDE))
        return int(depth[row_index, column_index])

    # The clearance sample is coarse, so the widest cell can still have a wall
    # pixel on its exact centre.  A spawn there leaves the hero standing in the
    # art, so only cells with a clear centre are allowed to win.
    def centre_clear(cell: tuple[int, int]) -> bool:
        row, column = cell
        x = origin_x + (column - row) * TILE_WIDTH // 2 - left + TILE_WIDTH // 2
        y = origin_y + (column + row) * TILE_HEIGHT // 2 - top + TILE_HEIGHT // 2
        if not (0 <= x < mask.width and 0 <= y < mask.height):
            return False
        return mask.crop((x - 4, y - 4, x + 5, y + 5)).getextrema()[1] <= 127

    # Stay near the middle of the area - an open corner would otherwise win - and
    # take the widest cell of that middle band.
    near_middle = [cell for cell in candidates
                   if abs(cell[1] - middle_x) <= width / 4
                   and abs(cell[0] - middle_y) <= height / 4]
    clear_middle = [cell for cell in near_middle if centre_clear(cell)]
    clear_any = [cell for cell in candidates if centre_clear(cell)]
    pool = clear_middle or clear_any or near_middle or candidates
    row, column = max(pool, key=lambda cell: (clearance(cell), to_middle(cell)))
    return column, row


def spawn_anchor_from_collision(scene: tristram.Scene,
                                mask: Image.Image) -> tuple[int, int]:
    """The clear cell nearest the middle of the mask's largest open region.

    A trimmed cave can leave floor cells only as thin rims under wall art, so
    the floor-cell search has no clear centre to stand on.  The exported mask is
    the ground the hero actually walks, so its largest open run is the region to
    start in; the cell with a clear centre nearest the middle wins.
    """
    width, height = scene.width, scene.height
    count = width * height
    walls = wall_cells(scene.layers, count)
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512

    def centre(cell: tuple[int, int]) -> tuple[int, int]:
        row, column = cell
        return (origin_x + (column - row) * TILE_WIDTH // 2 - left + TILE_WIDTH // 2,
                origin_y + (column + row) * TILE_HEIGHT // 2 - top + TILE_HEIGHT // 2)

    def clear(cell: tuple[int, int]) -> bool:
        x, y = centre(cell)
        if not (0 <= x < mask.width and 0 <= y < mask.height):
            return False
        return mask.crop((x - 4, y - 4, x + 5, y + 5)).getextrema()[1] <= 127

    walkable = [index not in walls and clear(divmod(index, width))
                for index in range(count)]
    way_cells: set[int] = set()
    for way in getattr(scene, "campaign_ways", ()):
        column = int(round(way["x"]))
        row = int(round(way["y"]))
        if not (0 <= column < width and 0 <= row < height):
            continue
        cell = row * width + column
        if walkable[cell]:
            way_cells.add(cell)
            continue
        for radius in range(1, 9):
            found = None
            for near_row in range(max(0, row - radius), min(height, row + radius + 1)):
                for near_column in range(max(0, column - radius),
                                         min(width, column + radius + 1)):
                    near = near_row * width + near_column
                    if walkable[near]:
                        found = near
                        break
                if found is not None:
                    break
            if found is not None:
                way_cells.add(found)
                break
    region = [-1] * count
    best_cells: list[int] = []
    fallback_cells: list[int] = []
    for index in range(count):
        if not walkable[index] or region[index] >= 0:
            continue
        region[index] = index
        stack = [index]
        cells = [index]
        has_way = index in way_cells
        while stack:
            current = stack.pop()
            row, column = divmod(current, width)
            for next_row, next_column in ((row - 1, column), (row + 1, column),
                                          (row, column - 1), (row, column + 1)):
                if not (0 <= next_row < height and 0 <= next_column < width):
                    continue
                neighbour = next_row * width + next_column
                if not walkable[neighbour] or region[neighbour] >= 0:
                    continue
                region[neighbour] = index
                stack.append(neighbour)
                cells.append(neighbour)
                has_way = has_way or neighbour in way_cells
        if len(cells) > len(fallback_cells):
            fallback_cells = cells
        if has_way and len(cells) > len(best_cells):
            best_cells = cells
    if not best_cells:
        best_cells = fallback_cells
    if not best_cells:
        return width // 2, height // 2
    middle_x, middle_y = (width - 1) / 2, (height - 1) / 2
    candidates = [divmod(index, width) for index in best_cells]
    near_middle = [cell for cell in candidates
                   if abs(cell[1] - middle_x) <= width / 4
                   and abs(cell[0] - middle_y) <= height / 4]
    pool = near_middle or candidates
    row, column = max(pool, key=lambda cell: (-abs(cell[1] - middle_x)
                                              - abs(cell[0] - middle_y)))
    return column, row


def spawn_point(scene: tristram.Scene, spawn_cell: tuple[int, int]) -> dict[str, float]:
    """The middle of a cell, in the exported image's pixel space.

    The spawn depends on the collision mask, while the mask for a footprint world
    is built out of the wall layout, so the layout is assembled first and its
    spawn filled in once the mask exists.
    """
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    half_step_x = TILE_WIDTH // 2
    half_step_y = TILE_HEIGHT // 2
    spawn_column, spawn_row = spawn_cell
    return {
        "x": origin_x + (spawn_column - spawn_row) * half_step_x - left + half_step_x,
        "y": origin_y + (spawn_column + spawn_row) * half_step_y - top + half_step_y,
    }


def is_water_art(tile: tristram.Tile, palette: list[tuple[int, int, int, int]]) -> bool:
    """Whether a wall-layer tile is really the preset's flat water marker.

    A town lists its river's water tiles in the wall layer as well as painting
    the bed on the floor.  Packed as props they stand as bright blue diamonds on
    the bank, so an area whose stream is painted on the ground drops them: the
    water is already there, and the collision mask keeps the hero out of it.
    """
    image, _ = tristram.render_wall_sprite(tile, palette)
    colours = image.convert("RGBA").getcolors(maxcolors=1 << 16)
    if not colours:
        return False
    # The tile's own diamond is what is left once the transparent share of its
    # cell is set aside: judge the paint, not the margin around it.
    opaque = [(count, colour) for count, colour in colours if colour[3] > 0]
    if not opaque:
        return False
    total = sum(count for count, _ in opaque)
    count, (red, green, blue, alpha) = max(opaque, key=lambda entry: entry[0])
    if alpha == 0 or count / total < 0.9:
        return False
    return blue > 90 and blue > red + 40 and blue > green + 10


def export_walls(scene: tristram.Scene, catalogue: dict[tuple[int, int, int], tristram.Tile],
                 palette: list[tuple[int, int, int, int]],
                 spawn_cell: tuple[int, int],
                 source: Path,
                 drop_water_art: bool = False,
                 wall_lift: int = tristram.WALL_Y_OFFSET,
                 object_points: tuple[tuple[float, float, float, float], ...] = (),
                 thatch_roof_share: float | None = None,
                 roof_merge_distance: int = 1,
                 roof_min_cells: int = 1,
                 hut_plots: tuple[tuple[int, int, int, int, int], ...] = (),
                 preset_diamond: bool = False,
                 ) -> tuple[Image.Image, dict]:
    """Pack every upper-wall tile once and list the cells that use it.

    Orientation 15 marks a roof: the thatch a hut hangs over its own floor.  It
    is a full-height sprite like any other upper wall, so it is packed here, but
    it is not drawn at its own cell's depth.  Sorting a roof by its own cell
    puts the hut's front wall over the thatch, which reads as a roof sunk into
    the house, so every roof cell takes the depth of the front-most cell of the
    cluster of touching roofs it belongs to.  The cluster id travels with the
    instance as well, so the client can lift one hut's roof while the hero is
    standing under it.
    """
    left, top, width, height = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512

    water_keys: dict[tuple[int, int, int], bool] = {}
    marker_keys: dict[tuple[int, int, int], bool] = {}
    clearing = getattr(scene, "clearing", None)
    # The clear ring around a spec's overlays: every cell within it that the
    # overlay does not own is left without props.
    entrance_clear = getattr(scene, "entrance_clear", None)
    overlay_cells = getattr(scene, "overlay_cells", None)
    entrance_ring: set[tuple[int, int]] | None = None
    if entrance_clear and overlay_cells:
        entrance_ring = set()
        for column, row in overlay_cells:
            for offset_column in range(-entrance_clear, entrance_clear + 1):
                for offset_row in range(-entrance_clear, entrance_clear + 1):
                    cell = (column + offset_column, row + offset_row)
                    if cell not in overlay_cells:
                        entrance_ring.add(cell)
    roof_scores: dict[tuple[int, int, int], float] = {}

    def thatch_share(key: tuple[int, int, int], tile: tristram.Tile) -> float:
        cached = roof_scores.get(key)
        if cached is not None:
            return cached
        sprite, _ = tristram.render_wall_sprite(tile, palette)
        pixels = [pixel for pixel in sprite.getdata() if pixel[3] > 80]
        if not pixels:
            roof_scores[key] = 0.0
            return 0.0
        thatch = sum(
            1 for red, green, blue, alpha in pixels
            if 70 <= red <= 230 and 50 <= green <= 190 and 15 <= blue <= 140
            and red > green + 4 and green > blue + 8 and red - blue > 25
        )
        roof_scores[key] = thatch / len(pixels)
        return roof_scores[key]

    placements_by_cell: list[tuple[float, float, tuple[int, int, int], int, int, bool]] = []
    for layer in scene.layers:
        if layer.kind != "wall" or not layer.orientations:
            continue
        for index, cell in enumerate(layer.cells):
            if cell & 0x80000000 or cell & 0xFF == 0:
                continue
            orientation = layer.orientations[index] & 0xFF
            # A lower wall is drawn beneath the floor, never on it.
            if orientation >= 16:
                continue
            key = tristram.cell_key(cell, orientation)
            # An invisible-wall tile carries no blocks, so it has no sprite to
            # pack; the barrier it stands for is already in the collision mask.
            tile = catalogue.get(key)
            if not tile or not tile.blocks:
                continue
            # The cairn preset carries a solid green diamond where the portal
            # stands.  It is a marker for the engine, not scenery, so it must
            # not be packed as a wall.
            if key not in marker_keys:
                marker = tristram.render_wall_sprite(tile, palette, wall_lift)[0]
                pixels = [pixel for pixel in marker.getdata() if pixel[3] > 80]
                marker_keys[key] = bool(pixels) and sum(
                    1 for red, green, blue, alpha in pixels
                    if red <= 12 and 88 <= green <= 108 and 67 <= blue <= 87
                ) / len(pixels) >= 0.6
            if marker_keys[key]:
                continue
            if drop_water_art:
                if key not in water_keys:
                    water_keys[key] = is_water_art(tile, palette)
                if water_keys[key]:
                    continue
            column, row = index % scene.width, index // scene.width
            if clearing is not None:
                clear_column, clear_row, clear_radius = clearing
                if ((column - clear_column) ** 2 + (row - clear_row) ** 2
                        <= clear_radius ** 2):
                    continue
            if entrance_ring is not None and (column, row) in entrance_ring:
                continue
            is_roof = orientation == 15
            if not is_roof and thatch_roof_share is not None:
                is_roof = thatch_share(key, tile) >= thatch_roof_share
            placements_by_cell.append((float(row + column), float(column), key, column, row,
                                       is_roof))
    placements_by_cell.sort(key=lambda entry: entry[:2])

    # Roofs are overhead, so a hut's thatch has to draw above every wall of that
    # hut instead of interleaving with them, and the roof of one hut has to come
    # off as a whole when the hero walks in.  Touching roof cells are one hut.
    roof_cells = {(column, row) for _, _, _, column, row, roof
                  in placements_by_cell if roof}
    # Collect touching roofs, then join clusters that are only a small gap apart.
    # A dock's canopy is often painted in strips with a cell or two of air
    # between them, and a table or two of furniture can look like a roof.
    raw_huts: list[set[tuple[int, int]]] = []
    seen_cells: set[tuple[int, int]] = set()
    for cell in sorted(roof_cells):
        if cell in seen_cells:
            continue
        cluster: set[tuple[int, int]] = set()
        stack = [cell]
        seen_cells.add(cell)
        while stack:
            column, row = stack.pop()
            cluster.add((column, row))
            if roof_merge_distance <= 1:
                neighbours = ((column - 1, row), (column + 1, row),
                              (column, row - 1), (column, row + 1))
            else:
                neighbours = ((column + dc, row + dr)
                              for dc in range(-roof_merge_distance, roof_merge_distance + 1)
                              for dr in range(-roof_merge_distance, roof_merge_distance + 1)
                              if dc or dr)
            for neighbour in neighbours:
                if neighbour in roof_cells and neighbour not in seen_cells:
                    seen_cells.add(neighbour)
                    stack.append(neighbour)
        raw_huts.append(cluster)
    hut_of: dict[tuple[int, int], int] = {}
    hut_base: dict[int, float] = {}
    for cluster in raw_huts:
        if len(cluster) < roof_min_cells:
            continue
        hut = len(hut_base)
        base = 0.0
        for column, row in cluster:
            hut_of[(column, row)] = hut
            base = max(base, float(origin_y + (column + row) * TILE_HEIGHT // 2 - top + TILE_HEIGHT))
        hut_base[hut] = base
    roof_cells = set(hut_of)

    sprites: dict[tuple[int, int, int], Image.Image] = {}
    boxes: dict[tuple[int, int, int], tuple[int, int, int, int]] = {}
    for _, _, key, _, _, _ in placements_by_cell:
        if key in sprites:
            continue
        tile = catalogue[key]
        # A north corner wall is two DT1 tiles: the cell names the right part
        # and the game draws the matching left part with it.  Pack both in one
        # sprite or every cave corner loses its left wall face.
        sibling = tristram.north_corner_left(tile, catalogue)
        sprite, bbox = tristram.render_wall_sprite(tile, palette, wall_lift, sibling)
        sprites[key] = sprite
        boxes[key] = bbox

    # DS1 objects use the same extracted DCC props as the game. Pack them next
    # to the tile strips so the client can depth-sort the original scenery with
    # walls instead of drawing generic replacement props at runtime.
    object_palette = tristram.load_object_palette(source, palette)
    object_sprites = tristram.build_object_sprites(scene, source, object_palette)
    object_sprites.extend(tile_prop_objects(scene, source, palette))
    atlas_width = max(1024, max((sprite.image.width for sprite in object_sprites), default=0))
    positions: dict[tuple[int, int, int], tuple[int, int]] = {}
    cursor_x = cursor_y = row_height = 0
    for key, sprite in sorted(sprites.items(), key=lambda item: (-item[1].height, -item[1].width, item[0])):
        if cursor_x + sprite.width > atlas_width:
            cursor_x = 0
            cursor_y += row_height
            row_height = 0
        positions[key] = (cursor_x, cursor_y)
        cursor_x += sprite.width
        row_height = max(row_height, sprite.height)
    object_positions: list[tuple[int, int]] = []
    for sprite in object_sprites:
        if cursor_x + sprite.image.width > atlas_width:
            cursor_x = 0
            cursor_y += row_height
            row_height = 0
        object_positions.append((cursor_x, cursor_y))
        cursor_x += sprite.image.width
        row_height = max(row_height, sprite.image.height)

    if sprites or object_sprites:
        atlas = Image.new("RGBA", (atlas_width, cursor_y + row_height), (0, 0, 0, 0))
        for key, sprite in sprites.items():
            atlas.alpha_composite(sprite, positions[key])
        for sprite, position in zip(object_sprites, object_positions):
            atlas.alpha_composite(sprite.image, position)
    else:
        # A preset whose walls are all lower walls (the Arcane Sanctuary) has no
        # depth-sorted strips; keep a 1x1 atlas so the client can still load it.
        atlas = Image.new("RGBA", (1, 1), (0, 0, 0, 0))

    instances = []
    for order, (_, _, key, column, row, roof) in enumerate(placements_by_cell):
        x0, y0, sprite_width, sprite_height = boxes[key]
        atlas_x, atlas_y = positions[key]
        tile_x = origin_x + (column - row) * TILE_WIDTH // 2
        tile_y = origin_y + (column + row) * TILE_HEIGHT // 2
        instance = {
            "x": tile_x - left + x0,
            "y": tile_y - top + y0,
            "w": sprite_width,
            "h": sprite_height,
            "sx": atlas_x,
            "sy": atlas_y,
            "depth": tile_y - top + TILE_HEIGHT,
            "order": order,
        }
        if roof and (column, row) in hut_of:
            hut = hut_of[(column, row)]
            instance["roof"] = 1
            instance["hut"] = hut
            instance["depth"] = hut_base[hut]
            # The cell's diamond centre, in the layout's pixel space, so the
            # client can tell whether the hero is standing under this roof.
            instance["hx"] = tile_x - left + TILE_WIDTH // 2
            instance["hy"] = tile_y - top + TILE_HEIGHT // 2
            # Roof cells with roofs on all four sides are the hut's inside.  The
            # client takes a hut's roof off only for those, so brushing past the
            # eaves on the street does not make a roof flicker.
            inside = all((column + dc, row + dr) in roof_cells
                         for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)))
            if inside:
                instance["core"] = 1
        instances.append(instance)

    # A DS1 can stack wall layers on one cell, such as a temple's lower wall
    # and its upper wall.  The upper layer's sprite sits higher on screen, so
    # the client's foot sort would draw it behind the lower layer.  Give every
    # wall in a stacked cell the same base depth; their order keeps the layer
    # order.
    stacked_walls: dict[tuple[int, int], list[dict]] = {}
    for (_, _, _, column, row, roof), instance in zip(placements_by_cell, instances):
        if roof:
            continue
        stacked_walls.setdefault((column, row), []).append(instance)
    for group in stacked_walls.values():
        if len(group) < 2:
            continue
        sort_y = max(item["y"] + item["h"] for item in group)
        for item in group:
            item["sortY"] = sort_y

    for index, (sprite, (atlas_x, atlas_y)) in enumerate(zip(object_sprites, object_positions)):
        x = sprite.x - left
        y = sprite.y - top
        # A preset can place an object's art off the thing its picture belongs
        # to; a named object is then centred on the map point it belongs on.
        for point_column, point_row, centre_x, centre_y in object_points:
            if abs(sprite.column - point_column) <= 0.01 and abs(sprite.row - point_row) <= 0.01:
                x = centre_x - sprite.image.width / 2
                y = centre_y - sprite.image.height / 2
                break
        instances.append({
            "x": x,
            "y": y,
            "w": sprite.image.width,
            "h": sprite.image.height,
            "sx": atlas_x,
            "sy": atlas_y,
            "depth": origin_y - top + (sprite.row + sprite.column) * TILE_HEIGHT / 2 + TILE_HEIGHT,
            "order": len(placements_by_cell) + index,
        })

    hut_boxes: dict[int, list[tuple[int, int]]] = {}
    for cell, hut in hut_of.items():
        hut_boxes.setdefault(hut, []).append(cell)

    half_step_x = TILE_WIDTH // 2
    half_step_y = TILE_HEIGHT // 2
    walkable = walkable_diamond(scene)
    if preset_diamond:
        walkable = preset_level_diamond(scene)

    # Where the hero starts, in the same pixel space: the middle of a cell that
    # belongs to the level's largest walkable region.
    spawn = spawn_point(scene, spawn_cell)

    layout = {
        "atlasWidth": atlas.width,
        "atlasHeight": atlas.height,
        "backdropWidth": width,
        "backdropHeight": height,
        "imageWidth": width,
        "imageHeight": height,
        "tileWidth": TILE_WIDTH,
        "tileHeight": TILE_HEIGHT,
        "walkable": walkable,
        "spawn": spawn,
        "preset": preset_diamond,
        "instances": instances,
        # Cell (0, 0)'s centre, so the client can read the hero's own cell back
        # out of his map pixel and tell whether he stands inside a building.
        "cellOrigin": {
            "x": origin_x - left + TILE_WIDTH // 2,
            "y": origin_y - top + TILE_HEIGHT // 2,
        },
        # Every roofed building's plot, in cells.  A generated hut's roof comes
        # off only while the hero stands under a core roof cell, so brushing
        # past an eave or a merged block does not strip roofs from the street.
        # Explicit plot boxes are marked box and lift across the whole box, as
        # the palace courtyard needs.
        "huts": [
            {
                "hut": hut,
                "column0": min(box[0] for box in hut_boxes[hut]),
                "column1": max(box[0] for box in hut_boxes[hut]),
                "row0": min(box[1] for box in hut_boxes[hut]),
                "row1": max(box[1] for box in hut_boxes[hut]),
            }
            for hut in sorted(hut_boxes)
        ] + [
            {
                "hut": hut,
                "column0": column0,
                "column1": column1,
                "row0": row0,
                "row1": row1,
                "box": True,
            }
            for hut, column0, row0, column1, row1 in hut_plots
        ],
        "ways": [
            {
                "x": origin_x + (way["x"] - way["y"]) * TILE_WIDTH / 2 - left + TILE_WIDTH / 2,
                "y": origin_y + (way["x"] + way["y"]) * TILE_HEIGHT / 2 - top + TILE_HEIGHT / 2,
                **({"area": way["area"]} if "area" in way else {}),
                **{key: way[key] for key in ("name", "quiet", "stair", "walkIn", "native", "keepDoor", "hideSeamWall", "rampWidth", "keepWalls")
                   if key in way},
                **({"torch": True} if way.get("torch") else {}),
            }
            for way in getattr(scene, "campaign_ways", [])
        ],
    }
    return atlas, layout


def draw_diamond(draw: ImageDraw.ImageDraw, tile_x: int, tile_y: int) -> None:
    """Fill one isometric cell footprint in a mask's pixel space."""
    draw.polygon([
        (tile_x + TILE_WIDTH // 2, tile_y),
        (tile_x + TILE_WIDTH, tile_y + TILE_HEIGHT // 2),
        (tile_x + TILE_WIDTH // 2, tile_y + TILE_HEIGHT),
        (tile_x, tile_y + TILE_HEIGHT // 2),
    ], fill=255)


# Chunk folders whose areas are natural terrain: trees, rocks and clifftops.  There a
# DS1 wall cell only means "something stands here", and its art covers part of the
# diamond, so filling the whole diamond stops the hero on open grass a cell away from
# the tree.  Dungeons, tombs and towns keep cell-sized walls whose sprite seams would
# let a hero squeeze through if the mask followed the art, so only open ground is
# art-shaped.
OPEN_GROUND_FOLDERS = frozenset({"outdoors", "jungle", "mesa", "lava", "siege", "mountaintop"})
# In open ground a cell whose art nearly fills the diamond is solid wall to wall.
CELL_SOLID_SHARE = 0.85
# How far off a world's flat water colour still counts as water.
WATER_COLOUR_TOLERANCE = 6
# The dithered ice around deep water throws stray pixels of the water colour;
# a pool has to be at least this many pixels wide to count as water.
WATER_SPECKLE_RADIUS = 3
# A ramp a sea wall would otherwise seal: the treads stay open along a line this
# wide, and the landing at the foot of the ramp opens out to this radius.
OPEN_RAMP_WIDTH = 74
OPEN_RAMP_LANDING = 50
# How much of a cell's diamond open water has to cover before the whole cell is sea.
# A quay's reflection band is a tenth of its cell, and a stray shimmer pixel is
# none of one, so this sits between the two.
WATER_CELL_SHARE = 0.02
# Alpha a wall sprite needs before its pixels count as something in the way.
WALL_ART_ALPHA = 96
# The hero's body stops this far short of the art, so it never clips into it.
WALL_BODY_MARGIN = 6

_CELL_DIAMOND: Image.Image | None = None


def cell_diamond() -> Image.Image:
    """Mask of one isometric cell, matching ``draw_diamond``."""
    global _CELL_DIAMOND
    if _CELL_DIAMOND is None:
        diamond = Image.new("L", (TILE_WIDTH, TILE_HEIGHT), 0)
        ImageDraw.Draw(diamond).polygon([
            (TILE_WIDTH // 2, 0),
            (TILE_WIDTH, TILE_HEIGHT // 2),
            (TILE_WIDTH // 2, TILE_HEIGHT),
            (0, TILE_HEIGHT // 2),
        ], fill=255)
        _CELL_DIAMOND = diamond
    return _CELL_DIAMOND


def wall_cell_stamp(tile: tristram.Tile,
                    palette: list[tuple[int, int, int, int]]) -> tuple[Image.Image, float]:
    """Wall pixels a tile paints inside its own cell, and the share of the cell it hides."""
    pad = 256
    canvas = Image.new("RGBA", (TILE_WIDTH + pad * 2, TILE_HEIGHT + pad * 2), (0, 0, 0, 0))
    tristram.draw_tile(canvas, tile, pad, pad, palette)
    cell = canvas.crop((pad, pad, pad + TILE_WIDTH, pad + TILE_HEIGHT))
    art = cell.getchannel("A").point(lambda alpha: 255 if alpha > WALL_ART_ALPHA else 0)
    stamp = ImageChops.multiply(art, cell_diamond())
    hidden = stamp.histogram()[255] / (TILE_WIDTH * TILE_HEIGHT / 2)
    grown = stamp.filter(ImageFilter.MaxFilter(2 * WALL_BODY_MARGIN + 1))
    return ImageChops.darker(grown, cell_diamond()), hidden


def is_open_ground(spec: WorldSpec) -> bool:
    """Whether an area is outdoor terrain rather than a built interior."""
    if spec.area in RAW_SEED_COLLISION_AREAS:
        return False
    # An out room has no chunk at all: it is plain generated ground, so it never
    # makes a field an interior.
    return all(chunk.split("/")[3] in OPEN_GROUND_FOLDERS for chunk in spec.chunks if chunk)


def water_collision(ground: Image.Image, colour: tuple[int, int, int]) -> Image.Image:
    """Mask of the flat water colour in a rendered ground.

    Deep water is drawn as one unshaded colour, so the exact art colour is a
    reliable shoreline; the bridge planks painted over it are timber and stay
    open.  The shore's blend tiles are slightly off the flat colour and stay
    walkable, which is where the hero's feet belong.
    """
    ground = ground.convert("RGB")
    difference = ImageChops.difference(ground, Image.new("RGB", ground.size, colour))
    near: Image.Image | None = None
    for band in difference.split():
        band = band.point(lambda value: 255 if value <= WATER_COLOUR_TOLERANCE else 0)
        near = band if near is None else ImageChops.multiply(near, band)
    assert near is not None
    # An opening keeps the pools and drops the speckle the ice texture shows in
    # the water's own colour, which would otherwise be invisible bumps all over
    # the walkable shore.
    speck = 2 * WATER_SPECKLE_RADIUS + 1
    return near.filter(ImageFilter.MinFilter(speck)).filter(ImageFilter.MaxFilter(speck))


def water_cell_collision(scene: tristram.Scene, ground: Image.Image,
                         colour: tuple[int, int, int]) -> Image.Image:
    """Whole cells that hold open water, stamped as their own diamonds.

    A harbour is drawn as one flat sheet, but the drop in front of a quay is
    painted into the water cells as well: the wall's stone face and its
    reflection, neither of them the water colour.  A mask of the flat colour
    therefore stops short of the stone lip and leaves the hero walking out onto
    the water's own reflection.  A cell that holds any water is a sea cell, and
    the cell in front of a quay - the face and reflection - belongs to the drop
    too, so the invisible wall stands where the stone pavement ends.
    """
    left, top, width, height = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    near = water_collision(ground, colour)
    diamond = cell_diamond()
    sea: set[tuple[int, int]] = set()
    for row in range(scene.height):
        for column in range(scene.width):
            tile_x = origin_x + (column - row) * TILE_WIDTH // 2 - left
            tile_y = origin_y + (column + row) * TILE_HEIGHT // 2 - top
            cell = (max(0, tile_x), max(0, tile_y),
                    min(width, tile_x + TILE_WIDTH), min(height, tile_y + TILE_HEIGHT))
            if cell[2] <= cell[0] or cell[3] <= cell[1]:
                continue
            share = ImageChops.multiply(
                near.crop(cell),
                diamond.crop((cell[0] - tile_x, cell[1] - tile_y,
                              cell[2] - tile_x, cell[3] - tile_y)),
            )
            covered = share.histogram()[255]
            if not covered or covered / (TILE_WIDTH * TILE_HEIGHT / 2) < WATER_CELL_SHARE:
                continue
            sea.add((column, row))
    quay = set(sea)
    for column, row in sea:
        for neighbour in ((column - 1, row), (column + 1, row),
                          (column, row - 1), (column, row + 1)):
            quay.add(neighbour)
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    for column, row in quay:
        if not (0 <= column < scene.width and 0 <= row < scene.height):
            continue
        draw_diamond(draw,
                     origin_x + (column - row) * TILE_WIDTH // 2 - left,
                     origin_y + (column + row) * TILE_HEIGHT // 2 - top)
    return mask


def floor_void_mask(scene: tristram.Scene) -> Image.Image:
    """Cells with no floor art at all, as solid rock.

    The black rock a preset keeps outside its rooms carries no floor tile, so
    nothing is drawn there; leaving it open would let the hero walk out of the
    level and stand in the transparent void.
    """
    left, top, width, height = crop_origin(scene)
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    covered = floor_cells(scene.layers, scene.width * scene.height)
    for index, painted in enumerate(covered):
        if painted:
            continue
        column, row = index % scene.width, index // scene.width
        draw_diamond(draw, origin_x + (column - row) * TILE_WIDTH // 2 - left,
                     origin_y + (column + row) * TILE_HEIGHT // 2 - top)
    return mask


def wall_footprint_collision(scene: tristram.Scene,
                             catalogue: dict[tuple[int, int, int], tristram.Tile],
                             palette: list[tuple[int, int, int, int]]) -> Image.Image:
    """Every wall's drawn pixels inside its own cell, and nothing else.

    Each upper wall is the sprite the atlas packs, drawn at its placement; the
    part standing on *its* cell is that wall's footprint, so the mask is the art
    instead of a guess about how much of a cell it covers.  The tall face a wall
    raises over the cells diagonally behind it is deliberately not included: the
    client depth-sorts the hero against those strips, so that floor is meant to
    be walked on, and clipping each sprite to its own cell keeps the mask on the
    ground the wall actually occupies.  The hero's body radius is the client's
    nine-point probe, so no margin is baked in here.
    """
    left, top, width, height = crop_origin(scene)
    mask = Image.new("L", (width, height), 0)
    solid = Image.new("L", (TILE_WIDTH, TILE_HEIGHT), 255)
    diamond = cell_diamond()
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    stamps: dict[tuple[int, int, int], Image.Image] = {}
    marker_keys: dict[tuple[int, int, int], bool] = {}
    for layer in scene.layers:
        if layer.kind != "wall" or not layer.orientations:
            continue
        for index, cell in enumerate(layer.cells):
            if cell & 0x80000000 or cell & 0xFF == 0:
                continue
            orientation = layer.orientations[index] & 0xFF
            # A roof hangs over the floor and a lower wall is drawn beneath it;
            # neither stands on the ground the hero walks on.
            if orientation >= 16 or orientation == 15:
                continue
            key = tristram.cell_key(cell, orientation)
            tile = catalogue.get(key)
            # A cell whose tile paints no block stands on nothing, so it blocks
            # nothing; the Jail's presets carry a few of these empty wall cells.
            if tile is None or not tile.blocks:
                continue
            # Match export_walls: the green engine marker tiles are not drawn as
            # scenery, so their clipped art must not become an invisible wall.
            if key not in marker_keys:
                sprite, _ = tristram.render_wall_sprite(tile, palette)
                pixels = [pixel for pixel in sprite.getdata() if pixel[3] > 80]
                marker_keys[key] = bool(pixels) and sum(
                    1 for red, green, blue, alpha in pixels
                    if red <= 12 and 88 <= green <= 108 and 67 <= blue <= 87
                ) / len(pixels) >= 0.6
            if marker_keys[key]:
                continue
            drawn_in_cell = stamps.get(key)
            if drawn_in_cell is None:
                sprite, (x0, y0, _, _) = tristram.render_wall_sprite(tile, palette)
                drawn = sprite.getchannel("A").point(lambda alpha: 255 if alpha > 0 else 0)
                in_cell = Image.new("L", (TILE_WIDTH, TILE_HEIGHT), 0)
                in_cell.paste(drawn, (x0, y0), drawn)
                drawn_in_cell = stamps[key] = ImageChops.multiply(in_cell, diamond)
            if drawn_in_cell.getbbox() is None:
                continue
            column, row = index % scene.width, index // scene.width
            tile_x = origin_x + (column - row) * TILE_WIDTH // 2 - left
            tile_y = origin_y + (column + row) * TILE_HEIGHT // 2 - top
            mask.paste(solid, (tile_x, tile_y), drawn_in_cell)
    # The wall art's alpha is dithered, so a floor a preset paints with a wall
    # tile leaves a scatter of one- and two-pixel specks across the ground.  A
    # speck is not a wall, but the hero's body cannot pass between two of them:
    # the scatter sealed every room of the Catacombs.
    return drop_wall_specks(mask)


#: A blocked pixel with this many blocked neighbours or fewer is a dot of the
#: art's dither, not a wall.  A wall's straight edge keeps six and its corner
#: keeps three, so no wall is narrowed by even one pixel.
SPECK_NEIGHBOURS = 2


def drop_wall_specks(mask: Image.Image) -> Image.Image:
    """Clear the one- and two-pixel dots the wall art's dither leaves behind."""
    blocked = np.asarray(mask, dtype=np.uint8) > 127
    padded = np.pad(blocked, 1, mode="constant", constant_values=False)
    neighbours = np.zeros(blocked.shape, dtype=np.uint8)
    for row in range(3):
        for column in range(3):
            neighbours += padded[row:row + blocked.shape[0], column:column + blocked.shape[1]]
    specks = blocked & (neighbours <= SPECK_NEIGHBOURS)
    if not specks.any():
        return mask
    return Image.fromarray(((blocked & ~specks) * 255).astype(np.uint8), "L")


def audit_floor_collision(art: Image.Image, solid: Image.Image,
                          scene: tristram.Scene) -> None:
    """Report floor cells the finished mask blocks, and which of them are art.

    A wall sprite is taller than its cell and leans over the cells above it, so a
    floor cell the art covers is genuinely solid.  A blocked floor cell the art
    does *not* cover means the mask grew somewhere the picture shows no wall,
    which is the only kind of block this audit treats as wrong.
    """
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    # The audit looks one pixel inside the cell: neighbouring diamonds share
    # their rim, so a void cell's outline would otherwise read as a block on the
    # floor cell next to it.
    diamond = cell_diamond().filter(ImageFilter.MinFilter(3))
    covered = floor_cells(scene.layers, scene.width * scene.height)
    blocked = solid.load()
    art_pixels = art.load()
    area = diamond.histogram()[255]
    overhang = []
    unexplained = 0
    centre_blocked = 0
    for index, painted in enumerate(covered):
        if not painted:
            continue
        column, row = index % scene.width, index // scene.width
        tile_x = origin_x + (column - row) * TILE_WIDTH // 2 - left
        tile_y = origin_y + (column + row) * TILE_HEIGHT // 2 - top
        cell_art = ImageChops.multiply(
            art.crop((tile_x, tile_y, tile_x + TILE_WIDTH, tile_y + TILE_HEIGHT)), diamond)
        cell_solid = ImageChops.multiply(
            solid.crop((tile_x, tile_y, tile_x + TILE_WIDTH, tile_y + TILE_HEIGHT)), diamond)
        stray = ImageChops.subtract(cell_solid, cell_art).histogram()[255]
        unexplained += stray
        covered_share = cell_solid.histogram()[255] / area
        centre_x = min(solid.width - 1, tile_x + TILE_WIDTH // 2)
        centre_y = min(solid.height - 1, tile_y + TILE_HEIGHT // 2)
        if blocked[centre_x, centre_y] > 127:
            centre_blocked += 1
        if cell_art.histogram()[255] > 0:
            overhang.append((covered_share, column, row))
    overhang.sort(reverse=True)
    print(f"  collision audit: {sum(covered)} floor cells, "
          f"{len(overhang)} under wall art (of which {centre_blocked} lose their centre), "
          f"{unexplained} blocked pixels with no wall art over them")
    for share, column, row in overhang[:8]:
        print(f"    column {column:2d} row {row:2d}: {share * 100:5.1f}% of the cell under wall art")


def export_collision(scene: tristram.Scene,
                     catalogue: dict[tuple[int, int, int], tristram.Tile],
                     palette: list[tuple[int, int, int, int]],
                     block_full_cells: bool) -> Image.Image:
    left, top, width, height = crop_origin(scene)
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    solid = Image.new("L", (TILE_WIDTH, TILE_HEIGHT), 255)
    stamps: dict[tuple[int, int, int], tuple[Image.Image, float]] = {}
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512

    # The walls of a roofed hut.  Its doorway is painted as a gap in that wall
    # art, so those cells are stamped by their art instead of as whole cells:
    # the hero walks in through the door the picture shows.  Every wall the
    # roof does not belong to stays cell-sized, which is what keeps the seams
    # between street walls tight.
    roof_cells = set()
    for layer in scene.layers:
        if layer.kind != "wall" or not layer.orientations:
            continue
        for index, cell in enumerate(layer.cells):
            if cell and not cell & 0x80000000 and cell & 0xFF \
                    and (layer.orientations[index] & 0xFF) == 15:
                roof_cells.add(index)
    carries_roof: dict[int, bool] = {}

    def hut_wall(index: int) -> bool:
        if index not in carries_roof:
            row, column = divmod(index, scene.width)
            carries_roof[index] = any(
                nr * scene.width + nc in roof_cells
                for nr in range(max(0, row - 1), min(scene.height, row + 2))
                for nc in range(max(0, column - 1), min(scene.width, column + 2))
            )
        return carries_roof[index]
    for layer in scene.layers:
        if layer.kind != "wall" or not layer.orientations:
            continue
        for index, cell in enumerate(layer.cells):
            if cell & 0x80000000 or cell & 0xFF == 0:
                continue
            orientation = layer.orientations[index] & 0xFF
            # A roof hangs over the floor and a lower wall is drawn beneath it;
            # neither stands on the ground the hero walks on.
            if orientation >= 16 or orientation == 15:
                continue
            key = tristram.cell_key(cell, orientation)
            tile = catalogue.get(key)
            if tile is None:
                continue
            stamp = stamps.get(key)
            if stamp is None:
                stamp = stamps[key] = wall_cell_stamp(tile, palette)
            column, row = index % scene.width, index // scene.width
            tile_x = origin_x + (column - row) * TILE_WIDTH // 2 - left
            tile_y = origin_y + (column + row) * TILE_HEIGHT // 2 - top
            # A wall that fills its cell blocks the cell.  Anything thinner -
            # a railing, an arch top, a rubble pile - blocks only the body it
            # paints, so open floor beside it stays walkable.  A hut wall is the
            # same rule even in a town, because its door is a gap in the art.
            if hut_wall(index) and stamp[1] < CELL_SOLID_SHARE:
                mask.paste(solid, (tile_x, tile_y), stamp[0])
            elif block_full_cells or stamp[1] >= CELL_SOLID_SHARE:
                draw_diamond(draw, tile_x, tile_y)
            else:
                mask.paste(solid, (tile_x, tile_y), stamp[0])
    # A cell with no floor is not floor: the black rock a preset keeps outside its
    # rooms must be solid, or the hero (and every monster) can walk out of the
    # level and stand in the void.
    return ImageChops.lighter(mask, floor_void_mask(scene))


def exit_seal_cells(scene: tristram.Scene,
                    collision: Image.Image | None = None) -> list[tuple[int, int]]:
    """Rim cells of the level's main walkable region: the area's exits.

    Diablo II joins an area to its neighbours through the gaps at the edge of its
    assembled chunks.  An area here is played on its own, so each of those gaps
    would walk the hero off the level.  They take the only invisible wall in the
    game, and the client draws a rock lip over them so the rim reads as the map's
    own edge; interior floor, doorways and set pieces keep the art's collision.

    A level whose floor never reaches the exported rectangle - the cloisters, the
    tomb rooms - has no gap to seal, so its exit is instead the ground nearest the
    far rim the hero can walk to, found on the exported mask at the same stride
    and with the same probes the client uses for its own crossing share.
    """
    width, height = scene.width, scene.height
    count = width * height
    covered = floor_cells(scene.layers, count)
    walls = wall_cells(scene.layers, count)
    walkable = [bool(covered[index]) and index not in walls for index in range(count)]
    best: list[int] = []
    seen = bytearray(count)
    for start in range(count):
        if not walkable[start] or seen[start]:
            continue
        seen[start] = 1
        stack, region = [start], [start]
        while stack:
            current = stack.pop()
            row, column = divmod(current, width)
            for next_row, next_column in ((row - 1, column), (row + 1, column),
                                          (row, column - 1), (row, column + 1)):
                if not (0 <= next_row < height and 0 <= next_column < width):
                    continue
                neighbour = next_row * width + next_column
                if walkable[neighbour] and not seen[neighbour]:
                    seen[neighbour] = 1
                    stack.append(neighbour)
                    region.append(neighbour)
        if len(region) > len(best):
            best = region
    seals = []
    for index in best:
        row, column = divmod(index, width)
        if row in (0, height - 1) or column in (0, width - 1):
            seals.append((column, row))
    if seals:
        return sorted(seals, key=lambda cell: (cell[1], cell[0]))
    if collision is None:
        return []
    if collision.mode != "L":
        collision = collision.convert("L")
    # Some levels never reach the exported rectangle: the monastery's cloisters
    # and the tomb rooms keep their floor inside their own walls.  Their way on is
    # the ground nearest the far rim that the hero can walk to, read off the very
    # mask the client walks on, so the crossing ring stands where the area ends
    # for him instead of over a wall he can never touch.
    mask_width, mask_height = collision.size
    loads = collision.load()
    diamond = walkable_diamond(scene)
    half_width = max(1.0, diamond["halfWidth"])
    half_height = max(1.0, diamond["halfHeight"])

    def share(x: float, y: float) -> float:
        return abs(x - diamond["x"]) / half_width + abs(y - diamond["y"]) / half_height

    def floor(x: float, y: float) -> bool:
        if share(x, y) > 1:
            return False
        for offset_x, offset_y in BODY_PROBES:
            probe_x = round(x + offset_x * BODY_CLEARANCE)
            probe_y = round(y + offset_y * BODY_CLEARANCE)
            if probe_x < 0 or probe_y < 0 or probe_x >= mask_width or probe_y >= mask_height:
                return False
            if loads[probe_x, probe_y] > 127:
                return False
        return True

    # The client's own stride (see campaignAreaDoorShare), so the sample this
    # picks is ground it can stand on too.
    stride = max(BODY_CLEARANCE * 2, -(-max(mask_width, mask_height) // 420))
    columns = mask_width // stride + 1
    rows = mask_height // stride + 1
    arrival = spawn_point(scene, spawn_anchor(scene, collision))
    start_column = min(max(round(arrival["x"] / stride), 0), columns - 1)
    start_row = min(max(round(arrival["y"] / stride), 0), rows - 1)
    if not floor(start_column * stride, start_row * stride):
        found = False
        for radius in range(1, 9):
            for offset_y in range(-radius, radius + 1):
                for offset_x in range(-radius, radius + 1):
                    column, row = start_column + offset_x, start_row + offset_y
                    if not (0 <= column < columns and 0 <= row < rows):
                        continue
                    if not floor(column * stride, row * stride):
                        continue
                    start_column, start_row, found = column, row, True
                    break
                if found:
                    break
            if found:
                break
        if not found:
            return []

    seen = bytearray(columns * rows)
    start = start_row * columns + start_column
    seen[start] = 1
    stack = [start]
    farthest = (share(start_column * stride, start_row * stride),
                start_column * stride, start_row * stride)
    while stack:
        cell = stack.pop()
        column = cell % columns
        row = (cell - column) // columns
        x, y = column * stride, row * stride
        score = share(x, y)
        if score > farthest[0]:
            farthest = (score, x, y)
        for offset_x, offset_y in BODY_STEPS:
            next_column, next_row = column + offset_x, row + offset_y
            if not (0 <= next_column < columns and 0 <= next_row < rows):
                continue
            neighbour = next_row * columns + next_column
            if seen[neighbour]:
                continue
            seen[neighbour] = 1
            if floor(next_column * stride, next_row * stride):
                stack.append(neighbour)

    # Back to the cell whose reported centre covers the ground the hero reaches
    # (the client draws the ring at x + w / 2, y + h / 2).
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    offset_x = farthest[1] + left - origin_x - TILE_WIDTH // 2
    offset_y = farthest[2] + top - origin_y - TILE_HEIGHT // 2
    column = round((offset_x / (TILE_WIDTH // 2) + offset_y / (TILE_HEIGHT // 2)) / 2)
    row = round((offset_y / (TILE_HEIGHT // 2) - offset_x / (TILE_WIDTH // 2)) / 2)
    return [(min(max(column, 0), width - 1), min(max(row, 0), height - 1))]

def clear_maze_way_stairs(collision: Image.Image, scene: tristram.Scene,
                          ways: tuple[tuple[float, float], ...]) -> int:
    """Open the stair dot each maze way stands on.

    A maze's warp stair is art the preset paints, and a few of its pixels cross
    the exact centre where the way's door dot stands.  The wall footprint then
    refuses that dot even though the stair is the way out, so a small disc is
    cleared there: the hero stands on the stair to leave, and no wall beside it
    is touched.
    """
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    draw = ImageDraw.Draw(collision)
    cleared = 0
    for way_x, way_y in ways:
        x = origin_x + (way_x - way_y) * TILE_WIDTH / 2 - left + TILE_WIDTH / 2
        y = origin_y + (way_x + way_y) * TILE_HEIGHT / 2 - top + TILE_HEIGHT / 2
        draw.ellipse((x - 24, y - 14, x + 24, y + 14), fill=0)
        cleared += 1
    return cleared


def snap_ways_to_floor(layout: dict, collision: Image.Image) -> int:
    """Move a way's dot off a wall onto the nearest open ground.

    The game joins two areas at the bridge of the room border, and that point
    can sit on the rock or timber beside the opening rather than in the gap.  A
    door dot on a blocked cell is a way nobody can take, so it steps to the
    nearest open spot the game's own grid leaves beside it.
    """
    pixels = np.asarray(collision, dtype=np.uint8)
    height, width = pixels.shape
    moved = 0
    for way in layout.get("ways", ()):
        if (way.get("rampWidth") or 0) > 2:
            # A wide ramp marker stands in the middle of its whole crossing,
            # which can be the trees between two dirt paths.  The client opens
            # that band itself instead of moving the crossing centre.
            continue
        x, y = int(way["x"]), int(way["y"])
        if 0 <= x < width and 0 <= y < height and pixels[y, x] <= 127:
            continue
        best = None
        # Some room borders are thick, and the game's join cell can sit deep
        # inside the rock: Halls of Pain's stair to the Halls of Vaught is 738
        # pixels from the nearest open cell.
        for radius in range(40, 840, 40):
            for offset in range(-radius, radius + 1, 40):
                for near_x, near_y in ((x + offset, y - radius), (x + offset, y + radius),
                                       (x - radius, y + offset), (x + radius, y + offset)):
                    if not (0 <= near_x < width and 0 <= near_y < height):
                        continue
                    if pixels[near_y, near_x] > 127:
                        continue
                    window = pixels[max(0, near_y - 16):near_y + 16,
                                    max(0, near_x - 16):near_x + 16]
                    if (window > 127).any():
                        continue
                    best = (near_x, near_y)
                    break
                if best:
                    break
            if best:
                break
        if best:
            way["x"], way["y"] = float(best[0]), float(best[1])
            moved += 1
    return moved


def raw_grid_mask(scene: tristram.Scene, blocked_units: np.ndarray,
                  size: tuple[int, int], scale: float = 1.0) -> Image.Image:
    """Paint the game's fifth-tile collision grid into image space.

    Each non-zero collision unit is one fifth of a cell diamond, so cliffs,
    wall faces and the narrow walkable stairs between them keep their exact
    game shape instead of being rounded to whole cells.
    """
    width, height = size
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    cell_x = (origin_x - left + TILE_WIDTH // 2) * scale
    cell_y = (origin_y - top + TILE_HEIGHT // 2) * scale
    unit_height, unit_width = blocked_units.shape
    step_x = TILE_WIDTH * scale / SEED_UNIT
    step_y = TILE_HEIGHT * scale / SEED_UNIT
    xs = np.arange(width, dtype=np.float32) + 0.5
    pixels = np.zeros((height, width), dtype=np.uint8)
    band = max(1, min(128, height))
    for row_start in range(0, height, band):
        row_end = min(height, row_start + band)
        ys = np.arange(row_start, row_end, dtype=np.float32) + 0.5
        dx = xs[None, :] - cell_x
        dy = ys[:, None] - cell_y
        column = np.floor(dx / step_x + dy / step_y + 2.5).astype(np.int32)
        row = np.floor(dy / step_y - dx / step_x + 2.5).astype(np.int32)
        valid = ((column >= 0) & (column < unit_width)
                 & (row >= 0) & (row < unit_height))
        column = np.clip(column, 0, max(0, unit_width - 1))
        row = np.clip(row, 0, max(0, unit_height - 1))
        solid = np.ones((row_end - row_start, width), dtype=bool)
        if unit_width and unit_height:
            solid[valid] = blocked_units[row[valid], column[valid]]
        pixels[row_start:row_end] = solid.astype(np.uint8) * 255
    return Image.fromarray(pixels, "L")


def fill_seed_blocked_trees(scene: tristram.Scene, blocked_units: np.ndarray,
                            area: str, act: int, source: Path,
                            catalogue: dict[tuple[int, int, int], tristram.Tile]) -> int:
    """Paint jungle tree walls over blocked ground left bare by the presets.

    The seed's collision grid blocks the deep forest between paths, but some
    room presets leave those blocked areas as plain grass.  Without trees the
    collision reads as invisible walls, so scatter the border tree cluster over
    the bare blocked cells, on a fixed lattice and away from the exits.
    """
    rows, columns = scene.height, scene.width
    unit_rows, unit_columns = blocked_units.shape
    if unit_rows < rows * SEED_UNIT or unit_columns < columns * SEED_UNIT:
        return 0
    blocked = (blocked_units[2::SEED_UNIT, 2::SEED_UNIT] & True)
    if blocked.shape != (rows, columns):
        return 0
    wall_layers = [index for index, layer in enumerate(scene.layers)
                   if layer.kind == "wall"]
    if not wall_layers:
        return 0
    present = np.zeros((rows, columns), dtype=bool)
    for index in wall_layers:
        cells = scene.layers[index].cells
        for row in range(rows):
            for column in range(columns):
                if cells[row * columns + column]:
                    present[row, column] = True
    template_scene = load_chunk_tiles(source, JUNGLE_BORDER_TILE, catalogue)
    template_layer = next(layer for layer in template_scene.layers
                          if layer.kind == "wall")
    template_orients = template_layer.orientations
    templates = [(cell, template_orients[i] if template_orients else 15)
                 for i, cell in enumerate(template_layer.cells)
                 if cell]
    if not templates:
        return 0
    exits = load_seed_field(area, act).exits
    first = scene.layers[wall_layers[0]]
    cells = list(first.cells)
    orients = list(first.orientations) if first.orientations else [15] * len(cells)
    added = 0
    for row in range(rows):
        for column in range(columns):
            if not blocked[row, column]:
                continue
            if (column + 2 * row) % 4:
                continue
            if present[max(0, row - 1):min(rows, row + 2),
                       max(0, column - 1):min(columns, column + 2)].any():
                continue
            if any(abs(column - exit_x) <= max(8, exit_width or 0)
                   and abs(row - exit_y) <= max(8, exit_width or 0)
                   for _, exit_x, exit_y, exit_width, _ in exits):
                continue
            cell, orient = templates[(column * 7 + row * 13) % len(templates)]
            cells[row * columns + column] = cell
            orients[row * columns + column] = orient
            added += 1
    scene.layers[wall_layers[0]] = tristram.Layer("wall", tuple(cells),
                                                   tuple(orients))
    return added


def cells_mask(scene: tristram.Scene,
               cells: tuple[tuple[int, int], ...],
               size: tuple[int, int]) -> Image.Image:
    """Paint whole cell diamonds at the given grid cells into image space."""
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    for column, row in cells:
        draw_diamond(draw,
                     origin_x + (column - row) * TILE_WIDTH // 2 - left,
                     origin_y + (column + row) * TILE_HEIGHT // 2 - top)
    return mask


def cell_grid_mask(scene: tristram.Scene,
                    grid: tuple[int, int, bytes],
                    size: tuple[int, int]) -> Image.Image:
    """Paint the game's own walkable grid into the picture's pixel space.

    The dump hands back the collision the game built for the level: one bit per
    cell, in the level's own cell frame.  Every cell it blocks is drawn solid
    and every cell it leaves open stays clear, so the mask the hero walks on is
    the game's, not a reading of the wall art.
    """
    columns, rows, bits = grid
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    for row in range(rows):
        for column in range(columns):
            index = row * columns + column
            if not (bits[index // 8] >> (index % 8)) & 1:
                continue
            draw_diamond(draw,
                         origin_x + (column - row) * TILE_WIDTH // 2 - left,
                         origin_y + (column + row) * TILE_HEIGHT // 2 - top)
    return mask


def repair_house_art(spec: WorldSpec, atlas: Image.Image,
                     layout: dict) -> Image.Image:
    """Replace a field's partial hut sprites with another field's house art.

    The repaired atlas, placements and full hut plot are what the exporter
    writes, so a full map rebuild keeps the complete house and no teal tile.
    """
    repair = spec.house_art_repair
    if repair is None:
        return atlas
    donor_layout_path = ASSET_ROOT / f"{repair.donor_slug}-walls.json"
    donor_atlas_path = ASSET_ROOT / f"{repair.donor_slug}-walls.png"
    if not donor_layout_path.is_file() or not donor_atlas_path.is_file():
        raise SystemExit(
            f"{spec.area}: house art donor {repair.donor_slug} is not built"
            " yet; build that area first.")
    donor = json.loads(donor_layout_path.read_text(encoding="utf-8"))
    donor_atlas = Image.open(donor_atlas_path).convert("RGBA")
    donor_left, donor_top, donor_right, donor_bottom = repair.donor_box
    house = [
        instance
        for instance in donor["instances"]
        if (instance.get("roof") and instance.get("hut") == 0)
        or (donor_left < instance["x"] < donor_right
            and donor_top < instance["y"] < donor_bottom
            and not instance.get("roof"))
    ]
    if len(house) != repair.expected_sprites:
        raise SystemExit(
            f"{spec.area}: expected {repair.expected_sprites} donor house"
            f" sprites in {repair.donor_slug}, found {len(house)}")

    target_left, target_top, target_right, target_bottom = repair.target_box
    kept = [
        instance
        for instance in layout["instances"]
        if not (
            instance.get("hut") == 0
            or (target_left < instance["x"] < target_right
                and target_top < instance["y"] < target_bottom)
        )
    ]
    removed = len(layout["instances"]) - len(kept)

    atlas_width = max(atlas.width, max(instance["w"] for instance in house))
    sprite_positions: dict[tuple[int, int, int, int], tuple[int, int]] = {}
    cursor_x = 0
    cursor_y = atlas.height
    row_height = 0
    for instance in sorted(
        house,
        key=lambda item: (-item["h"], -item["w"], item["sx"], item["sy"]),
    ):
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        if key in sprite_positions:
            continue
        if cursor_x + instance["w"] > atlas_width:
            cursor_x = 0
            cursor_y += row_height
            row_height = 0
        sprite_positions[key] = (cursor_x, cursor_y)
        cursor_x += instance["w"]
        row_height = max(row_height, instance["h"])
    new_height = cursor_y + row_height
    expanded = Image.new("RGBA", (atlas_width, new_height), (0, 0, 0, 0))
    expanded.alpha_composite(atlas, (0, 0))
    for (sx, sy, width, height), (atlas_x, atlas_y) in sprite_positions.items():
        sprite = donor_atlas.crop((sx, sy, sx + width, sy + height))
        expanded.alpha_composite(sprite, (atlas_x, atlas_y))

    added = []
    for instance in house:
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        atlas_x, atlas_y = sprite_positions[key]
        copy = dict(instance)
        copy["y"] = instance["y"] + repair.y_shift
        copy["depth"] = instance["depth"] + repair.y_shift
        copy["sx"] = atlas_x
        copy["sy"] = atlas_y
        copy["order"] = round(
            repair.order_base
            + (instance["order"] - repair.donor_order_base) * repair.order_scale,
            4,
        )
        if "hy" in copy:
            copy["hy"] = copy["hy"] + repair.y_shift
        added.append(copy)
    layout["instances"] = kept + added
    layout["instances"].sort(key=lambda instance: instance["order"])
    layout["atlasWidth"] = atlas_width
    layout["atlasHeight"] = new_height
    hut, column0, row0, column1, row1 = repair.hut_plot
    layout["huts"] = [
        plot for plot in layout.get("huts", ()) if plot.get("hut") != hut
    ] + [{
        "hut": hut,
        "column0": column0,
        "column1": column1,
        "row0": row0,
        "row1": row1,
    }]
    print(
        f"  house art: replaced {removed} partial sprites with {len(added)}"
        f" complete sprites from {repair.donor_slug}; atlas"
        f" {atlas_width}x{new_height}"
    )
    return expanded


def layout_wall_footprint(layout: dict, atlas: Image.Image) -> Image.Image:
    """Every drawn non-roof wall's pixels inside its own cell.

    Mirrors ``wall_footprint_collision`` but reads the packed layout and atlas,
    so a repaired house's copied wall art blocks exactly where it is drawn.
    """
    mask = Image.new("L", (layout["imageWidth"], layout["imageHeight"]), 0)
    origin = layout.get("cellOrigin")
    if not isinstance(origin, dict):
        return mask
    first_left = origin["x"] - TILE_WIDTH // 2
    residues: dict[tuple[int, int, int, int], set[int]] = {}
    for instance in layout.get("instances", ()):
        if instance.get("roof"):
            continue
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        residues.setdefault(key, set()).add(
            (instance["x"] - first_left) % (TILE_WIDTH // 2))
    offsets: dict[tuple[int, int, int, int], int] = {}
    for key, rests in residues.items():
        sprite_width = key[2]
        candidates = [
            x0 for x0 in range(0, TILE_WIDTH + 1)
            if x0 % (TILE_WIDTH // 2) in rests
            and 0 <= x0 <= TILE_WIDTH - sprite_width
        ]
        offsets[key] = candidates[0] if candidates else max(
            0, (TILE_WIDTH - sprite_width) // 2)
    diamond = cell_diamond()
    for instance in layout.get("instances", ()):
        if instance.get("roof"):
            continue
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        sprite = atlas.crop((
            instance["sx"], instance["sy"],
            instance["sx"] + instance["w"], instance["sy"] + instance["h"]))
        alpha = sprite.getchannel("A").point(
            lambda value: 255 if value > 0 else 0)
        if alpha.getbbox() is None:
            continue
        cell_left = instance["x"] - offsets[key]
        cell_top = int(round(float(instance["depth"]))) - TILE_HEIGHT
        in_cell = Image.new("L", (TILE_WIDTH, TILE_HEIGHT), 0)
        in_cell.paste(alpha, (instance["x"] - cell_left,
                              instance["y"] - cell_top), alpha)
        clipped = ImageChops.multiply(in_cell, diamond)
        if clipped.getbbox() is None:
            continue
        mask.paste(255, (cell_left, cell_top), clipped)
    return drop_wall_specks(mask)


def open_roofed_huts(collision: Image.Image, layout: dict,
                     footprint: Image.Image,
                     huts: tuple[tuple[int, int, int, int], ...]) -> int:
    """Rebuild roofed hut plots from clipped wall art and clear their doors.

    A roofed hut's wall sprites lean over the floor under the roof, and the
    game's walkable grid blocks the whole plot, so the collision mask seals the
    interior and the painted doorway.  Clear the plot's cell diamonds, stamp
    the clipped wall footprint back over them, and keep the body-sized circle
    at each doorway open.  Walls remain solid; the roofed floor stays walkable.
    """
    origin = layout.get("cellOrigin")
    plots = {plot["hut"]: plot for plot in layout.get("huts", ())}
    if not isinstance(origin, dict) or not plots:
        return 0
    region = Image.new("L", collision.size, 0)
    region_draw = ImageDraw.Draw(region)
    opened = 0
    for hut, door_x, door_y, door_radius in huts:
        plot = plots.get(hut)
        if plot is None:
            continue
        # The hut's walls stand on cells just outside its roof box, so include
        # a one-cell rim when clearing the old overhang and stamping the walls.
        for column in range(plot["column0"] - 1, plot["column1"] + 2):
            for row in range(plot["row0"] - 1, plot["row1"] + 2):
                centre_x = origin["x"] + (column - row) * TILE_WIDTH // 2
                centre_y = origin["y"] + (column + row) * TILE_HEIGHT // 2
                draw_diamond(region_draw, centre_x - TILE_WIDTH // 2,
                             centre_y - TILE_HEIGHT // 2)
        opened += 1
    if not opened:
        return 0
    collision.paste(0, (0, 0), region)
    clipped = ImageChops.multiply(footprint, region)
    collision.paste(255, (0, 0), clipped)
    draw = ImageDraw.Draw(collision)
    for hut, door_x, door_y, door_radius in huts:
        if hut not in plots:
            continue
        draw.ellipse((door_x - door_radius, door_y - door_radius,
                      door_x + door_radius, door_y + door_radius), fill=0)
    return opened


def open_room_doors(collision: Image.Image, scene: tristram.Scene,
                    doors: list[tuple[int, int]]) -> int:
    """Open the doorway cell a jail room opens onto, for each painted side.

    A jail preset names the sides it leaves open, but its arch is art standing on
    the room's own rim: the wall footprint keeps that whole cell solid, so the
    room ends up sealed even though the preset is an open one.  Every room side
    the preset calls open gets a doorway cleared at the middle of that side, so
    the arch stands over a gap the hero can walk through.  No other wall is
    touched: the rooms keep their cells and the corridors keep their walls.
    """
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    draw = ImageDraw.Draw(collision)
    opened = 0
    for column, row in doors:
        if not (0 <= column < scene.width and 0 <= row < scene.height):
            continue
        x = origin_x + (column - row) * TILE_WIDTH // 2 - left + TILE_WIDTH // 2
        y = origin_y + (column + row) * TILE_HEIGHT // 2 - top + TILE_HEIGHT // 2
        if not (0 <= x < collision.width and 0 <= y < collision.height):
            continue
        draw.ellipse((x - TILE_WIDTH * 5 // 8, y - TILE_HEIGHT * 3 // 4,
                      x + TILE_WIDTH * 5 // 8, y + TILE_HEIGHT * 3 // 4), fill=0)
        opened += 1
    return opened


def floor_region(collision: Image.Image, seed: tuple[int, int],
                 stride: int = 8, clearance: int = 0) -> tuple[np.ndarray, int]:
    """The floor the hero can walk, sampled every ``stride`` pixels.

    Returns the true/false mask of that one region and the stride it was read
    at, so a caller can ask which cells share the hero's own ground.  A
    clearance erodes the sampled floor first, so a crack only a single pixel
    can pass does not join two rooms for a body-wide lane.
    """
    width, height = collision.size
    solid = collision.point(lambda value: 255 if value > 127 else 0).resize(
        (max(1, width // stride), max(1, height // stride)), Image.NEAREST)
    free = np.asarray(solid, dtype=np.uint8) == 0
    for _ in range(clearance):
        eroded = np.zeros_like(free)
        eroded[1:-1, 1:-1] = (free[1:-1, 1:-1] & free[:-2, 1:-1]
                               & free[2:, 1:-1] & free[1:-1, :-2] & free[1:-1, 2:])
        free = eroded
    rows, cols = free.shape
    column = min(max(seed[0] // stride, 0), cols - 1)
    row = min(max(seed[1] // stride, 0), rows - 1)
    if not free[row, column]:
        # A spawn chosen against a wall can fall on the eroded rim of the
        # corridor.  Search the whole map, not a few cells, so a narrow temple
        # still finds the open floor the hero will really stand on.
        for radius in range(1, max(rows, cols)):
            found = False
            for offset_y in range(-radius, radius + 1):
                for offset_x in range(-radius, radius + 1):
                    near_column, near_row = column + offset_x, row + offset_y
                    if 0 <= near_row < rows and 0 <= near_column < cols and free[near_row, near_column]:
                        column, row, found = near_column, near_row, True
                        break
                if found:
                    break
            if found:
                break
    seen = np.zeros_like(free)
    seen[row, column] = True
    while True:
        grown = seen.copy()
        grown[1:, :] |= seen[:-1, :]
        grown[:-1, :] |= seen[1:, :]
        grown[:, 1:] |= seen[:, :-1]
        grown[:, :-1] |= seen[:, 1:]
        grown &= free
        if np.array_equal(grown, seen):
            return seen, stride
        seen = grown


def join_way_floor(collision: Image.Image, scene: tristram.Scene,
                   start: dict[str, float] | None = None,
                   way_pixels: list[tuple[int, int]] | None = None) -> int:
    """Join each way's doorway to the map's floor.

    Diablo II's exits are gaps in the border art, and its generator leaves them
    open.  Here the wall footprint stamps that border solid, so the doorway cell
    is a lone open dot in the timber: the hero can stand on it and walk nowhere.
    A lane one body wide is cleared from the dot to the nearest patch of open
    floor, which is the gap the game has there.  No other wall is touched.
    """
    ways = getattr(scene, "campaign_ways", ())
    if way_pixels is None:
        if not ways:
            return 0
        left, top, _, _ = crop_origin(scene)
        origin_x = scene.height * TILE_WIDTH // 2
        origin_y = 512
        way_pixels = [
            (int(origin_x + (way["x"] - way["y"]) * TILE_WIDTH / 2 - left + TILE_WIDTH / 2),
             int(origin_y + (way["x"] + way["y"]) * TILE_HEIGHT / 2 - top + TILE_HEIGHT / 2))
            for way in ways
        ]
    pixels = np.asarray(collision, dtype=np.uint8)
    height, width = pixels.shape
    reach = TILE_HEIGHT * 2
    draw = ImageDraw.Draw(collision)
    joined = 0
    if start:
        # Follow the spawn floor at the hero's own body clearance, not through a
        # crack in the rock that only a single pixel can pass.
        hero = floor_region(collision, (int(start["x"]), int(start["y"])),
                            clearance=max(1, (BODY_CLEARANCE + 7) // 8))
    else:
        hero = None
    for way_x, way_y in way_pixels:
        x, y = int(way_x), int(way_y)
        if not (0 <= x < width and 0 <= y < height):
            continue
        target = None
        if hero is not None:
            # Prefer the hero's own floor: a lane that reaches it is the door the
            # map's own people use, whatever the walls around the dot look like.
            mask, stride = hero
            ys, xs = np.nonzero(mask)
            if len(xs):
                distance = (xs - x // stride) ** 2 + (ys - y // stride) ** 2
                best = int(np.argmin(distance))
                target = (int(xs[best]) * stride, int(ys[best]) * stride)
        fallback_target = None
        for radius in range(TILE_HEIGHT, TILE_HEIGHT * 14, TILE_HEIGHT):
            if target is not None:
                break
            for offset in range(-radius, radius + 1, TILE_HEIGHT):
                for px, py in ((x + offset, y - radius), (x + offset, y + radius),
                               (x - radius, y + offset), (x + radius, y + offset)):
                    if not (0 <= px < width and 0 <= py < height):
                        continue
                    if pixels[py, px] > 127:
                        continue
                    if fallback_target is None:
                        fallback_target = (px, py)
                    # Open floor all round, not one lucky pixel in a wall gap.
                    window = pixels[max(0, py - reach):py + reach,
                                    max(0, px - reach):px + reach]
                    if (window > 127).any():
                        continue
                    target = (px, py)
                    break
                if target:
                    break
            if target:
                break
        if target is None:
            # A narrow temple has no 320-pixel clear room anywhere.  The lane
            # still opens from the doorway to the nearest real floor pixel.
            target = fallback_target
        if target is None:
            continue
        landing = TILE_HEIGHT // 2
        draw.ellipse((x - landing, y - landing, x + landing, y + landing), fill=0)
        draw.line([(x, y), target], fill=0, width=TILE_HEIGHT)
        draw.ellipse((target[0] - TILE_HEIGHT, target[1] - TILE_HEIGHT,
                      target[0] + TILE_HEIGHT, target[1] + TILE_HEIGHT), fill=0)
        pixels = np.asarray(collision, dtype=np.uint8)
        joined += 1
    return joined


def nearest_floor_point(collision: Image.Image,
                        point: dict[str, float]) -> dict[str, float]:
    """The point itself when it is open floor, else the nearest that is.

    A room's art can cover the one place the spawn search picked - Travincal's
    inner square closes around its middle - and a hero dropped in a wall cannot
    move at all.  The nearest open pixel is used instead.
    """
    width, height = collision.size
    pixels = np.asarray(collision, dtype=np.uint8)
    x, y = int(point["x"]), int(point["y"])
    if 0 <= x < width and 0 <= y < height and pixels[y, x] <= 127:
        return point
    for radius in range(8, 800, 8):
        for offset in range(-radius, radius + 1, 8):
            for near_x, near_y in ((x + offset, y - radius), (x + offset, y + radius),
                                   (x - radius, y + offset), (x + radius, y + offset)):
                if not (0 <= near_x < width and 0 <= near_y < height):
                    continue
                if pixels[near_y, near_x] > 127:
                    continue
                window = pixels[max(0, near_y - 40):near_y + 40, max(0, near_x - 40):near_x + 40]
                if (window > 127).any():
                    continue
                return {"x": float(near_x), "y": float(near_y)}
    return point


def way_pixels(scene: tristram.Scene) -> list[tuple[int, int]]:
    """Each of the map's ways as a pixel of its exported picture."""
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    return [
        (int(origin_x + (way["x"] - way["y"]) * TILE_WIDTH / 2 - left + TILE_WIDTH // 2),
         int(origin_y + (way["x"] + way["y"]) * TILE_HEIGHT / 2 - top + TILE_HEIGHT // 2))
        for way in getattr(scene, "campaign_ways", ())
    ]


def seal_exits(scene: tristram.Scene, collision: Image.Image) -> list[dict[str, int]]:
    """Close the exit cells in the collision mask and report them to the client."""
    cells = exit_seal_cells(scene, collision)
    # A way the map's own dump lists is a real crossing, not a gap to close: the
    # hero has to walk out of it onto the next area, so the cells under it and
    # the ring around it keep the art's collision.
    keep = [(way["x"], way["y"]) for way in getattr(scene, "campaign_ways", ())]
    cells = [cell for cell in cells
             if all(max(abs(cell[0] - x), abs(cell[1] - y)) > 1 for x, y in keep)]
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    draw = ImageDraw.Draw(collision)
    seals: list[dict[str, int]] = []
    for column, row in cells:
        tile_x = origin_x + (column - row) * TILE_WIDTH // 2 - left
        tile_y = origin_y + (column + row) * TILE_HEIGHT // 2 - top
        draw_diamond(draw, tile_x, tile_y)
        seals.append({"x": tile_x, "y": tile_y, "w": TILE_WIDTH, "h": TILE_HEIGHT})
    return seals


def drawn_wall_collision(layout: dict, atlas: Image.Image) -> Image.Image:
    """Solid exactly where the upper walls the client draws have pixels.

    A wall sprite leans away from its cell over the floor behind it, so a mask
    clipped to the cell lands beside the art on open, thinly-walled terrain: the
    hero is stopped on grass and walks through the rock.  Stamping the packed
    strips at their placements instead makes the picture the authority - the hero
    can only be stopped by, and so always sees, the wall in the way.
    """
    mask = Image.new("L", (layout["imageWidth"], layout["imageHeight"]), 0)
    for instance in layout["instances"]:
        if instance.get("roof"):
            # A roof hangs over the floor; it is not ground the hero walks on.
            continue
        strip = atlas.crop((instance["sx"], instance["sy"],
                            instance["sx"] + instance["w"],
                            instance["sy"] + instance["h"]))
        drawn = strip.getchannel("A").point(
            lambda alpha: 255 if alpha > WALL_ART_ALPHA else 0)
        if drawn.getbbox() is None:
            continue
        # The hero's body stops this far short of the art, so it never clips in.
        if WALL_BODY_MARGIN:
            drawn = drawn.filter(ImageFilter.MaxFilter(2 * WALL_BODY_MARGIN + 1))
        mask.paste(Image.new("L", drawn.size, 255), (instance["x"], instance["y"]), drawn)
    return mask


def patch_wall_strips(spec: WorldSpec, layout: dict) -> None:
    """Drop replaced wall strips and add authored ones to a layout."""
    if spec.drop_wall_strips:
        dropped = set(spec.drop_wall_strips)
        kept = []
        for instance in layout["instances"]:
            key = (instance["x"], instance["y"], instance["w"], instance["h"],
                   instance["sx"], instance["sy"])
            if key in dropped:
                dropped.discard(key)
            else:
                kept.append(instance)
        if dropped:
            print(f"  wall strips: {len(dropped)} drop targets missing")
        layout["instances"] = kept
    for x0, y0, x1, y1, dy in spec.roof_nudges:
        for instance in layout["instances"]:
            if not instance.get("roof"):
                continue
            centre_x = instance["x"] + instance["w"] / 2
            centre_y = instance["y"] + instance["h"] / 2
            if x0 <= centre_x <= x1 and y0 <= centre_y <= y1:
                instance["y"] += dy
                if "hy" in instance:
                    instance["hy"] += dy
    if not spec.add_wall_strips:
        return
    order = max((instance["order"] for instance in layout["instances"]),
                default=-1) + 1
    for x, y, w, h, sx, sy, depth in spec.add_wall_strips:
        layout["instances"].append({
            "x": x,
            "y": y,
            "w": w,
            "h": h,
            "sx": sx,
            "sy": sy,
            "depth": depth,
            "order": order,
        })
        order += 1


def wall_strip_groups(instances: list[dict], atlas: Image.Image | None) -> list[int]:
    """Group strips whose opaque edges join into one tree sprite.

    Act III tree walls split wide trees across two or more packed strips.  A
    strip is only a slice, so removing one slice on a road leaves a straight
    cut edge on the other half.  Join strips whose touching columns or rows
    share opaque pixels, then the route removal drops whole sprites.
    """
    count = len(instances)
    parent = list(range(count))
    if atlas is None or not count:
        return [0] * count

    def find(index: int) -> int:
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    def union(a: int, b: int) -> None:
        root_a, root_b = find(a), find(b)
        if root_a != root_b:
            parent[root_b] = root_a

    left_rows: list[set[int]] = []
    right_rows: list[set[int]] = []
    top_cols: list[set[int]] = []
    bottom_cols: list[set[int]] = []
    for instance in instances:
        sprite = atlas.crop((
            instance["sx"], instance["sy"],
            instance["sx"] + instance["w"],
            instance["sy"] + instance["h"],
        ))
        alpha = np.asarray(sprite.getchannel("A")) > WALL_SEAM_ALPHA
        x, y = instance["x"], instance["y"]
        left_rows.append({int(row) + y for row in np.nonzero(alpha[:, :2].any(axis=1))[0]})
        right_rows.append({int(row) + y for row in np.nonzero(alpha[:, -2:].any(axis=1))[0]})
        top_cols.append({int(col) + x for col in np.nonzero(alpha[:2, :].any(axis=0))[0]})
        bottom_cols.append({int(col) + x for col in np.nonzero(alpha[-2:, :].any(axis=0))[0]})

    by_x: dict[int, list[int]] = {}
    by_y: dict[int, list[int]] = {}
    for index, instance in enumerate(instances):
        by_x.setdefault(instance["x"], []).append(index)
        by_y.setdefault(instance["y"], []).append(index)
    for i, instance in enumerate(instances):
        right = instance["x"] + instance["w"]
        for dx in (-1, 0, 1):
            for j in by_x.get(right + dx, ()):
                if j == i:
                    continue
                other = instances[j]
                top = max(instance["y"], other["y"])
                bottom = min(instance["y"] + instance["h"], other["y"] + other["h"])
                if top < bottom and any(top <= row < bottom for row in right_rows[i] & left_rows[j]):
                    union(i, j)
        below = instance["y"] + instance["h"]
        for dy in (-1, 0, 1):
            for j in by_y.get(below + dy, ()):
                if j == i:
                    continue
                other = instances[j]
                left = max(instance["x"], other["x"])
                right_side = min(instance["x"] + instance["w"], other["x"] + other["w"])
                if left < right_side and any(left <= col < right_side for col in bottom_cols[i] & top_cols[j]):
                    union(i, j)
    return [find(index) for index in range(count)]


def ground_pass_mask(
    size: tuple[int, int],
    passes: tuple[tuple[int, int, int, int, int, int, int], ...],
) -> Image.Image:
    """Mask the lanes cut through ground art and collision at a seam."""
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    for x0, y0, x1, y1, width, _source_x, _source_y in passes:
        draw.line([(x0, y0), (x1, y1)], fill=255, width=width)
        radius = width // 2
        for x, y in ((x0, y0), (x1, y1)):
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=255)
    return mask


def clear_ground_passes(
    ground: Image.Image,
    passes: tuple[tuple[int, int, int, int, int, int, int], ...],
) -> None:
    """Lay the map's own ground through each cliff lane."""
    for x0, y0, x1, y1, width, source_x, source_y in passes:
        lane = ground_pass_mask(ground.size, ((x0, y0, x1, y1, width, source_x, source_y),))
        box = lane.getbbox()
        if not box:
            continue
        shifted = ImageChops.offset(ground, -source_x, -source_y)
        ground.paste(shifted.crop(box), box[:2], lane.crop(box))


def clear_authored_walk_route(
    layout: dict,
    route: tuple[tuple[float, float], ...] | None,
    spurs: tuple[tuple[float, float, float, float], ...] = (),
    atlas: Image.Image | None = None,
) -> Image.Image | None:
    """Clear a broad, visible route from an outdoor area's entry to its exit.

    The route passes through the middle clearing, where the generated waypoint
    is placed. A route of more than two points bends across the map, so the
    road can flow north while it winds instead of cutting one straight lane.
    Walls are removed as complete props when their art overlaps the lane, so
    the hero never walks through a tree that is still drawn. Any spur off that
    route is cut the same way, with a clearing at both ends, so a way down that
    stands in the thicket is a walk from the road.
    """
    if route is None and not spurs:
        return None

    width = layout["imageWidth"]
    height = layout["imageHeight"]
    floor = layout["walkable"]
    waypoint = (round(floor["x"]), round(floor["y"] - WALK_ROUTE_WAYPOINT_OFFSET))
    if route:
        anchors = [(round(x * width), round(y * height)) for x, y in route]
        # The waypoint belongs in the middle of the road, not at its end: the
        # legs before it lead in from the entry, the legs after it lead out.
        split = len(anchors) // 2
        points = [*anchors[:split], waypoint, *anchors[split:]]
    else:
        points = []
    lane = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(lane)
    if points:
        draw.line(points, fill=255, width=WALK_ROUTE_WIDTH, joint="curve")
        centre_x, centre_y = waypoint
        radius = WALK_ROUTE_CLEARING_RADIUS
        draw.ellipse((centre_x - radius, centre_y - radius,
                      centre_x + radius, centre_y + radius), fill=255)
    for spur in spurs:
        draw.line([(spur[0], spur[1]), (spur[2], spur[3])],
                  fill=255, width=WALK_ROUTE_WIDTH)
        for x, y in ((spur[0], spur[1]), (spur[2], spur[3])):
            radius = SPUR_CLEARING_RADIUS
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=255)

    lane = ImageChops.multiply(lane, walkable_inside_mask(layout))

    instances = layout["instances"]
    groups = wall_strip_groups(instances, atlas)
    removed_groups: set[int] = set()
    for index, instance in enumerate(instances):
        left = max(0, instance["x"])
        top = max(0, instance["y"])
        right = min(width, instance["x"] + instance["w"])
        bottom = min(height, instance["y"] + instance["h"])
        if right > left and bottom > top and lane.crop((left, top, right, bottom)).getbbox():
            removed_groups.add(groups[index])
    kept = [instance for index, instance in enumerate(instances)
            if groups[index] not in removed_groups]
    removed = len(instances) - len(kept)
    layout["instances"] = kept
    print(f"  walk route: removed {removed} wall props"
          + (f" ({len(spurs)} spurs cleared)" if spurs else "")
          + (f" ({len(removed_groups)} tree groups)" if removed else ""))
    return lane


def save_ground_tiles(image: Image.Image, slug: str, stage_scale: float = 1.0) -> dict:
    """Split one ground render into map tiles at the layout's own pixel size.

    Act III renders at layout scale, so its tiles are copied as-is.  A map built
    from a half-size render (the Arcane Sanctuary) passes ``stage_scale=2.0`` to
    enlarge every tile to the layout footprint before saving, so the client draws
    native tiles instead of one stretched, blurry sheet.
    """
    width, height = image.size
    columns = (width + GROUND_TILE_SIZE - 1) // GROUND_TILE_SIZE
    rows = (height + GROUND_TILE_SIZE - 1) // GROUND_TILE_SIZE
    tile_dir = ASSET_ROOT / f"{slug}-ground-tiles"
    tile_dir.mkdir(parents=True, exist_ok=True)
    for old in tile_dir.glob("*.png"):
        old.unlink()
    urls: list[str] = []
    for row in range(rows):
        for column in range(columns):
            left = column * GROUND_TILE_SIZE
            top = row * GROUND_TILE_SIZE
            right = min(width, left + GROUND_TILE_SIZE)
            bottom = min(height, top + GROUND_TILE_SIZE)
            tile = image.crop((left, top, right, bottom))
            if stage_scale != 1.0:
                tile = tile.resize(
                    (max(1, round(tile.width * stage_scale)),
                     max(1, round(tile.height * stage_scale))),
                    Image.Resampling.LANCZOS,
                )
            name = f"{row}-{column}.png"
            tile.save(tile_dir / name, optimize=True)
            urls.append(
                f"assets/d2survivors/maps/worlds/{slug}-ground-tiles/{name}"
            )
    tile_size = round(GROUND_TILE_SIZE * stage_scale)
    return {
        "groundTileWidth": tile_size,
        "groundTileHeight": tile_size,
        "groundTileColumns": columns,
        "groundTileRows": rows,
        "groundTiles": urls,
    }


def move_trapdoor_floor(scene: tristram.Scene,
                        source: tuple[int, int],
                        target: tuple[int, int]) -> None:
    """Move the court floor's 2x2 trapdoor block to another cell block.

    The four cells are court floor main 21 sub 0..3, laid top, right, left,
    bottom, exactly as cat_court.ds1 paints the Inner Cloister's own trapdoor.
    Plain floor tile (main 1, sub 0) takes the old cells.
    """
    floor_index = next(index for index, layer in enumerate(scene.layers)
                       if layer.kind == "floor")
    floor = scene.layers[floor_index]
    width = scene.width
    source_column, source_row = source
    target_column, target_row = target
    old: dict[tuple[int, int], int] = {}
    for offset_column, offset_row, sub in ((0, 0, 0), (1, 0, 1),
                                           (0, 1, 2), (1, 1, 3)):
        column = source_column + offset_column
        row = source_row + offset_row
        raw = floor.cells[row * width + column]
        if tristram.cell_key(raw, 0) != (0, 21, sub):
            raise SystemExit(
                f"no trapdoor tile {sub} at cell {(column, row)} of {scene.width}x{scene.height}")
        old[(offset_column, offset_row)] = raw
    plain = None
    for offset_column, offset_row in ((2, 0), (0, 2), (2, 1), (1, 2),
                                      (-1, 0), (0, -1)):
        column = source_column + offset_column
        row = source_row + offset_row
        if 0 <= column < scene.width and 0 <= row < scene.height:
            raw = floor.cells[row * width + column]
            if tristram.cell_key(raw, 0) == (0, 1, 0):
                plain = raw
                break
    if plain is None:
        plain = next(raw for raw in floor.cells
                     if tristram.cell_key(raw, 0) == (0, 1, 0))
    cells = list(floor.cells)
    for offset_column, offset_row in old:
        cells[(source_row + offset_row) * width + source_column + offset_column] = plain
    for (offset_column, offset_row), raw in old.items():
        cells[(target_row + offset_row) * width + target_column + offset_column] = raw
    scene.layers[floor_index] = tristram.Layer(
        floor.kind, tuple(cells), floor.orientations)


def open_trapdoor_collision(collision: Image.Image, scene: tristram.Scene,
                            source: tuple[int, int]) -> None:
    """Open the old trapdoor block in the collision mask after moving it."""
    left, top, _, _ = crop_origin(scene)
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    column, row = source
    centre_x = (origin_x + (column - row) * TILE_WIDTH // 2 - left
                + TILE_WIDTH // 2)
    centre_y = (origin_y + (column + row + 1) * TILE_HEIGHT // 2 - top
                + TILE_HEIGHT // 2)
    ImageDraw.Draw(collision).polygon([
        (centre_x - TILE_WIDTH, centre_y),
        (centre_x, centre_y - TILE_HEIGHT),
        (centre_x + TILE_WIDTH, centre_y),
        (centre_x, centre_y + TILE_HEIGHT),
    ], fill=0)


def render_scene_scaled(scene: tristram.Scene, catalogue: dict[tuple[int, int, int], tristram.Tile],
                        palette: list[tuple[int, int, int, int]],
                        scale: float, wall_lift: int) -> Image.Image:
    """Render a scene's base terrain at a fraction of the preset tile scale."""
    left, top, width, height = crop_origin(scene)
    image = Image.new("RGBA", (max(1, round(width * scale)),
                              max(1, round(height * scale))), (0, 0, 0, 0))
    origin_x = scene.height * TILE_WIDTH // 2
    origin_y = 512
    sprites: dict[tuple[int, int, int], tuple[Image.Image, int, int]] = {}

    def scaled_sprite(tile: tristram.Tile) -> tuple[Image.Image, int, int]:
        key = (tile.orientation, tile.main, tile.sub)
        cached = sprites.get(key)
        if cached is not None:
            return cached
        y_add = tristram.tile_y_offset(tile, wall_lift)
        x0 = min(block.x for block in tile.blocks)
        y0 = min(block.y for block in tile.blocks) + y_add
        x1 = max(block.x + 32 for block in tile.blocks)
        y1 = max(block.y + (32 if block.format == 0x1001 else 15)
                 for block in tile.blocks) + y_add
        native = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
        for block in tile.blocks:
            native.alpha_composite(
                tristram.decode_block(tile.data, block, palette),
                (block.x - x0, block.y + y_add - y0),
            )
        resized = native.resize(
            (max(1, round(native.width * scale)), max(1, round(native.height * scale))),
            Image.Resampling.LANCZOS,
        )
        cached = (resized, round(x0 * scale), round(y0 * scale))
        sprites[key] = cached
        return cached

    def draw_index(index: int, cell: int, orientation: int) -> None:
        tile = catalogue.get(tristram.cell_key(cell, orientation))
        if not tile or not tile.blocks:
            return
        column, row = index % scene.width, index // scene.width
        tile_x = origin_x + (column - row) * TILE_WIDTH // 2
        tile_y = origin_y + (column + row) * TILE_HEIGHT // 2
        sprite, sprite_x, sprite_y = scaled_sprite(tile)
        image.alpha_composite(sprite, (
            round((tile_x - left) * scale) + sprite_x,
            round((tile_y - top) * scale) + sprite_y,
        ))

    # Same editor order as render_scene's base terrain: lower walls, floors,
    # shadows.  Upper walls stay in the depth-sorted wall atlas.
    for layer in scene.layers:
        if layer.kind != "wall" or not layer.orientations:
            continue
        for index, cell in enumerate(layer.cells):
            if cell & 0x80000000 or cell & 0xFF == 0:
                continue
            orientation = layer.orientations[index] & 0xFF
            if orientation >= 16:
                draw_index(index, cell, orientation)
    for layer in scene.layers:
        if layer.kind == "floor":
            for index, cell in enumerate(layer.cells):
                if cell & 0x80000000 or cell & 0xFF == 0:
                    continue
                draw_index(index, cell, 0)
    for layer in scene.layers:
        if layer.kind == "shadow":
            for index, cell in enumerate(layer.cells):
                if cell & 0x80000000 or cell & 0xFF == 0:
                    continue
                draw_index(index, cell, 13)
    return image


def bake_wall_strips_into_ground_assets(slug: str, image_width: int, walls: Image.Image,
                                        instances: list[dict], stage_tile_size: int) -> None:
    """Bake the depth-sorted wall strips into the ground sheet and its tiles."""
    ordered = sorted(instances, key=lambda item: item.get("order", 0))
    tile_dir = ASSET_ROOT / f"{slug}-ground-tiles"
    columns = max(1, (image_width + stage_tile_size - 1) // stage_tile_size)
    by_tile: dict[tuple[int, int], list[dict]] = {}
    for instance in ordered:
        x0 = instance["x"]
        y0 = instance["y"]
        x1 = x0 + instance["w"]
        y1 = y0 + instance["h"]
        first_column = max(0, x0 // stage_tile_size)
        last_column = max(0, (x1 - 1) // stage_tile_size)
        first_row = max(0, y0 // stage_tile_size)
        last_row = max(0, (y1 - 1) // stage_tile_size)
        for row in range(first_row, last_row + 1):
            for column in range(first_column, last_column + 1):
                by_tile.setdefault((row, column), []).append(instance)
    for (row, column), tile_instances in by_tile.items():
        path = tile_dir / f"{row}-{column}.png"
        if not path.is_file():
            continue
        tile = Image.open(path).convert("RGBA")
        origin_x = column * stage_tile_size
        origin_y = row * stage_tile_size
        for instance in tile_instances:
            left = max(origin_x, instance["x"])
            top = max(origin_y, instance["y"])
            right = min(origin_x + tile.width, instance["x"] + instance["w"])
            bottom = min(origin_y + tile.height, instance["y"] + instance["h"])
            if right <= left or bottom <= top:
                continue
            sprite = walls.crop((
                instance["sx"] + left - instance["x"],
                instance["sy"] + top - instance["y"],
                instance["sx"] + right - instance["x"],
                instance["sy"] + bottom - instance["y"],
            ))
            tile.alpha_composite(sprite, (left - origin_x, top - origin_y))
        tile.save(path, optimize=True)
    sheet_path = ASSET_ROOT / f"{slug}-ground.png"
    if sheet_path.is_file():
        sheet = Image.open(sheet_path).convert("RGBA")
        scale = sheet.width / max(1, image_width)
        for instance in ordered:
            sprite = walls.crop((
                instance["sx"], instance["sy"],
                instance["sx"] + instance["w"], instance["sy"] + instance["h"],
            ))
            width = max(1, round(instance["w"] * scale))
            height = max(1, round(instance["h"] * scale))
            if sprite.size != (width, height):
                sprite = sprite.resize((width, height), Image.Resampling.LANCZOS)
            sheet.alpha_composite(sprite, (
                round(instance["x"] * scale), round(instance["y"] * scale)
            ))
        sheet.save(sheet_path, optimize=True)


def arcane_paved_units(scene: tristram.Scene, ground: Image.Image,
                       shape: tuple[int, int], image_width: int,
                       image_height: int) -> np.ndarray:
    """Which fifth-tile cells sit over visible floor in the ground art."""
    rows, columns = shape
    left, top, _, _ = crop_origin(scene)
    cell_x = scene.height * TILE_WIDTH // 2 - left + TILE_WIDTH // 2
    cell_y = 512 - top + TILE_HEIGHT // 2
    scale_x = ground.width / image_width
    scale_y = ground.height / image_height
    rr, cc = np.mgrid[0:rows, 0:columns]
    x = np.clip(np.round((cell_x + (TILE_WIDTH / SEED_UNIT / 2) * (cc - rr))
                         * scale_x).astype(int), 0, ground.width - 1)
    y = np.clip(np.round((cell_y + (TILE_HEIGHT / SEED_UNIT / 2) * (cc + rr - 4))
                         * scale_y).astype(int), 0, ground.height - 1)
    alpha = np.asarray(ground.convert("RGBA").getchannel("A"))
    return alpha[y, x] > 96


def bridge_walkable_gaps(walkable: np.ndarray, paved: np.ndarray) -> np.ndarray:
    """Join walkable strips that the seed grid cuts apart on paved floor.

    The seed's fifth-tile grid draws the Arcane Sanctuary's paths as separate
    strips at some room joins; the floor art runs straight across the join, so
    the hero stopped at an invisible wall.  Find the shortest paved path
    between each pair of separate strips and open a narrow lane there.
    """
    walk = walkable.copy()
    allowed = walk | paved
    height, width = walk.shape
    steps = ((1, 0), (-1, 0), (0, 1), (0, -1))

    for _ in range(64):
        labels = np.zeros(walk.shape, dtype=np.int16)
        components = 0
        for row in range(height):
            for column in range(width):
                if not walk[row, column] or labels[row, column]:
                    continue
                components += 1
                queue = deque([(row, column)])
                labels[row, column] = components
                while queue:
                    y, x = queue.popleft()
                    for dy, dx in steps:
                        ny, nx = y + dy, x + dx
                        if (0 <= ny < height and 0 <= nx < width
                                and walk[ny, nx] and not labels[ny, nx]):
                            labels[ny, nx] = components
                            queue.append((ny, nx))
        if components <= 1:
            break

        owner = np.zeros(walk.shape, dtype=np.int16)
        distance = np.full(walk.shape, -1, dtype=np.int32)
        parent = np.full(walk.shape, -1, dtype=np.int32)
        queue = deque()
        for row, column in zip(*np.where(walk)):
            owner[row, column] = labels[row, column]
            distance[row, column] = 0
            queue.append((int(row), int(column)))
        best = None
        while queue:
            y, x = queue.popleft()
            d = int(distance[y, x])
            if best is not None and d >= best[0]:
                break
            source = int(owner[y, x])
            for dy, dx in steps:
                ny, nx = y + dy, x + dx
                if not (0 <= ny < height and 0 <= nx < width) or not allowed[ny, nx]:
                    continue
                if distance[ny, nx] != -1:
                    other = int(owner[ny, nx])
                    if other != source:
                        total = d + 1 + int(distance[ny, nx])
                        if best is None or total < best[0]:
                            best = (total, (y, x), (ny, nx))
                    continue
                distance[ny, nx] = d + 1
                owner[ny, nx] = source
                parent[ny, nx] = y * width + x
                queue.append((ny, nx))
        if best is None:
            break
        _, start, end = best
        path = []
        current = start
        while current is not None and distance[current] != 0:
            path.append(current)
            previous = int(parent[current])
            if previous < 0:
                break
            current = (previous // width, previous % width)
        path.append(current)
        current = end
        tail = []
        while current is not None and distance[current] != 0:
            tail.append(current)
            previous = int(parent[current])
            if previous < 0:
                break
            current = (previous // width, previous % width)
        path.extend(tail)
        for y, x in path:
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < height and 0 <= nx < width and allowed[ny, nx]:
                        walk[ny, nx] = True
    return walk


def write_arcane_sanctuary_world(spec: WorldSpec, source: Path,
                                 preview: Path | None) -> dict:
    """Export the real seed-1337 Arcane Sanctuary field with native layout scale."""
    ground_scale = 0.5
    palette = load_palette(source, spec.act)
    origins: dict[tuple[int, int, int], str] = {}
    scene, catalogue, void_cells = assemble(spec, source, origins, palette)
    raw_blocks = raw_seed_collision_units(spec.area, spec.act, scene.width, scene.height)
    if raw_blocks is None:
        raise SystemExit("The Arcane Sanctuary seed dump has no collision grid")
    image_width = (scene.width + scene.height) * TILE_WIDTH // 2
    image_height = (scene.width + scene.height) * TILE_HEIGHT // 2 + TOP_MARGIN

    ground_native = render_scene_scaled(scene, catalogue, palette, ground_scale, spec.wall_lift)
    background = Image.new("RGBA", ground_native.size, ARENA_BACKGROUND)
    background.alpha_composite(ground_native)
    brightened = background.convert("RGB").point(
        lambda value: round(255 * (value / 255) ** BACKDROP_GAMMA))
    runtime_ground = brightened.convert("RGBA")
    colors = np.asarray(runtime_ground.convert("RGB"), dtype=np.uint8)
    background_colour = colors[0, 0].copy()
    alpha = np.asarray(runtime_ground.getchannel("A"), dtype=np.uint8).copy()
    alpha[np.all(colors == background_colour, axis=2)] = 0
    runtime_ground.putalpha(Image.fromarray(alpha, "L"))
    if preview is not None:
        preview.parent.mkdir(parents=True, exist_ok=True)
        runtime_ground.save(preview, optimize=True)
        print(f"preview {preview} {runtime_ground.width}x{runtime_ground.height}")
    tile_fields = save_ground_tiles(runtime_ground, spec.slug, 1.0 / ground_scale)
    if runtime_ground.width > 5120:
        target_height = max(1, round(runtime_ground.height * 5120 / runtime_ground.width))
        runtime_ground = runtime_ground.resize((5120, target_height), Image.Resampling.LANCZOS)
    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    runtime_ground.save(ASSET_ROOT / f"{spec.slug}-ground.png", optimize=True)
    del ground_native, background, brightened, colors, alpha, runtime_ground

    walls, layout = export_walls(
        scene, catalogue, palette, (0, 0), source, False, spec.wall_lift)
    instances = list(layout.get("instances", ()))
    bake_wall_strips_into_ground_assets(
        spec.slug, image_width, walls, instances,
        round(GROUND_TILE_SIZE / ground_scale),
    )
    print(f"  baked {len(instances)} wall strips into the ground and tiles")
    layout.update({
        "atlasWidth": walls.width,
        "atlasHeight": walls.height,
        "backdropWidth": image_width,
        "backdropHeight": image_height,
        "imageWidth": image_width,
        "imageHeight": image_height,
        "tileWidth": TILE_WIDTH,
        "tileHeight": TILE_HEIGHT,
        "walkable": room_frame_diamond(scene),
        "spawn": spawn_point(scene, (90, 90)),
        "preset": False,
        "instances": instances,
        "huts": [],
        "ways": [],
        "seals": [],
    })
    ground_art = Image.open(ASSET_ROOT / f"{spec.slug}-ground.png")
    walkable_units = bridge_walkable_gaps(
        (raw_blocks & 0x0001) == 0,
        arcane_paved_units(scene, ground_art, raw_blocks.shape,
                           image_width, image_height),
    )
    raw_blocks = ~walkable_units
    collision = raw_grid_mask(scene, raw_blocks, (image_width, image_height))
    collision_bits = np.packbits(
        np.asarray(collision, dtype=np.uint8).reshape(-1) > 127,
        bitorder="little",
    ).tobytes()
    collision_blob = struct.pack("<II", collision.width, collision.height) \
        + zlib.compress(collision_bits, level=9)
    (ASSET_ROOT / f"{spec.slug}-walls-collision.bin").write_bytes(collision_blob)
    walls.save(ASSET_ROOT / f"{spec.slug}-walls.png", optimize=True)
    with (ASSET_ROOT / f"{spec.slug}-walls.json").open("w", encoding="utf-8") as handle:
        json.dump(layout, handle, separators=(",", ":"))
    print(f"{spec.area}: {scene.width}x{scene.height} tiles, "
          f"ground art at {ground_scale} scale, layout {image_width}x{image_height}, "
          f"{len(instances)} wall strips, {void_cells} ground cells filled")
    return {
        "area": spec.area,
        "slug": spec.slug,
        "columns": scene.width,
        "rows": scene.height,
        "ground": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-ground.png"),
        "walls": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls.png"),
        "layout": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls.json"),
        "collision": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls-collision.bin"),
        "groundTransparent": True,
        "imageWidth": image_width,
        "imageHeight": image_height,
        "tileWidth": TILE_WIDTH,
        "tileHeight": TILE_HEIGHT,
        **tile_fields,
    }


def write_world(spec: WorldSpec, source: Path, preview: Path | None) -> dict:
    if spec.area == "Arcane Sanctuary":
        return write_arcane_sanctuary_world(spec, source, preview)
    palette = load_palette(source, spec.act)
    origins: dict[tuple[int, int, int], str] = {}
    scene, catalogue, void_cells = assemble(spec, source, origins, palette)
    if spec.trapdoor_move:
        move_trapdoor_floor(scene, *spec.trapdoor_move)
    seed_built = spec.area in seed_area_names(spec.act)
    seed_walkable = load_seed_field(spec.area, spec.act).walkable if seed_built else None
    raw_seed_blocks = None
    if seed_built and spec.area in RAW_SEED_COLLISION_AREAS:
        raw_seed_blocks = raw_seed_collision_units(spec.area, spec.act,
                                                  scene.width, scene.height)
        if spec.area == "Flayer Jungle" and raw_seed_blocks is not None:
            added = fill_seed_blocked_trees(scene, raw_seed_blocks, spec.area,
                                            spec.act, source, catalogue)
            print(f"  filled {added} blocked forest cells with trees")
    cliff_seed_blocks = None
    if seed_built and spec.seed_cliff_collision:
        cliff_seed_blocks = raw_seed_collision_units(spec.area, spec.act,
                                                     scene.width, scene.height)
    cave_seed = (seed_built
                 and cave_rock_void(load_seed_field(spec.area, spec.act).rooms))
    unpainted_paved = 0 if cave_seed else pave_unpainted_cells(scene, catalogue, palette)
    if spec.trim_unreachable_floor:
        trimmed = trim_unreachable_floor(scene)
        print(f"  trimmed {trimmed} unreachable floor cells")
    rock_cells: Image.Image | None = None
    if unpainted_paved:
        print(f"  paved {unpainted_paved} unpainted floor cells")
    water_cells = stream_water_cells(scene, catalogue, palette, origins) if spec.stream else None
    if preview:
        image, _, _ = render_world(spec, source, palette)
        preview.parent.mkdir(parents=True, exist_ok=True)
        image.save(preview, optimize=True)
        print(f"preview {preview} {image.width}x{image.height}")

    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    shadow_alpha = SHADOW_LAYER_ALPHA if spec.blend_shadows or spec.stream else None
    sea = sea_water(source, spec.sea_art, spec.backdrop or (0, 0, 0)) if spec.sea_art else None
    region_water = (region_water_mask(scene, spec.water_regions,
                                      getattr(scene, "water_bed_cells", ()))
                    if spec.water_regions or spec.water_bed_tiles else None)
    water_block: Image.Image | None = None
    region_art = (sea_water(source, "hd/env/texture/act3/docktown/act3_docktown_water",
                            (26, 58, 66)) if region_water is not None else None)
    ground, water, sea_mask = export_ground(scene, catalogue, palette, spec.backdrop,
                                            spec.backdrop_from, spec.stream, water_cells,
                                            shadow_alpha, spec.wall_lift, sea, spec.paint_sea,
                                            region_water, region_art, spec.paint_region_water)
    # Keep authored coordinates in the layout, but bound the ground image's
    # decoded size. Three full-resolution RGBA fields can exhaust browser memory.
    runtime_ground = ground.convert("RGBA")
    colors = np.asarray(runtime_ground.convert("RGB"), dtype=np.uint8)
    background = colors[0, 0].copy()
    alpha = np.asarray(runtime_ground.getchannel("A"), dtype=np.uint8).copy()
    # The extract's own black rock, the colour the export leaves at its corner:
    # an interior's rooms end where it starts, and the picture is empty there.
    empty = np.all(colors == background, axis=2)
    alpha[empty] = 0
    runtime_ground.putalpha(Image.fromarray(alpha, "L"))
    rock = Image.fromarray(np.where(empty, 255, 0).astype(np.uint8), "L")
    # The floor tiles carry black pinpricks of their own, and the extract's
    # backdrop is black too, so those pinpricks match it.  Left whole, the rock
    # mask scatters a speck on every floor and the hero's body cannot cross it.
    # An opening of one pixel drops the pinpricks and the anti-aliased fringe the
    # black edge leaves on the floor; a black field keeps its size.
    rock = rock.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    if raw_seed_blocks is None and (not is_open_ground(spec) or spec.maze is not None):
        rock_cells = rock_cell_mask(scene, colors)
    if spec.ground_passes:
        clear_ground_passes(runtime_ground, spec.ground_passes)
    tile_fields = save_ground_tiles(runtime_ground, spec.slug) if spec.act == 3 else {}
    if runtime_ground.width > 5120:
        target_width = 5120
        target_height = max(1, round(runtime_ground.height * target_width / runtime_ground.width))
        runtime_ground = runtime_ground.resize(
            (target_width, target_height), Image.Resampling.LANCZOS,
        )
    runtime_ground.save(ASSET_ROOT / f"{spec.slug}-ground.png", optimize=True)
    # Walls first: a footprint area's mask is stamped out of the very atlas and
    # placements the client draws, so it cannot drift from the picture.
    walls, layout = export_walls(scene, catalogue, palette, (0, 0), source,
                                 spec.stream and not spec.keep_water_walls,
                                 spec.wall_lift, spec.object_points,
                                 spec.thatch_roof_share, spec.roof_merge_distance,
                                 spec.roof_min_cells, spec.hut_plots,
                                 spec.preset_diamond)
    if spec.house_art_repair is not None:
        walls = repair_house_art(spec, walls, layout)
    if spec.walkable_full_image:
        layout["walkable"] = {
            "x": layout["imageWidth"] / 2,
            "y": layout["imageHeight"] / 2,
            "halfWidth": layout["imageWidth"] / 2,
            "halfHeight": layout["imageHeight"] / 2,
        }
    elif spec.walkable_room_frame:
        layout["walkable"] = room_frame_diamond(scene)
    if spec.act == 3:
        # Act III's big fields and cities are non-square cell grids.  In the
        # isometric picture that grid is a rotated rectangle, not the centred
        # diamond the other maps use; the client reads these counts to keep the
        # whole map inside its fence and put seams on the real D2 crossings.
        cells_columns = max(1, scene.width)
        cells_rows = max(1, scene.height)
        origin_cell = layout.get("cellOrigin")
        walkable = layout["walkable"]
        walkable["cells"] = {"columns": cells_columns, "rows": cells_rows}
        walkable["x"] = layout["imageWidth"] / 2
        walkable["y"] = ((origin_cell["y"] if isinstance(origin_cell, dict) else TOP_MARGIN + TILE_HEIGHT / 2)
                         + (cells_columns + cells_rows - 2) * TILE_HEIGHT / 4)
    walk_route = clear_authored_walk_route(layout, spec.walk_route, spec.spurs, walls)
    walk_route_extra = clear_authored_walk_route(layout, spec.walk_route_extra, (), walls)
    if walk_route_extra is not None:
        walk_route = (walk_route_extra if walk_route is None
                      else ImageChops.lighter(walk_route, walk_route_extra))
    patch_wall_strips(spec, layout)
    for area, x, y in spec.way_image_points:
        for way in layout.get("ways", ()):
            if way.get("area") == area:
                way["x"], way["y"] = x, y
    if raw_seed_blocks is not None:
        # A cave or dungeon's walls and cliffs are floor-layer art, so there is
        # no wall strip to stamp them.  The game's own fifth-tile collision grid
        # blocks every cliff and wall pixel and leaves only the passable stairs
        # and floors open.  The mask is the grid alone: the picture is
        # transparent under arch sprites and stair mouths that are walkable in
        # the game, so merging the picture's empty pixels would seal doorways.
        collision = raw_grid_mask(scene, raw_seed_blocks, rock.size)
        overlay_wall_cells = getattr(scene, "seed_overlay_wall_cells", ())
        if overlay_wall_cells:
            collision = ImageChops.lighter(
                collision, cells_mask(scene, overlay_wall_cells, rock.size))
    elif spec.wall_footprint:
        # The layout is the authority: route clearing removes whole wall strips
        # from it, and a scene footprint would leave their hidden bases solid.
        art = (layout_wall_footprint(layout, walls) if seed_built
               else wall_footprint_collision(scene, catalogue, palette))
        collision = ImageChops.lighter(art, floor_void_mask(scene))
        # An interior's black rock is painted with a floor tile of its own, so it
        # counts as covered floor even though the picture shows nothing there.
        # Left open, the client's rim walk crosses it and stands the area's own
        # doors - the Palace Cellar's Arcane Sanctuary portal among them - in the
        # empty black beyond the rooms, off the map.
        collision = ImageChops.lighter(collision, rock)
        audit_floor_collision(art, collision, scene)
    elif is_open_ground(spec):
        # Open terrain is scattered props, not built walls: a fence rail or a rock
        # lip covers a sliver of one cell but is drawn a little off it, so a
        # cell-shaped stamp put most of the block on grass the picture leaves
        # empty - in play, walls you cannot see.  Open areas therefore take their
        # mask from the wall art. Seed-built jungles have tall tree strips whose
        # canopy leans far over walkable ground; clipping each strip to its own
        # cell blocks the trunk and keeps the floor under the canopy open.
        art = (layout_wall_footprint(layout, walls) if seed_built
               else drawn_wall_collision(layout, walls))
        # Open terrain keeps its grass in the ground layer, not in a floor tile:
        # whole stretches of a field carry no floor tile at all while the
        # picture shows grass over them, so blocking every unpainted floor cell
        # stood invisible walls all over the fields.  Only the ground the export
        # leaves empty - the transparent void beyond the picture - is solid.
        collision = ImageChops.lighter(art, rock)
    else:
        collision = export_collision(
            scene, catalogue, palette,
            block_full_cells=not is_open_ground(spec),
        )
    if cliff_seed_blocks is not None:
        # The ground layer paints cliffs and their stairs, so the wall-art mask
        # sees neither.  The game's own fifth-tile collision grid blocks the
        # cliffs and keeps the walkable stair cuts open.
        collision = ImageChops.lighter(
            collision,
            raw_grid_mask(scene, cliff_seed_blocks, collision.size),
        )
    if rock_cells is not None:
        # The dark between an interior's rooms is rock, whatever floor tile the
        # preset paints it with: block it so the hero cannot stand in the black.
        collision = ImageChops.lighter(collision, rock_cells)
    if water is not None:
        # The stream is impassable: the water is drawn over the bed, and the
        # bridge painted over the span is its only way across.
        collision = ImageChops.lighter(collision, water)
    elif spec.water is not None:
        water_block = water_collision(ground, spec.water)
        if spec.water_cells:
            water_block = ImageChops.lighter(
                water_block, water_cell_collision(scene, ground, spec.water))
        collision = ImageChops.lighter(collision, water_block)
    if region_water is not None:
        collision = ImageChops.lighter(collision, region_water)
    elif spec.backdrop is not None:
        # The backdrop is the open sea a town is built over: every pixel of it is
        # impassable, while the quays, planks and bridges painted on top stay open.
        if sea_mask is not None:
            # The sea is shaded art, not one colour, so its mask is the export's
            # own footprint of it, taken where the preset's flat tile was.
            collision = ImageChops.lighter(collision, sea_mask)
        else:
            # The export's own corner is pure backdrop, so it names the exported
            # colour after the palette and gamma pass rather than guessing at it.
            flat = ground.convert("RGB").getpixel((2, 2))
            collision = ImageChops.lighter(collision, water_collision(ground, flat))
    if spec.open_ramps:
        # A town's ramp runs down the face the sea wall stands on, so the wall
        # has to open for it: the treads are walked, and the landing at their
        # foot is where the town paints the door the ramp goes to.
        ramps = ImageDraw.Draw(collision)
        for start, landing in spec.open_ramps:
            ramps.line([start, landing], fill=0, width=OPEN_RAMP_WIDTH)
            ramps.ellipse((landing[0] - OPEN_RAMP_LANDING, landing[1] - OPEN_RAMP_LANDING,
                           landing[0] + OPEN_RAMP_LANDING, landing[1] + OPEN_RAMP_LANDING), fill=0)
    if spec.ground_passes:
        collision.paste(0, mask=ground_pass_mask(collision.size, spec.ground_passes))
    if walk_route is not None:
        collision.paste(0, mask=walk_route)
    if spec.add_wall_strips:
        draw = ImageDraw.Draw(collision)
        for x, y, _w, _h, _sx, _sy, depth in spec.add_wall_strips:
            draw.polygon([
                (x, depth - 40), (x + 80, depth),
                (x, depth + 40), (x - 80, depth),
            ], fill=255)
    if spec.trapdoor_move:
        open_trapdoor_collision(collision, scene, spec.trapdoor_move[0])
    authored_areas = {area for area, *_ in spec.ways}
    authored_way_spots = tuple(
        (way["x"], way["y"]) for way in layout.get("ways", ())
        if way.get("area") in authored_areas
    )
    def clear_authored_ways() -> None:
        if not authored_way_spots:
            return
        draw = ImageDraw.Draw(collision)
        for x, y in authored_way_spots:
            draw.rectangle((x - 18, y - 18, x + 18, y + 18), fill=0)
    if seed_walkable is not None:
        if raw_seed_blocks is not None:
            clear_authored_ways()
            print("  collision: the game's own collision grid at fifth-tile resolution")
        else:
            # The game's own collision grid for this level, cell by cell.  The grid
            # blocks whole cells, and the game's generator blocks plenty of cells
            # that its own picture leaves as open grass - the barriers it stands
            # between rooms.  Taken whole, those cells are walls the hero cannot
            # see, all over every field.  A cell is therefore solid only where the
            # picture is solid too: the grid says where the game's walls stand, and
            # the art says whether one is there to see.
            grid = cell_grid_mask(scene, seed_walkable, collision.size)
            collision = ImageChops.multiply(grid, collision)
            if getattr(scene, "room_doors", ()):
                open_room_doors(collision, scene, scene.room_doors)
            clear_authored_ways()
            # Outdoor exits and seam ramps are authored against their map
            # coordinates; the cliff grid must not move the way dots off them.
            moved = 0 if spec.seed_cliff_collision else snap_ways_to_floor(layout, collision)
            print("  collision: the game's own walkable grid, where the picture shows a wall"
                  + (f", {moved} doors moved off a wall" if moved else ""))
    elif spec.pave_seams or spec.open_rooms or spec.wilderness or spec.seed_area:
        open_room_doors(collision, scene, getattr(scene, "room_doors", ()))
        clear_maze_way_stairs(collision, scene, getattr(scene, "maze_way_cells", ()))
    if seed_walkable is None:
        clear_authored_ways()
    if region_water is not None:
        # The seeded collision grid may call the bridge bed walkable; the water
        # channel covers it again, then the bridge lane is cut through below.
        collision = ImageChops.lighter(collision, region_water)
    if seed_walkable is not None and water_block is not None:
        # The seed collision grid marks walls, and the picture mask above kept
        # only cells that were both solid in the grid and painted as a wall, so
        # water painted in the floor layer stayed open.  Put the water back on
        # the mask; the client treats it as low water, so leaps can cross it.
        collision = ImageChops.lighter(collision, water_block)
    bridge_cells = bridge_floor_cells(scene, origins)
    if bridge_cells:
        bridge_lane = region_water_mask(scene, (), tuple(bridge_cells))
        if bridge_lane is not None:
            collision.paste(0, mask=bridge_lane)
            if water_block is not None:
                water_block.paste(0, mask=bridge_lane)
    spur_lane = spur_lane_mask(layout, spec.spurs)
    if spur_lane is not None:
        # A seeded area's own collision grid can fence off a new bridge
        # landing, so the spur cut through it is opened once more here.
        collision.paste(0, mask=spur_lane)
    if spec.open_huts:
        if spec.house_art_repair is not None:
            footprint = layout_wall_footprint(layout, walls)
        else:
            footprint = wall_footprint_collision(scene, catalogue, palette)
        opened = open_roofed_huts(collision, layout, footprint, spec.open_huts)
        if opened:
            print(f"  opened {opened} roofed hut plot{'s' if opened != 1 else ''}")
    origin = layout.get("cellOrigin") if isinstance(layout.get("cellOrigin"), dict) else None
    step = spec.step
    if not isinstance(step, tuple):
        step = (step, step)
    if seed_walkable is None and spec.open_cells and origin:
        # A door the picture shows is an object hung on a wall cell, and the
        # wall keeps the cell shut.  Clear the cells so the hero walks through
        # the door rather than only clicking it.
        opened = Image.new("L", collision.size, 0)
        opening = ImageDraw.Draw(opened)
        for chunk_x, chunk_y, column, row in spec.open_cells:
            cell_x = chunk_x * (step[0] or 0) + column
            cell_y = chunk_y * (step[1] or 0) + row
            centre_x = origin["x"] + (cell_x - cell_y) * TILE_WIDTH // 2
            centre_y = origin["y"] + (cell_x + cell_y) * TILE_HEIGHT // 2
            opening.polygon([
                (centre_x, centre_y - TILE_HEIGHT // 2),
                (centre_x + TILE_WIDTH // 2, centre_y),
                (centre_x, centre_y + TILE_HEIGHT // 2),
                (centre_x - TILE_WIDTH // 2, centre_y),
            ], fill=255)
        # Neighbouring diamonds share an edge, and a wall's tall art leans over
        # the cells beside it, so the seam keeps a pixel or two of wall.  The
        # cleared ground grows by a body's width of pixels, which leaves the
        # wall cells themselves standing.
        opened = opened.filter(ImageFilter.MaxFilter(5))
        collision.paste(0, mask=opened)
        print(f"  opened {len(spec.open_cells)} door cells")
    if spec.open_passages:
        draw = ImageDraw.Draw(collision)
        for x0, y0, x1, y1, width in spec.open_passages:
            draw.line([(x0, y0), (x1, y1)], fill=0, width=width)
            radius = width // 2
            for x, y in ((x0, y0), (x1, y1)):
                draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=0)
    if spec.open_circles:
        draw = ImageDraw.Draw(collision)
        for x, y, radius in spec.open_circles:
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=0)
    # The only invisible wall in the game: the gaps at the area's rim that would
    # lead into the next area.  They also go into the layout so the client can
    # draw a rock lip over them.
    seals = [] if seed_walkable is not None else seal_exits(scene, collision)
    seed_spawn = None
    if seed_built:
        # The start is read on the mask the hero will walk.
        seed_spawn = spawn_point(scene, spawn_anchor(scene, collision))
        if raw_seed_blocks is not None or seed_walkable is not None:
            way_pixels = [(int(way["x"]), int(way["y"]))
                          for way in layout.get("ways", ())
                          if not ((way.get("rampWidth") or 0) > 2)]
            joined = join_way_floor(collision, scene, seed_spawn,
                                    way_pixels=way_pixels)
            if joined:
                print(f"  {joined} ways joined to the map's floor")
        elif seed_walkable is None:
            joined = join_way_floor(collision, scene, seed_spawn)
            if joined:
                print(f"  {joined} ways joined to the map's floor")
        seed_spawn = nearest_floor_point(collision, seed_spawn)
    if spec.trim_unreachable_floor:
        seed_spawn = spawn_point(scene, spawn_anchor_from_collision(scene, collision))
    # Avoid decoding an 87M-pixel image through a browser canvas for every map.
    # The runtime reads this compressed one-bit mask directly.
    collision_bits = np.packbits(
        np.asarray(collision, dtype=np.uint8).reshape(-1) > 127,
        bitorder="little",
    ).tobytes()
    collision_blob = struct.pack("<II", collision.width, collision.height) \
        + zlib.compress(collision_bits, level=9)
    (ASSET_ROOT / f"{spec.slug}-walls-collision.bin").write_bytes(collision_blob)
    water_entry = None
    if water_block is not None and water_block.getbbox() is not None:
        water_bits = np.packbits(
            np.asarray(water_block, dtype=np.uint8).reshape(-1) > 127,
            bitorder="little",
        ).tobytes()
        water_blob = struct.pack("<II", water_block.width, water_block.height) \
            + zlib.compress(water_bits, level=9)
        (ASSET_ROOT / f"{spec.slug}-water-collision.bin").write_bytes(water_blob)
        water_entry = versioned_world_asset(
            f"assets/d2survivors/maps/worlds/{spec.slug}-water-collision.bin")
    # The mask is what the hero actually feels, so it decides where they start:
    # the open floor the mask leaves rather than a doorway gap.
    layout["spawn"] = (
        {"x": layout["walkable"]["x"],
         "y": layout["walkable"]["y"] - WALK_ROUTE_WAYPOINT_OFFSET}
        if spec.walk_route or spec.walk_route_extra
        else spawn_point(scene, spec.spawn_cell)
        if spec.spawn_cell
        else seed_spawn or spawn_point(scene, spawn_anchor(scene, collision))
    )
    if spec.trim_unreachable_floor:
        layout["spawn"] = spawn_point(scene, spawn_anchor_from_collision(scene, collision))
    if spec.spawn_cell:
        # A prop can stand on the chosen cell's middle: the hero starts on the
        # nearest clear point of the mask, not inside the fire pit's coals.
        layout["spawn"] = nearest_floor_point(collision, layout["spawn"])
    layout["seals"] = seals
    if spec.hide_walls is not None and origin:
        # The plot's walls step aside while the hero stands in it: the client
        # needs the plot as its map pixels, the space it tests him in.
        chunk_x, chunk_y, column0, row0, column1, row1 = spec.hide_walls
        corners = [
            (chunk_x * (step[0] or 0) + column, chunk_y * (step[1] or 0) + row)
            for column in (column0, column1) for row in (row0, row1)
        ]
        pixels_x = [origin["x"] + (cell_x - cell_y) * TILE_WIDTH // 2
                    for cell_x, cell_y in corners]
        pixels_y = [origin["y"] + (cell_x + cell_y) * TILE_HEIGHT // 2
                    for cell_x, cell_y in corners]
        layout["shelters"] = [{
            "left": min(pixels_x) - TILE_WIDTH // 2,
            "top": min(pixels_y) - TILE_HEIGHT // 2,
            "right": max(pixels_x) + TILE_WIDTH // 2,
            "bottom": max(pixels_y) + TILE_HEIGHT // 2,
        }]
        print(f"  walls hide inside {spec.hide_walls[2:]}")
    if spec.bake_walls_to_ground:
        baked = runtime_ground.convert("RGBA")
        for instance in sorted(layout["instances"], key=lambda item: item["order"]):
            cel = walls.crop((instance["sx"], instance["sy"],
                              instance["sx"] + instance["w"],
                              instance["sy"] + instance["h"]))
            if cel.size != (instance["w"], instance["h"]):
                cel = cel.resize((instance["w"], instance["h"]), Image.Resampling.LANCZOS)
            baked.alpha_composite(cel, (instance["x"], instance["y"]))
        baked.save(ASSET_ROOT / f"{spec.slug}-ground.png", optimize=True)
        print(f"  baked {len(layout['instances'])} wall strips into the ground")
    walls.save(ASSET_ROOT / f"{spec.slug}-walls.png", optimize=True)
    with (ASSET_ROOT / f"{spec.slug}-walls.json").open("w", encoding="utf-8") as handle:
        json.dump(layout, handle, separators=(",", ":"))
    lower_walls = sum(
        1 for layer in scene.layers if layer.kind == "wall" and layer.orientations
        for cell, orientation in zip(layer.cells, layer.orientations)
        if cell and not cell & 0x80000000 and cell & 0xFF and (orientation & 0xFF) >= 16
    )
    print(f"{spec.area}: {scene.width}x{scene.height} tiles, "
          f"ground {ground.width}x{ground.height}, {len(layout['instances'])} wall strips, "
          f"{lower_walls} lower-wall tiles, {void_cells} ground cells filled, "
          f"{len(seals)} exit cells sealed")
    return {
        "area": spec.area,
        "slug": spec.slug,
        "columns": scene.width,
        "rows": scene.height,
        "ground": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-ground.png"),
        "walls": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls.png"),
        "layout": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls.json"),
        "collision": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls-collision.bin"),
        **({"water": water_entry} if water_entry else {}),
        "groundTransparent": True,
        "imageWidth": layout["imageWidth"],
        "imageHeight": layout["imageHeight"],
        "tileWidth": TILE_WIDTH,
        "tileHeight": TILE_HEIGHT,
        **tile_fields,
    }


def versioned_world_asset(relative: str) -> str:
    """Give a map asset a content version so browsers drop stale copies."""
    bare = relative.split("?", 1)[0]
    path = PROJECT_ROOT / "src" / bare
    if not path.is_file():
        return relative
    data = path.read_bytes()
    if "a1-outer-cloister-" in bare:
        # Bump once so browsers drop the old Outer Cloister map with its waypoint trees.
        data += b"no-trees-1"
    digest = hashlib.sha1(data).hexdigest()[:10]
    return f"{bare}?v={digest}"


def existing_world_entry(spec: WorldSpec) -> dict:
    """Read manifest dimensions from an already-rendered world's layout."""
    layout_path = ASSET_ROOT / f"{spec.slug}-walls.json"
    layout = json.loads(layout_path.read_text(encoding="utf-8"))
    walkable = layout["walkable"]
    columns = round(walkable["halfWidth"] / (TILE_WIDTH // 2) + 0.5)
    rows = round((walkable["y"] - TOP_MARGIN) / (TILE_HEIGHT // 2))
    entry = {
        "area": spec.area,
        "slug": spec.slug,
        "columns": columns,
        "rows": rows,
        "ground": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-ground.png"),
        "walls": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls.png"),
        "layout": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls.json"),
        "collision": versioned_world_asset(f"assets/d2survivors/maps/worlds/{spec.slug}-walls-collision.bin"),
        "imageWidth": layout["imageWidth"],
        "imageHeight": layout["imageHeight"],
        "tileWidth": TILE_WIDTH,
        "tileHeight": TILE_HEIGHT,
    }
    if (ASSET_ROOT / f"{spec.slug}-water-collision.bin").is_file():
        entry["water"] = versioned_world_asset(
            f"assets/d2survivors/maps/worlds/{spec.slug}-water-collision.bin")
    if spec.act == 3:
        tile_dir = ASSET_ROOT / f"{spec.slug}-ground-tiles"
        columns = (layout["imageWidth"] + GROUND_TILE_SIZE - 1) // GROUND_TILE_SIZE
        rows = (layout["imageHeight"] + GROUND_TILE_SIZE - 1) // GROUND_TILE_SIZE
        urls = [
            f"assets/d2survivors/maps/worlds/{spec.slug}-ground-tiles/{row}-{column}.png"
            for row in range(rows) for column in range(columns)
        ]
        if tile_dir.is_dir() and all((PROJECT_ROOT / "src" / url).is_file() for url in urls):
            entry.update({
                "groundTileWidth": GROUND_TILE_SIZE,
                "groundTileHeight": GROUND_TILE_SIZE,
                "groundTileColumns": columns,
                "groundTileRows": rows,
                "groundTiles": urls,
            })
    return entry


def write_manifest(entries: list[dict]) -> None:
    lines = [
        "// Generated by tools/build_d2_worlds.py -- do not edit by hand.",
        "// Each entry is an area assembled from Diablo II's own DS1 map chunks,",
        "// drawn at the preset's native 160x80 tile scale.",
        "",
        "export interface D2WorldEntry {",
        "  readonly area: string;",
        "  readonly slug: string;",
        "  readonly columns: number;",
        "  readonly rows: number;",
        "  readonly ground: string;",
        "  readonly walls: string;",
        "  readonly layout: string;",
        "  readonly collision: string;",
        "  readonly water?: string;",
        "  readonly groundTransparent?: boolean;",
        "  readonly imageWidth: number;",
        "  readonly imageHeight: number;",
        "  readonly tileWidth: number;",
        "  readonly tileHeight: number;",
        "  readonly groundTileWidth?: number;",
        "  readonly groundTileHeight?: number;",
        "  readonly groundTileColumns?: number;",
        "  readonly groundTileRows?: number;",
        "  readonly groundTiles?: readonly string[];",
        "}",
        "",
        "export const D2_WORLDS_BY_AREA: Readonly<Record<string, D2WorldEntry>> = {",
    ]
    for entry in entries:
        lines.append(f"  {json.dumps(entry['area'])}: {{")
        for key in ("area", "slug", "columns", "rows", "ground", "walls", "layout",
                    "collision", "water", "imageWidth", "imageHeight", "tileWidth", "tileHeight",
                    "groundTransparent", "groundTileWidth", "groundTileHeight",
                    "groundTileColumns", "groundTileRows", "groundTiles"):
            if key in entry:
                if key in ("ground", "walls", "layout", "collision", "water"):
                    value = versioned_world_asset(entry[key])
                elif key == "groundTiles":
                    value = [versioned_world_asset(url) for url in entry[key]]
                else:
                    value = entry[key]
                lines.append(f"    {key}: {json.dumps(value)},")
        lines.append("  },")
    lines.append("};")
    lines.append("")
    GENERATED_TS.write_text("\n".join(lines), encoding="utf-8")
    print(f"manifest {GENERATED_TS} ({len(entries)} worlds)")


def read_manifest() -> list[dict]:
    """Read the generated TS rows so a filtered act build can update itself."""
    if not GENERATED_TS.is_file():
        return []
    source = GENERATED_TS.read_text(encoding="utf-8")
    entries: list[dict] = []
    block_pattern = re.compile(r'^  ("(?:\\.|[^"\\])*"): \{\n(.*?)^  \},', re.M | re.S)
    for block in block_pattern.finditer(source):
        entry = {"area": json.loads(block.group(1))}
        for line in block.group(2).splitlines():
            field = re.match(r"    (\w+): (.*),$", line)
            if field:
                entry[field.group(1)] = json.loads(field.group(2))
        entries.append(entry)
    return entries


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--act", type=int, default=None,
                        help="Only build one act's worlds (default: all configured).")
    parser.add_argument("--area", default=None, help="Only build one area by name.")
    parser.add_argument("--skip-existing", action="store_true",
                        help="Reuse complete rendered worlds and only build missing outputs.")
    parser.add_argument("--preview", type=Path, default=None,
                        help="Write the uncropped render for inspection.")
    args = parser.parse_args(argv)

    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")
    specs = [spec for act, act_specs in sorted(WORLDS.items()) for spec in act_specs]
    if args.act is not None:
        specs = [spec for spec in specs if spec.act == args.act]
    if args.area:
        specs = [spec for spec in specs if spec.area.lower() == args.area.lower()]
    if not specs:
        raise SystemExit("No worlds selected")

    write_campaign_ramp_torch(args.source)

    entries = []
    for spec in specs:
        outputs = [ASSET_ROOT / f"{spec.slug}-{suffix}" for suffix in (
            "ground.png", "walls.png", "walls.json", "walls-collision.bin")]
        if args.skip_existing and all(path.is_file() for path in outputs):
            entries.append(existing_world_entry(spec))
        else:
            entries.append(write_world(spec, args.source, args.preview))
    everything = [spec for act, act_specs in sorted(WORLDS.items()) for spec in act_specs]
    if len(specs) == len(everything):
        write_manifest(entries)
    else:
        # Preserve worlds in the other acts while replacing every generated
        # area from this filtered build, including newly added map entries.
        replacements = {entry["area"]: entry for entry in entries}
        obsolete = {"Jail", "Catacombs"} if args.act == 1 else set()
        merged = []
        for entry in read_manifest():
            if entry["area"] in obsolete:
                continue
            merged.append(replacements.pop(entry["area"], entry))
        merged.extend(replacements.values())
        write_manifest(merged)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
