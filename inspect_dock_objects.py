import json
from pathlib import Path

import render_d2r_tristram as tristram

ROOT = Path("maxhanna.client/src/assets/d2survivors/maps/worlds")
source = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
scene = tristram.read_scene(source / "global/tiles/act3/docktown/docktown3.ds1")
palette = tristram.load_palette(source / "global" / "palette" / "act3" / "pal.dat")
object_palette = tristram.load_object_palette(source, palette)
sprites = tristram.build_object_sprites(scene, source, object_palette)
layout = json.loads((ROOT / "a3-kurast-docks-walls.json").read_text())
left, top, width, height = __import__("build_d2_worlds").crop_origin(scene)
lookup = {}
for index, instance in enumerate(layout["instances"]):
    lookup.setdefault((instance["x"], instance["y"], instance["w"], instance["h"]), []).append(index)
presets, tokens = tristram.load_object_mappings(source)
act = min(max(scene.act, 0), 4) + 1
classes = []
for obj in scene.objects:
    if obj.kind != 2 or obj.object_id >= 150:
        classes.append(None)
        continue
    class_name = presets.get((act, obj.object_id))
    if not class_name or class_name in tristram.AMBIENT_EFFECT_CLASSES:
        classes.append(class_name)
        continue
    if not tokens.get(tristram.OBJECT_TYPE_ALIASES.get(class_name, class_name)):
        classes.append(None)
        continue
    classes.append(class_name)
print("objects", len(scene.objects), "sprites", len(sprites), "wall_layout", len(layout["instances"]) - len(sprites))
# build_object_sprites keeps only some objects but sorts; map by coords.
for sprite in sprites:
    x, y = sprite.x - left, sprite.y - top
    matches = lookup.get((x, y, sprite.image.width, sprite.image.height))
    # Find the object class by position, allowing for repeated place.
    candidates = []
    for obj, cls in zip(scene.objects, classes):
        if cls is None:
            continue
        anchor_x, anchor_y = tristram.object_screen_position(scene, obj)
        if abs((anchor_x - left) - x) < 0.01 and abs((anchor_y - top) - y) < 0.01:
            candidates.append(cls)
    print("sprite", sprite.row, sprite.column, "class", candidates, "layout", matches, "size", sprite.image.size)
