from pathlib import Path
import sys

from PIL import Image, ImageDraw

TOOLS = Path("maxhanna.client/tools")
sys.path.insert(0, str(TOOLS))
import d2r_dcc as dcc

SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
PALETTE = SOURCE / "global" / "palette" / "units" / "pal.dat"
OVERLAYS = SOURCE / "global" / "overlays"
palette = [(r, g, b) for b, g, r in dcc.load_palette(PALETTE)]

candidates = ["lightningenchant.dcc", "lightningcast.dcc", "lightningcastrunesfront.dcc", "lightjet.dcc"]
for name in candidates:
    path = OVERLAYS / name
    if not path.exists():
        print("missing", name)
        continue
    animation = dcc.parse(path.read_bytes())
    direction = animation["dirs"][0]
    box = direction["box"]
    width, height = box[2], box[3]
    xmin, ymin = box[0], box[1]
    frames = []
    for index, frame in enumerate(direction["frames"]):
        canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        canvas.alpha_composite(
            dcc.frame_image(direction["bitmaps"][index], frame["width"], frame["height"], palette),
            (frame["xmin"] - xmin, frame["ymin"] - ymin),
        )
        frames.append(canvas)
    sheet = Image.new("RGBA", ((width + 8) * len(frames), height + 20), (20, 20, 20, 255))
    draw = ImageDraw.Draw(sheet)
    for index, frame in enumerate(frames):
        sheet.alpha_composite(frame, (index * (width + 8), 20))
        draw.text((index * (width + 8) + 2, 2), str(index), fill=(255, 255, 255, 255))
    out = Path(name.replace(".dcc", "-sheet.png"))
    sheet.save(out)
    print(name, "frames", len(frames), "box", box, "->", out, sheet.size)
