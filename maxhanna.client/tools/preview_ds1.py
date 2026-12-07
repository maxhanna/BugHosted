"""Render one DS1 preset to a PNG so the art can be looked at before it is built.

Used while choosing chunks for a world: it reads the preset's own tilesets, draws
it with the same renderer the world builder uses, and prints the object list so a
stairway's cells can be found.

Usage:
    python tools/preview_ds1.py global/tiles/act2/outdoors/tombent1.ds1 out.png --act 2
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import render_d2r_tristram as tristram  # noqa: E402
from build_d2_worlds import DEFAULT_SOURCE, load_chunk_tiles, load_palette  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preset")
    parser.add_argument("output", type=Path)
    parser.add_argument("--act", type=int, default=2)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args()

    catalogue: dict[tuple[int, int, int], tristram.Tile] = {}
    scene = load_chunk_tiles(args.source, args.preset, catalogue)
    palette = load_palette(args.source, args.act)
    image = tristram.render_scene(scene, catalogue, palette, None, True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    image.save(args.output)
    print(f"{args.preset}: {scene.width}x{scene.height} cells -> {image.width}x{image.height}px")
    for obj in scene.objects:
        print(f"  object {obj.kind} id={obj.object_id} cells=({obj.x / 5:.1f},{obj.y / 5:.1f})")


if __name__ == "__main__":
    main()
