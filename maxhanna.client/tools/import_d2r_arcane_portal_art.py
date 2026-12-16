"""Import the original Arcane Sanctuary portal as an animated sheet.

The portal behind Fire Eye in the Palace Cellar is the game's own object, not a
town portal: `objects.txt` lists it as `ArcaneSanctuaryPortal`, token `ay`, with
thirty frames of animation. It is the stone arch with the blue whirl inside it
that stands in front of the true tomb's doorway, and it is what the hero walks
through to reach the Arcane Sanctuary.

The object is drawn in two layers that share one origin: `tr`, the stone arch
itself, and `s2`, the blue whirl burning inside it. Both are the "on" state of
the object, lit, which is the portal while it is live, and the game composites
them in that order. The palette is the units palette the object is drawn with;
each cel carries the opaque black matte D2 renders transparent, so the
edge-connected black is keyed out of each layer before they are stacked, which
keeps the stonework's enclosed shadows and lets the whirl shine through it.

The portal's opening animation (`OP`) is imported next to the loop. The client
plays it when the portal appears and runs it backwards when it closes.

Outputs:

* `assets/d2survivors/objects/arcane-portal.png` - the live 30-frame sheet;
* `assets/d2survivors/objects/arcane-portal-open.png` - the opening sheet;
* `src/app/d2survivors/d2-arcane-portal-assets.generated.ts` - both paths, cell
  size and the object origin within each cell.

Usage:
    python tools/import_d2r_arcane_portal_art.py
"""

from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

import d2r_dcc as dcc
from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_PATH = Path("assets/d2survivors/objects/arcane-portal.png")
OPEN_ASSET_PATH = Path("assets/d2survivors/objects/arcane-portal-open.png")
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-arcane-portal-assets.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

# The live portal's layers, back to front: the object's "on" state, lit. The
# whirl burns inside the arch and the stonework is drawn over it, which is what
# the game shows - the frame in front, the blue light behind and within it. The
# extract ships the object's own cels rather than an HD redraw in this folder,
# so the sheet is the original artwork the game draws.
PORTAL_LAYERS = (
    ("global", "objects", "ay", "s2", "ays2litonhth.dcc"),
    ("global", "objects", "ay", "tr", "aytrlitonhth.dcc"),
)
PORTAL_OPEN_LAYERS = (
    ("global", "objects", "ay", "s2", "ays2litophth.dcc"),
    ("global", "objects", "ay", "tr", "aytrlitophth.dcc"),
)
# The cel's matte is pure black; the arch itself is dark stone that shades down
# to almost black, so a high threshold ate the stonework and left only the whirl.
BLACK_KEY_THRESHOLD = 8
# The whirl's cels carry a dark fringe of their own around the light.  The game
# draws that layer lit, so its near-black pixels go and the glow is what is left.
WHIRL_DARK_CUT = 48


def load_palette(path: Path) -> list[tuple[int, int, int]]:
    """Read a D2 palette, whose on-disk triples are BGR, as RGB."""
    return [(blue, green, red) for red, green, blue in dcc.load_palette(path)]


def key_out_outer_black(image: Image.Image, threshold: int = BLACK_KEY_THRESHOLD) -> Image.Image:
    """Remove the opaque black matte connected to the frame's transparency."""
    pixels = image.load()
    width, height = image.size
    outside = bytearray(width * height)
    queue: deque[tuple[int, int]] = deque()
    for y in range(height):
        for x in range(width):
            if pixels[x, y][3] != 0:
                continue
            outside[y * width + x] = 1
            queue.append((x, y))

    while queue:
        x, y = queue.popleft()
        for next_x, next_y in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if not (0 <= next_x < width and 0 <= next_y < height):
                continue
            index = next_y * width + next_x
            if outside[index]:
                continue
            red, green, blue, alpha = pixels[next_x, next_y]
            if alpha == 0 or max(red, green, blue) > threshold:
                outside[index] = 1
                continue
            pixels[next_x, next_y] = (red, green, blue, 0)
            outside[index] = 1
            queue.append((next_x, next_y))

    return image


def drop_dark_pixels(image: Image.Image, cut: int) -> Image.Image:
    """Clear the near-black fringe a lit layer carries around its light."""
    pixels = image.load()
    for y in range(image.height):
        for x in range(image.width):
            red, green, blue, alpha = pixels[x, y]
            if alpha and max(red, green, blue) < cut:
                pixels[x, y] = (red, green, blue, 0)
    return image


def build_sheet(source: Path, portal_layers=PORTAL_LAYERS) -> tuple[Image.Image, dict[str, int]]:
    palette = load_palette(source / "global" / "palette" / "units" / "pal.dat")

    layers = [dcc.parse(source.joinpath(*path).read_bytes())["dirs"][0] for path in portal_layers]
    # Both layers are anchored on the object's own origin, so the composite is
    # the union of their boxes and every cel keeps its place in it.
    box_x = min(layer["box"][0] for layer in layers)
    box_y = min(layer["box"][1] for layer in layers)
    cell_width = max(layer["box"][0] + layer["box"][2] for layer in layers) - box_x
    cell_height = max(layer["box"][1] + layer["box"][3] for layer in layers) - box_y
    frames = len(layers[0]["frames"])
    sheet = Image.new("RGBA", (cell_width * frames, cell_height), (0, 0, 0, 0))
    whirl = portal_layers[0][3] == "s2"
    for index in range(frames):
        for layer_index, direction in enumerate(layers):
            frame = direction["frames"][index]
            bitmap = direction["bitmaps"][index]
            image = key_out_outer_black(
                dcc.frame_image(bitmap, frame["width"], frame["height"], palette),
            )
            if whirl and layer_index == 0:
                image = drop_dark_pixels(image, WHIRL_DARK_CUT)
            sheet.alpha_composite(image, (index * cell_width + frame["xmin"] - box_x,
                                          frame["ymin"] - box_y))

    return sheet, {
        "frameWidth": cell_width,
        "frameHeight": cell_height,
        "frames": frames,
        "anchorX": -box_x,
        "anchorY": -box_y,
    }


def main() -> int:
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SOURCE
    lines = [
        "// Generated by tools/import_d2r_arcane_portal_art.py. Do not edit by hand.",
        "// The game's own Arcane Sanctuary portal (objects.txt token `ay`): the stone",
        "// arch with the blue whirl inside it that the Palace Cellar opens onto.",
        "",
    ]
    for name, portal_layers, asset_path in (
        ("D2_ARCANE_PORTAL_ART", PORTAL_LAYERS, ASSET_PATH),
        ("D2_ARCANE_PORTAL_OPEN_ART", PORTAL_OPEN_LAYERS, OPEN_ASSET_PATH),
    ):
        sheet, meta = build_sheet(source, portal_layers)
        output = PROJECT_ROOT / "src" / asset_path
        output.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(output, "PNG", optimize=True)
        lines.extend([
            f"export const {name} = {{",
            f'  path: "{asset_path.as_posix()}",',
            f'  frameWidth: {meta["frameWidth"]},',
            f'  frameHeight: {meta["frameHeight"]},',
            f'  frames: {meta["frames"]},',
            f'  anchorX: {meta["anchorX"]},',
            f'  anchorY: {meta["anchorY"]},',
            "} as const;",
            "",
        ])
        print(f"arcane portal {name}: {meta['frames']} frames of "
              f"{meta['frameWidth']}x{meta['frameHeight']} -> {asset_path.as_posix()} "
              f"({sheet.width}x{sheet.height})")
        print(f"origin: {meta['anchorX']},{meta['anchorY']} within each frame")
    GENERATED.write_text("\n".join(lines), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
