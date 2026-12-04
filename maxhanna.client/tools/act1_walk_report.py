"""Draw Act I's walk, as the walkthrough harness measured it on the real maps.

Reads the JSON the walk spec prints (ACT1_WALK_JSON), crops each area's ground
to the seam the hero crosses, and marks where he stands, the way he walked out
and the way he arrives in, with the door he opens.

    python -c "import json,io; ..." > tmp-act1-walk.json   # from the spec log
    python tools/act1_walk_report.py
"""

import base64
import io
import json
import os

from PIL import Image, ImageDraw

BASE = "src/assets/d2survivors/maps/worlds"
OUT = "tmp/act1-walk"

SLUGS = {
    "Rogue Encampment": "a1-rogue-encampment",
    "Blood Moor": "a1-blood-moor",
    "Cold Plains": "a1-cold-plains",
    "Stony Field": "a1-stony-field",
    "Dark Wood": "a1-dark-wood",
    "Black Marsh": "a1-black-marsh",
    "Tamoe Highland": "a1-tamoe-highland",
    "Monastery Gate": "a1-monastery-gate",
    "Outer Cloister": "a1-outer-cloister",
    "Barracks": "a1-barracks",
    "Jail": "a1-jail",
    "Inner Cloister": "a1-inner-cloister",
    "Cathedral": "a1-cathedral",
    "Catacombs": "a1-catacombs",
}

order = list(SLUGS)
records = json.load(open("tmp-act1-walk.json", encoding="utf-8"))
walks = {record["area"]: record for record in records if record["through"]["steps"] >= 0}
doors = {record["area"]: record for record in records if record["through"]["steps"] < 0}
entries = {record["next"]: record for record in records if record["through"]["steps"] >= 0}

os.makedirs(OUT, exist_ok=True)
cards = []
for index, area in enumerate(order, start=1):
    slug = SLUGS[area]
    walk = walks.get(area)
    entry = entries.get(area)
    door = doors.get(area)
    # Only the door the act walks on through: the same doorway seen from the far
    # side is the one already walked in by, and its card says so.
    if door and door["next"] != (order[index] if index < len(order) else ""):
        door = None
    ground = Image.open(os.path.join(BASE, slug + "-ground.png")).convert("RGB")
    mask = Image.open(os.path.join(BASE, slug + "-walls-collision.png")).convert("L")
    points = []
    if walk:
        points.append((walk["spawn"]["x"], walk["spawn"]["y"]))
        points.append((walk["mouth"]["x"], walk["mouth"]["y"]))
        points.extend((point["x"], point["y"]) for point in walk["out"]["route"])
    if entry:
        points.append((entry["inner"]["x"], entry["inner"]["y"]))
    if door:
        points.append((door["mouth"]["x"], door["mouth"]["y"]))
    if not points:
        # The act's last area has no seam of its own: its boss is the end.
        points = [(ground.width / 2, ground.height / 2)]
    left = max(0, int(min(p[0] for p in points)) - 260)
    top = max(0, int(min(p[1] for p in points)) - 260)
    right = min(ground.width, int(max(p[0] for p in points)) + 260)
    bottom = min(ground.height, int(max(p[1] for p in points)) + 260)
    left = min(left, max(0, right - 1200))
    top = min(top, max(0, bottom - 900))
    crop = (left, top, right, bottom)
    image = ground.crop(crop)
    walls = mask.crop(crop)
    scale = 520 / image.width
    image = image.resize((520, max(1, int(image.height * scale))), Image.LANCZOS)
    walls = walls.resize(image.size, Image.NEAREST)
    # The rock is laid over the ground, faint, so the seam reads against it.
    draw = ImageDraw.Draw(image)
    for y in range(walls.height):
        for x in range(walls.width):
            if walls.getpixel((x, y)) > 127:
                draw.point((x, y), (58, 62, 72))
    at = lambda point: ((point["x"] - left) * scale, (point["y"] - top) * scale)
    lines = []
    if walk:
        route = [at(point) for point in walk["out"]["route"]]
        if len(route) > 1:
            draw.line(route, fill=(255, 255, 255), width=3)
        spawn = at(walk["spawn"])
        mouth = at(walk["mouth"])
        draw.ellipse([spawn[0] - 8, spawn[1] - 8, spawn[0] + 8, spawn[1] + 8],
                     fill=(80, 235, 120), outline=(8, 36, 18), width=2)
        draw.ellipse([mouth[0] - 9, mouth[1] - 9, mouth[0] + 9, mouth[1] + 9],
                     fill=(255, 196, 70), outline=(64, 34, 0), width=2)
        if route:
            draw.line([route[-1], mouth], fill=(255, 196, 70), width=3)
        lines.append(f"out: {walk['out']['steps']} steps to the seam")
    if entry:
        inner = at(entry["inner"])
        draw.ellipse([inner[0] - 8, inner[1] - 8, inner[0] + 8, inner[1] + 8],
                     fill=(90, 170, 255), outline=(8, 26, 72), width=2)
        lines.append(f"in: {entry['through']['steps']} steps from the seam")
    if door:
        point = at(door["mouth"])
        draw.rectangle([point[0] - 8, point[1] - 8, point[0] + 8, point[1] + 8],
                       fill=(205, 130, 255), outline=(52, 18, 72), width=2)
        lines.append(f"door to {door['next']}: "
                     f"{'reachable' if door['out']['reached'] else 'BROKEN'}")
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=84)
    verdict = "PASS"
    if walk and (not walk["out"]["reached"] or not walk["out"]["standing"]):
        verdict = "BROKEN"
    if entry and not entry["through"]["reached"]:
        verdict = "BROKEN"
    if door and not (door["out"]["reached"] and door["out"]["clear"]):
        verdict = "BROKEN"
    cards.append({
        "index": index,
        "area": area,
        "next": walk["next"] if walk else "",
        "image": base64.b64encode(buffer.getvalue()).decode("ascii"),
        "lines": lines,
        "verdict": verdict,
    })

