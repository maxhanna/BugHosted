"""Seal the drawn walls of an exported world's collision mask.

A world's collision PNG is baked by ``build_d2_worlds.py`` when the area is
built.  Some of the older exports predate the art-aligned masks the builder now
makes: their mask is a scatter of whole-cell stamps that sits off the wall art,
leaving swathes of drawn wall with no collision under it.  The Rogue Encampment
is one: its palisade stands over open mask, so the hero - and Teleport and the
leap - walk straight through the fence.

Rebaking the whole area fixes that, but it also repacks the wall atlas and
re-exports the ground, i.e. it changes how the town looks.  This tool instead
stamps what the drawn walls stand for into the mask that is already shipped:

* every wall the layout draws is stamped at the pixels its sprite covers, so the
  fence blocks where the fence is drawn - the base it stands on *and* the face it
  raises over the ground behind it, which is the part the hero was walking
  through;
* nothing already blocked is opened, so the map's rim, its sealed exits, its
  water and every cell the old mask covered all stay exactly as they were.

Usage:
    python tools/patch_d2_world_wall_collision.py a1-rogue-encampment
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image, ImageChops

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "maps" / "worlds"


def patch(slug: str) -> None:
    layout_path = ASSET_ROOT / f"{slug}-walls.json"
    atlas_path = ASSET_ROOT / f"{slug}-walls.png"
    mask_path = ASSET_ROOT / f"{slug}-walls-collision.png"
    for path in (layout_path, atlas_path, mask_path):
        if not path.is_file():
            raise SystemExit(f"missing {path}")

    layout = json.loads(layout_path.read_text(encoding="utf-8"))
    atlas = Image.open(atlas_path).convert("RGBA")
    mask = Image.open(mask_path).convert("L")
    before = sum(1 for value in mask.getdata() if value > 127)
    walls_pixels = 0

    drawn = Image.new("L", mask.size, 0)
    for instance in layout.get("instances", []):
        x, y, width, height = instance["x"], instance["y"], instance["w"], instance["h"]
        sprite = atlas.crop((instance["sx"], instance["sy"],
                             instance["sx"] + width, instance["sy"] + height))
        alpha = sprite.getchannel("A").point(lambda value: 255 if value > 0 else 0)
        if alpha.getbbox() is None:
            continue
        walls_pixels += sum(1 for value in alpha.getdata() if value > 0)
        drawn.paste(255, (x, y), alpha)

    sealed = ImageChops.lighter(mask, drawn)
    added = sum(1 for value in sealed.getdata() if value > 127) - before
    sealed.save(mask_path, "PNG", optimize=True)
    print(f"{slug}: {added} drawn-wall pixels sealed"
          f" ({before} -> {before + added} blocked of {mask.width * mask.height};"
          f" {walls_pixels} wall-art pixels in the layout)")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("slug", help="World slug, e.g. a1-rogue-encampment")
    args = parser.parse_args()
    patch(args.slug)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
