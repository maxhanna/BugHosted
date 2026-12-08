"""Seal the drawn walls of an exported world's collision mask.

A world's collision PNG and its one-bit ``.bin`` are baked by
``build_d2_worlds.py`` when the area is built.  Some of the older exports
predate the art-aligned masks the builder now makes: their mask is a scatter of
whole-cell stamps that sits off the wall art, leaving swathes of drawn wall with
no collision under it.  The Rogue Encampment is one: its palisade stands over
open mask, so the hero - and Teleport and the leap - walk straight through the
fence.

Rebaking the whole area fixes that, but it also repacks the wall atlas and
re-exports the ground, i.e. it changes how the town looks.  This tool instead
stamps what the drawn walls stand for into the mask that is already shipped:

* a wall blocks the pixels of its own sprite **inside the cell it stands on**,
  and nothing else.  A wall sprite is taller than its cell and leans over the
  floor behind it; that overhanging art is deliberately left unblocked, because
  the floor under it is meant to be walked on (the client depth-sorts the hero
  against those strips).  The sprite is clipped to its cell's diamond, exactly
  as the builder's own ``wall_footprint_collision`` does;
* the leaning art is *opened* wherever the mask still blocks it, so a mask that
  was patched with the full sprite no longer fences off that floor;
* nothing else is opened: pixels inside a wall's own cell, the area's rim, its
  sealed exits and everything the builder blocked that a wall does not lean
  over all stay exactly as they were.

The mask is written to both the ``-walls-collision.png`` the tool has always
patched and the ``-walls-collision.bin`` the client actually reads.

Usage:
    python tools/patch_d2_world_wall_collision.py a1-rogue-encampment
"""

from __future__ import annotations

import argparse
import json
import struct
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"

TILE_WIDTH = 160
TILE_HEIGHT = 80