# The town's bridge, centred on the moor past it: both areas are drawn in one
# frame, so the join can be seen where it is made.
seam_panel = None
bridged = next((record for record in records
                if record["area"] == "Rogue Encampment" and record["next"] == "Blood Moor"
                and record.get("seam") and record["seam"].get("deck")), None)
if bridged:
    join = bridged["seam"]
    town_slug = SLUGS[bridged["area"]]
    moor_slug = SLUGS[bridged["next"]]
    # The grounds are cut out to their own floors, so they are laid with their
    # own transparency: pasting them opaque would black out the far map.
    town_ground = Image.open(os.path.join(BASE, town_slug + "-ground.png")).convert("RGBA")
    town_mask = Image.open(os.path.join(BASE, town_slug + "-walls-collision.png")).convert("L")
    moor_ground = Image.open(os.path.join(BASE, moor_slug + "-ground.png")).convert("RGBA")
    moor_mask = Image.open(os.path.join(BASE, moor_slug + "-walls-collision.png")).convert("L")
    # The moor is laid in the town's frame at the offset the placement chose.
    dx = int(join["entry"]["x"] - bridged["inner"]["x"])
    dy = int(join["entry"]["y"] - bridged["inner"]["y"])
    end = join["deck"]["end"]
    # Wide enough to hold the whole rim edge the deck runs into, so the floor
    # can be seen fanning out on both sides of the way on.
    left = max(0, int(end["x"] - 2500))
    top = max(0, int(end["y"] - 1650))
    right = min(town_ground.width, int(end["x"] + 2500))
    bottom = min(town_ground.height, int(end["y"] + 1650))
    size = (right - left, bottom - top)
    image = Image.new("RGBA", size, (10, 13, 20, 255))
    image.paste(moor_ground, (dx - left, dy - top), moor_ground)
    town_crop = town_ground.crop((left, top, right, bottom))
    image.paste(town_crop, (0, 0), town_crop)
    image = image.convert("RGB")
    # The rock of both maps is laid over the ground, faint, so the timber the
    # lane is cut through reads against it.
    for ground_mask, ox, oy in ((moor_mask, dx - left, dy - top), (town_mask, -left, -top)):
        crop_mask = ground_mask.crop((-ox, -oy, size[0] - ox, size[1] - oy))
        ink = Image.new("RGB", size, (58, 62, 72))
        image.paste(ink, (0, 0), crop_mask.point(lambda value: 92 if value > 127 else 0))
    draw = ImageDraw.Draw(image)
    at = lambda point: (point["x"] - left, point["y"] - top)
    deck = join["deck"]
    start = at(deck["start"])
    finish = at(deck["end"])
    # Dashed, so the deck's own line reads over the stone it is laid on.
    length = max(1, int(((finish[0] - start[0]) ** 2 + (finish[1] - start[1]) ** 2) ** 0.5))
    for step in range(0, length + 260, 34):
        before = min(step, length)
        after = min(step + 17, length)
        draw.line([
            start[0] + (finish[0] - start[0]) * before / length,
            start[1] + (finish[1] - start[1]) * before / length,
            start[0] + (finish[0] - start[0]) * after / length,
            start[1] + (finish[1] - start[1]) * after / length,
        ], fill=(255, 246, 210), width=3)
    rim = [at(point) for point in join["rim"] if point]
    if len(rim) == 4:
        draw.line(rim + [rim[0]], fill=(120, 200, 255), width=3)
    centre = at({"x": join["entry"]["x"], "y": join["entry"]["y"]})
    for point, fill, outline, radius in (
            (start, (160, 160, 170), (30, 32, 36), 6),
            (finish, (255, 196, 70), (64, 34, 0), 8),
            (centre, (90, 170, 255), (8, 26, 72), 8)):
        draw.ellipse([point[0] - radius, point[1] - radius, point[0] + radius, point[1] + radius],
                     fill=fill, outline=outline, width=2)
    scale = 1040 / image.width
    image = image.resize((1040, max(1, int(image.height * scale))), Image.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=86)
    seam_panel = {
        "image": base64.b64encode(buffer.getvalue()).decode("ascii"),
        "area": bridged["area"],
        "next": bridged["next"],
        "deck": (deck["start"], deck["end"]),
        "entry": join["entry"],
        "verdict": "PASS" if not bridged["problems"] else "BROKEN",
    }

