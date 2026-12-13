from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
SLUG = "a3-kurast-docks"
layout = __import__("json").loads((ROOT / f"{SLUG}-walls.json").read_text())
ground = Image.open(ROOT / f"{SLUG}-ground.png").convert("RGBA")
walls = Image.open(ROOT / f"{SLUG}-walls.png").convert("RGBA")

SCALE = 0.25
canvas = Image.new("RGBA", (int(layout["backdropWidth"] * SCALE), int(layout["backdropHeight"] * SCALE)), (20, 24, 24, 255))
canvas.alpha_composite(ground.resize(canvas.size, Image.Resampling.LANCZOS))
for instance in layout["instances"]:
    crop = walls.crop((instance["sx"], instance["sy"], instance["sx"] + instance["w"], instance["sy"] + instance["h"]))
    crop = crop.resize((max(1, int(instance["w"] * SCALE)), max(1, int(instance["h"] * SCALE))), Image.Resampling.LANCZOS)
    canvas.alpha_composite(crop, (int(instance["x"] * SCALE), int(instance["y"] * SCALE)))
draw = ImageDraw.Draw(canvas)
font = ImageFont.load_default()
for index, instance in enumerate(layout["instances"]):
    if instance["w"] >= 96 and instance["h"] >= 96:
        x = int((instance["x"] + instance["w"] / 2) * SCALE)
        y = int((instance["y"] + instance["h"] / 2) * SCALE)
        draw.text((x - 5, y - 4), str(index), fill=(255, 40, 40, 255), font=font, stroke_width=1, stroke_fill=(0, 0, 0, 255))
canvas.convert("RGB").save("docks-map-indexed.png")
print(canvas.size)

# Contact sheet of the larger pieces, so roofs can be told from walls.
items = [(i, inst) for i, inst in enumerate(layout["instances"]) if inst["w"] >= 96 and inst["h"] >= 96]
cell_w, cell_h = 180, 220
cols = 8
rows = (len(items) + cols - 1) // cols
sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (35, 35, 35, 255))
sheet_draw = ImageDraw.Draw(sheet)
for slot, (index, instance) in enumerate(items):
    crop = walls.crop((instance["sx"], instance["sy"], instance["sx"] + instance["w"], instance["sy"] + instance["h"]))
    fit = min((cell_w - 12) / crop.width, (cell_h - 30) / crop.height, 1)
    crop = crop.resize((max(1, int(crop.width * fit)), max(1, int(crop.height * fit))), Image.Resampling.LANCZOS)
    left = (slot % cols) * cell_w + (cell_w - crop.width) // 2
    top = (slot // cols) * cell_h + 24
    sheet.alpha_composite(crop, (left, top))
    sheet_draw.text(((slot % cols) * cell_w + 6, (slot // cols) * cell_h + 5), f"{index}", fill=(255, 220, 120, 255), font=font)
sheet.convert("RGB").save("docks-instances-contact.png")
print(len(items), sheet.size)
