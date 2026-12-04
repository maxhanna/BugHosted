"""Draw Act I's walk, as the walkthrough harness measured it on the real maps.

Reads the JSON the walk spec prints (ACT1_WALK_JSON), draws each area's ground
with where the hero stands, the way out he walks to and the way in he arrives by,
and writes one page showing every area's verdict.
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
doors = {record["next"]: record for record in records if record["through"]["steps"] < 0}
entries = {record["next"]: record for record in records if record["through"]["steps"] >= 0}

os.makedirs(OUT, exist_ok=True)
cards = []
for index, area in enumerate(order, start=1):
    slug = SLUGS[area]
    image = Image.open(os.path.join(BASE, slug + "-ground.png")).convert("RGB")
    walk = walks.get(area)
    entry = entries.get(area)
    door = doors.get(area)
    scale = 520 / image.width
    image = image.resize((520, int(image.height * scale)), Image.LANCZOS)
    mask = Image.open(os.path.join(BASE, slug + "-walls-collision.png")).convert("L")
    mask = mask.resize(image.size, Image.LANCZOS)
    draw = ImageDraw.Draw(image)
    shade = Image.new("RGBA", image.size, (8, 10, 16, 0))
    for y in range(0, mask.height, 2):
        for x in range(0, mask.width, 2):
            if mask.getpixel((x, y)) > 127:
                draw.point((x, y), (60, 64, 74))
    if walk:
        route = [(point["x"] * scale, point["y"] * scale) for point in walk["out"]["route"]]
        if len(route) > 1:
            draw.line(route, fill=(255, 255, 255), width=3)
        spawn = (walk["spawn"]["x"] * scale, walk["spawn"]["y"] * scale)
        mouth = (walk["mouth"]["x"] * scale, walk["mouth"]["y"] * scale)
        draw.ellipse([spawn[0] - 7, spawn[1] - 7, spawn[0] + 7, spawn[1] + 7], fill=(80, 235, 120), outline=(10, 40, 20))
        draw.ellipse([mouth[0] - 8, mouth[1] - 8, mouth[0] + 8, mouth[1] + 8], fill=(255, 196, 70), outline=(70, 40, 0))
        if route:
            end = route[-1]
            draw.line([end, mouth], fill=(255, 196, 70), width=2)
    if entry:
        inner = (entry["inner"]["x"] * scale, entry["inner"]["y"] * scale)
        draw.ellipse([inner[0] - 7, inner[1] - 7, inner[0] + 7, inner[1] + 7], fill=(90, 170, 255), outline=(10, 30, 80))
    if door:
        point = (door["mouth"]["x"] * scale, door["mouth"]["y"] * scale)
        draw.rectangle([point[0] - 7, point[1] - 7, point[0] + 7, point[1] + 7], fill=(205, 130, 255), outline=(60, 20, 80))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=82)
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    out_lines = []
    if walk:
        out_lines.append(f"out: {walk['out']['steps']} steps to the seam")
    if entry:
        out_lines.append(f"in: {entry['through']['steps']} steps from the seam")
    if door:
        out_lines.append(f"door to {door['next']}: {'reachable' if door['out']['reached'] else 'BROKEN'}")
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
        "image": encoded,
        "lines": out_lines,
        "verdict": verdict,
    })

tiles = []
for card in cards:
    colour = "#2f8f5b" if card["verdict"] == "PASS" else "#a83232"
    lines = "".join(f"<div class='line'>{line}</div>" for line in card["lines"]) or "<div class='line'>the act's end, at its boss</div>"
    tiles.append(f"""
    <section class="card">
      <header><span class="step">{card['index']}</span><h2>{card['area']}</h2></header>
      <img src="data:image/jpeg;base64,{card['image']}" alt="{card['area']}">
      <div class="foot"><span class="verdict" style="background:{colour}">{card['verdict']}</span>
        <span class="next">{('on to ' + card['next']) if card['next'] else 'Act I ends here'}</span></div>
      {lines}
    </section>""")

passed = sum(1 for card in cards if card["verdict"] == "PASS")
html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Act I, walked area by area</title>
<style>
  body {{ margin: 0; background: #0c0f16; color: #e8ecf6; font: 14px/1.4 "Segoe UI", system-ui, sans-serif; padding: 26px 30px 40px; }}
  h1 {{ font-size: 26px; margin: 0 0 4px; letter-spacing: .2px; }}
  p.lead {{ margin: 0 0 20px; color: #9aa6bd; }}
  .summary {{ display: flex; gap: 26px; margin: 0 0 24px; }}
  .summary div {{ background: #151a25; border: 1px solid #232b3a; border-radius: 10px; padding: 10px 16px; }}
  .summary b {{ font-size: 22px; display: block; }}
  .grid {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }}
  .card {{ background: #141926; border: 1px solid #232b3a; border-radius: 12px; overflow: hidden; }}
  header {{ display: flex; align-items: center; gap: 8px; padding: 8px 10px; }}
  header h2 {{ font-size: 13px; margin: 0; font-weight: 600; }}
  .step {{ width: 20px; height: 20px; border-radius: 50%; background: #2b3448; color: #cfd8ec; display: grid; place-items: center; font-size: 11px; }}
  img {{ display: block; width: 100%; height: auto; }}
  .foot {{ display: flex; align-items: center; justify-content: space-between; padding: 6px 10px 0; }}
  .verdict {{ font-size: 10px; font-weight: 700; letter-spacing: .8px; padding: 2px 7px; border-radius: 999px; }}
  .next {{ font-size: 10px; color: #93a0b8; }}
  .line {{ font-size: 10px; color: #7f8ca6; padding: 0 10px; }}
  .line:last-child {{ padding-bottom: 9px; }}
  .keys {{ display: flex; gap: 22px; margin: 22px 0 0; color: #9aa6bd; font-size: 12px; }}
  .dot {{ display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; }}
</style></head><body>
<h1>Act I, walked area by area</h1>
<p class="lead">Every seam the harness laid with the game's own placement code, then walked with the hero's own body over the real DS1 collision maps — out of each area and in to the next.</p>
<div class="summary">
  <div><b>{len(cards)}</b>areas in the act</div>
  <div><b>{len(walks)}</b>walk seams, both ways</div>
  <div><b>{len(doors)}</b>doors, walked to</div>
  <div><b style="color:{'#58c98a' if passed == len(cards) else '#e06060'}">{passed}/{len(cards)}</b>areas connect</div>
</div>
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
