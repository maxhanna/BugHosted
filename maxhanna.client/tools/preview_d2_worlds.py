"""Render campaign DS1 worlds (or single chunks) to JPG for eyeballing Act 5."""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

import build_d2_worlds as build

OUT = build.PROJECT_ROOT / ".tmp-preview"
OUT.mkdir(exist_ok=True)


def save(image: Image.Image, name: str) -> None:
    background = Image.new("RGBA", image.size, (12, 12, 14, 255))
    background.alpha_composite(image.convert("RGBA"))
    thumb = background.convert("RGB")
    thumb.thumbnail((1400, 1400), Image.LANCZOS)
    target = OUT / f"{name}.jpg"
    thumb.save(target, quality=86)
    print(target, image.width, image.height)


def render_spec(spec) -> None:
    palette = build.load_palette(build.DEFAULT_SOURCE, spec.act)
    image, scene, _ = build.render_world(spec, build.DEFAULT_SOURCE, palette)
    save(image, spec.slug)
    print(f"  {scene.width}x{scene.height} cells")


def render_chunk(rel: str) -> None:
    """Render one DS1 on its own, no grid."""
    rel = rel.replace("\\", "/")
    if not rel.endswith(".ds1"):
        rel += ".ds1"
    if not rel.startswith("global/"):
        rel = "global/tiles/" + rel
    palette = build.load_palette(build.DEFAULT_SOURCE, 5)
    spec = build.WorldSpec("preview", "preview", 5, (rel,), 1, 1)
    image, scene, _ = build.render_world(spec, build.DEFAULT_SOURCE, palette)
    save(image, Path(rel).stem)
    print(f"  {scene.width}x{scene.height} cells")


def main(argv: list[str]) -> None:
    if not argv:
        raise SystemExit("usage: preview_d2_worlds.py <act> [chunk ...]")
    if Path(argv[0]).suffix.lower() == ".ds1" or "/" in argv[0]:
        for rel in argv:
            render_chunk(rel)
        return
    act = int(argv[0])
    table = {
        1: build.ACT1_WORLDS, 2: build.ACT2_WORLDS, 3: build.ACT3_WORLDS,
        4: build.ACT4_WORLDS, 5: build.ACT5_WORLDS, 6: build.ACT6_WORLDS,
    }
    chunks = argv[1:]
    if chunks:
        for rel in chunks:
            render_chunk(rel)
        return
    for spec in table[act]:
        render_spec(spec)


if __name__ == "__main__":
    main(sys.argv[1:])