def cell_diamond() -> Image.Image:
    """One cell's own shape: the 160x80 diamond its wall stands on."""
    diamond = Image.new("L", (TILE_WIDTH, TILE_HEIGHT), 0)
    ImageDraw.Draw(diamond).polygon(
        [(TILE_WIDTH // 2, 1),
         (TILE_WIDTH - 2, TILE_HEIGHT // 2),
         (TILE_WIDTH // 2, TILE_HEIGHT - 1),
         (2, TILE_HEIGHT // 2)],
        fill=255,
    )
    return diamond


def sprite_offsets(layout: dict) -> dict[tuple[int, int, int, int], int]:
    """How far each packed sprite's box sits from its cell's left edge.

    The layout places a strip at ``cell_left + x0``, where the sprite box is
    ``x0`` pixels into its 160-wide cell and never wider than a cell allows
    (``0 <= x0 <= 160 - w``).  Two cells are 80 pixels apart on the screen, so a
    strip's own pixel column names ``x0`` modulo 80, and the same sprite key is
    placed with the same ``x0`` wherever it stands: reading the residue of every
    placement back out of the layout pins that offset exactly.
    """
    first_left = layout["cellOrigin"]["x"] - TILE_WIDTH // 2
    residues: dict[tuple[int, int, int, int], set[int]] = {}
    for instance in layout.get("instances", []):
        if instance.get("roof"):
            continue
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        residues.setdefault(key, set()).add((instance["x"] - first_left) % (TILE_WIDTH // 2))
    offsets: dict[tuple[int, int, int, int], int] = {}
    for key, rests in residues.items():
        width = key[2]
        candidates = [
            x0 for x0 in range(0, TILE_WIDTH + 1)
            if x0 % (TILE_WIDTH // 2) in rests and 0 <= x0 <= TILE_WIDTH - width
        ]
        # A sprite narrow enough to fit twice in a cell leaves two offsets that
        # both fit the placements; the leftmost is the one the builder packs.
        offsets[key] = candidates[0] if candidates else max(0, (TILE_WIDTH - width) // 2)
    return offsets


def patch(slug: str) -> None:
    layout_path = ASSET_ROOT / f"{slug}-walls.json"
    atlas_path = ASSET_ROOT / f"{slug}-walls.png"
    mask_path = ASSET_ROOT / f"{slug}-walls-collision.png"
    packed_path = ASSET_ROOT / f"{slug}-walls-collision.bin"
    for path in (layout_path, atlas_path, mask_path):
        if not path.is_file():
            raise SystemExit(f"missing {path}")

    layout = json.loads(layout_path.read_text(encoding="utf-8"))
    atlas = Image.open(atlas_path).convert("RGBA")
    # The packed mask is the one the client loads, so it is the mask that gets
    # patched; the PNG beside it is the same mask kept where a tool can read it.
    if packed_path.is_file():
        blob = packed_path.read_bytes()
        width, height = struct.unpack_from("<II", blob, 0)
        bits = np.unpackbits(
            np.frombuffer(zlib.decompress(blob[8:]), dtype=np.uint8), bitorder="little")[: width * height]
        mask = Image.fromarray(
            (bits.reshape(height, width).astype(np.uint8) * 255), "L")
    else:
        mask = Image.open(mask_path).convert("L")
    before = sum(1 for value in mask.getdata() if value > 127)

    offsets = sprite_offsets(layout)
    diamond = cell_diamond()

    drawn = Image.new("L", mask.size, 0)       # every wall's art, as drawn
    cells = Image.new("L", mask.size, 0)       # every wall's own cell
    footprint = Image.new("L", mask.size, 0)   # each wall's art inside its cell
    strips = 0
    for instance in layout.get("instances", []):
        if instance.get("roof"):
            # A roof hangs over the floor; it is not ground the hero walks on.
            continue
        key = (instance["sx"], instance["sy"], instance["w"], instance["h"])
        sprite = atlas.crop((instance["sx"], instance["sy"],
                             instance["sx"] + instance["w"],
                             instance["sy"] + instance["h"]))
        alpha = sprite.getchannel("A").point(lambda value: 255 if value > 0 else 0)
        if alpha.getbbox() is None:
            continue
        strips += 1
        drawn.paste(255, (instance["x"], instance["y"]), alpha)
        cell_left = instance["x"] - offsets[key]
        cell_top = int(round(float(instance["depth"]))) - TILE_HEIGHT
        cells.paste(255, (cell_left, cell_top), diamond)
        in_cell = Image.new("L", (TILE_WIDTH, TILE_HEIGHT), 0)
        in_cell.paste(alpha, (instance["x"] - cell_left, instance["y"] - cell_top), alpha)
        clipped = ImageChops.multiply(in_cell, diamond)
        if clipped.getbbox() is not None:
            footprint.paste(255, (cell_left, cell_top), clipped)

    # The area's sealed exits are the one thing a leaning wall may not open: they
    # are the invisible wall at the rim, not floor.
    seals = Image.new("L", mask.size, 0)
    seal_draw = ImageDraw.Draw(seals)
    for seal in layout.get("seals") or []:
        seal_draw.rectangle(
            (seal["x"], seal["y"], seal["x"] + seal["w"] - 1, seal["y"] + seal["h"] - 1),
            fill=255,
        )

    # Every pixel the wall art covers outside any wall's own cell is floor the
    # art merely leans over: it opens, unless a sealed exit stands there.
    overhang = drawn.copy()
    overhang.paste(0, (0, 0), cells)
    overhang.paste(0, (0, 0), seals)
    patched = mask.copy()
    patched.paste(0, (0, 0), overhang)
    patched = ImageChops.lighter(patched, footprint)

    after = sum(1 for value in patched.getdata() if value > 127)
    opened = sum(1 for value in ImageChops.subtract(mask, patched).getdata() if value > 127)
    added = sum(1 for value in ImageChops.subtract(patched, mask).getdata() if value > 127)
    patched.save(mask_path, "PNG", optimize=True)

    bits = np.packbits(
        np.asarray(patched, dtype=np.uint8).reshape(-1) > 127,
        bitorder="little",
    ).tobytes()
    packed_path.write_bytes(
        struct.pack("<II", patched.width, patched.height) + zlib.compress(bits, level=9)
    )

    print(f"{slug}: {strips} wall strips clipped to their own cells"
          f" ({before} -> {after} blocked of {patched.width * patched.height};"
          f" {opened} leaning pixels opened, {added} cell pixels sealed)")
    print(f"  wrote {mask_path.name} and {packed_path.name}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("slug", help="World slug, e.g. a1-rogue-encampment")
    args = parser.parse_args()
    patch(args.slug)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