tiles = []
for card in cards:
    colour = "#2f8f5b" if card["verdict"] == "PASS" else "#a83232"
    lines = "".join(f"<div class='line'>{line}</div>" for line in card["lines"]) \
        or "<div class='line'>the act's last area, at its boss</div>"
    tiles.append(f"""
    <section class="card">
      <header><span class="step">{card['index']}</span><h2>{card['area']}</h2></header>
      <img src="data:image/jpeg;base64,{card['image']}" alt="{card['area']}">
      <div class="foot"><span class="verdict" style="background:{colour}">{card['verdict']}</span>
        <span class="next">{('on to ' + card['next']) if card['next'] else 'Act I ends here'}</span></div>
      {lines}
    </section>""")

seam_html = ""
if seam_panel:
    seam_html = f"""
<section class="seam">
  <header><h2>The town's bridge, centred on {seam_panel['next']}</h2>
    <span class="verdict" style="background:{'#2f8f5b' if seam_panel['verdict'] == 'PASS' else '#a83232'}">{seam_panel['verdict']}</span></header>
  <img src="data:image/jpeg;base64,{seam_panel['image']}" alt="the join between the town and the moor">
  <div class="foot">
    <span>deck {int(seam_panel['deck'][0]['x'])},{int(seam_panel['deck'][0]['y'])}
      to {int(seam_panel['deck'][1]['x'])},{int(seam_panel['deck'][1]['y'])}</span>
    <span>joins at {int(seam_panel['entry']['x'])},{int(seam_panel['entry']['y'])}</span>
  </div>
  <div class="line">the deck's centreline runs into the middle of the moor's rim edge,
    so its floor fans out evenly on both sides of the way on</div>
</section>"""

