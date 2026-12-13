"""Temporary: render the Act 4 lava pieces so the river layout is visible."""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent / "tools"))
import render_d2r_tristram as tristram  # noqa: E402
from build_d2_worlds import load_chunk_tiles, load_palette  # noqa: E402

SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
PIECES = ["lavanew2", "lavae", "lavaw", "lavan", "lavas", "lavane",
          "lavase", "lavax", "forgew", "forgee", "entry1", "heart"]
palette = load_palette(SOURCE, 4)
thumbs = []
for name in PIECES:
    catalogue = {}
    scene = load_chunk_tiles(SOURCE, f"global/tiles/act4/lava/{name}.ds1", catalogue)
    image = tristram.render_scene(scene, catalogue, palette)
    image.thumbnail((460, 460))
    thumbs.append((name, image))

cell_w, cell_h = 480, 360
sheet = Image.new("RGB", (cell_w * 3, cell_h * 4), (20, 20, 20))
draw = ImageDraw.Draw(sheet)
for index, (name, image) in enumerate(thumbs):
    x = (index % 3) * cell_w
    y = (index // 3) * cell_h
    sheet.paste(image.convert("RGB"), (x + 10, y + 24), image)
    draw.text((x + 10, y + 6), name, fill=(255, 255, 255))
sheet.save(".tmp-lava-sheet.jpg", quality=85)
print("saved", sheet.size)