passed = sum(1 for card in cards if card["verdict"] == "PASS")
door_cards = sum(1 for card in cards if any(line.startswith("door to") for line in card["lines"]))
seams = sum(1 for record in records if record["through"]["steps"] >= 0)
html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Act I, walked area by area</title>
<style>
  body {{ margin: 0; background: #0c0f16; color: #e8ecf6; font: 14px/1.4 "Segoe UI", system-ui, sans-serif; padding: 26px 30px 40px; }}
  h1 {{ font-size: 26px; margin: 0 0 4px; letter-spacing: .2px; }}
  p.lead {{ margin: 0 0 20px; color: #9aa6bd; max-width: 1080px; }}
  .summary {{ display: flex; gap: 26px; margin: 0 0 24px; }}
  .summary div {{ background: #151a25; border: 1px solid #232b3a; border-radius: 10px; padding: 10px 16px; }}
  .summary b {{ font-size: 22px; display: block; }}
  .grid {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }}
  .seam {{ background: #141926; border: 1px solid #232b3a; border-radius: 12px; overflow: hidden; margin: 0 0 18px; }}
  .seam header {{ display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; }}
  .seam h2 {{ font-size: 15px; margin: 0; font-weight: 600; }}
  .seam img {{ width: 100%; height: auto; }}
  .seam .foot {{ display: flex; gap: 22px; padding: 8px 14px 0; color: #93a0b8; font-size: 11px; }}
  .seam .line {{ padding-bottom: 11px; }}
  .card {{ background: #141926; border: 1px solid #232b3a; border-radius: 12px; overflow: hidden; }}
  header {{ display: flex; align-items: center; gap: 8px; padding: 8px 10px; }}
  header h2 {{ font-size: 13px; margin: 0; font-weight: 600; }}
  .step {{ width: 20px; height: 20px; border-radius: 50%; background: #2b3448; color: #cfd8ec; display: grid; place-items: center; font-size: 11px; }}
  img {{ display: block; width: 100%; height: auto; }}
  .foot {{ display: flex; align-items: center; justify-content: space-between; padding: 7px 10px 0; }}
  .verdict {{ font-size: 10px; font-weight: 700; letter-spacing: .8px; padding: 2px 7px; border-radius: 999px; }}
  .next {{ font-size: 10px; color: #93a0b8; }}
  .line {{ font-size: 10px; color: #7f8ca6; padding: 1px 10px 0; }}
  .line:last-child {{ padding-bottom: 9px; }}
  .keys {{ display: flex; gap: 22px; margin: 22px 0 0; color: #9aa6bd; font-size: 12px; flex-wrap: wrap; }}
  .dot {{ display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; }}
</style></head><body>
<h1>Act I, walked area by area</h1>
<p class="lead">Every seam is laid with the game's own placement code and walked with the hero's own body over the real DS1 collision maps: out of each area to its way on, and in through the seam to the next area's floor. Each picture is cropped to the join.</p>
<div class="summary">
  <div><b>{len(cards)}</b>areas in the act</div>
  <div><b>{seams}</b>walk seams, both ways</div>
  <div><b>{door_cards}</b>doors, walked to</div>
  <div><b style="color:{'#58c98a' if passed == len(cards) else '#e06060'}">{passed}/{len(cards)}</b>areas connect</div>
</div>
{seam_html}
<div class="grid">{''.join(tiles)}</div>
<div class="keys">
  <span><span class="dot" style="background:#50eb78"></span>where the hero arrives</span>
  <span><span class="dot" style="background:#ffc446"></span>the way out he walks to, and the route he walked</span>
  <span><span class="dot" style="background:#5aaaff"></span>the way in he arrives by</span>
  <span><span class="dot" style="background:#cd82ff"></span>a door he opens</span>
</div>
</body></html>"""

with io.open(os.path.join(OUT, "act1.html"), "w", encoding="utf-8", newline="\n") as page:
    page.write(html)
for card in cards:
    print(f"{card['index']:2d} {card['area']:18s} {card['verdict']:6s} {', '.join(card['lines'])}")
print(passed, "of", len(cards))
