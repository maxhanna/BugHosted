"""Paint the monastery gate's stone ramp into its ground picture.

The map used to carry a flat tan plank strip laid by hand: it stopped short of
the gate and read as a slab floating over the void. This paints a proper stone
ramp instead - a paved deck between two stone kerbs, widening into a landing
the gate stands on - running from the courtyard paving down to the gate. The
ground the old strip covered is put back from the picture before it.

Usage: python tools/paint_monastery_gate_ramp.py <old ground.png>
"""
import sys
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

BASE = "src/assets/d2survivors/maps/worlds/"
old_path = sys.argv[1] if len(sys.argv) > 1 else "C:/Users/Saint/AppData/Local/Temp/gate-ground-old.png"

ground = Image.open(BASE + "a1-monastery-gate-ground.png").convert("RGBA")
old = Image.open(old_path).convert("RGBA")
if ground.size != old.size:
    raise SystemExit("old ground is a different size")

# 1. Put back the ground the flat strip covered.
changed = ImageChops.difference(ground, old).convert("RGB").convert("L")
changed = changed.point(lambda v: 255 if v > 6 else 0)
ground.paste(old, (0, 0), changed)

START = (2660.0, 1410.0)
END = (3129.0, 2440.0)
dx, dy = END[0] - START[0], END[1] - START[1]
length = (dx * dx + dy * dy) ** 0.5
ux, uy = dx / length, dy / length
px, py = -uy, ux

DECK = 92.0       # half the deck's width where it leaves the paving
LANDING = 150.0   # half the landing's width under the gate
KERB = 30.0       # the stone kerb outside the deck
FACE = 26.0       # the wall face under the kerb, seen from the near side
BACK = 14.0       # how far the ramp runs back under the paving
FRONT = 2.0       # how far it runs past the gate's threshold
SHADOW = 24.0
LANDING_RUN = 340.0

BOX = (2380, 1280, 3420, 2600)


def along(distance):
    return START[0] + ux * distance, START[1] + uy * distance


def half_at(distance):
    t = max(0.0, min(1.0, (distance - (length - LANDING_RUN)) / LANDING_RUN))
    t = t * t * (3 - 2 * t)
    return DECK + (LANDING - DECK) * t


def strip(back, front, left, right):
    ax, ay = along(-back)
    bx, by = along(length + front)
    return [
        (ax + px * left, ay + py * left),
        (bx + px * left, by + py * left),
        (bx + px * right, by + py * right),
        (ax + px * right, ay + py * right),
    ]


def ramp_polygon(outside=0.0, extra=0.0):
    """The deck's outline, sampled so the widening landing stays smooth."""
    points = []
    run = -BACK
    while run <= length + FRONT:
        half = half_at(run) + extra
        x, y = along(run)
        points.append((x + px * (half + outside), y + py * (half + outside)))
        run += 24.0
    half = half_at(length + FRONT) + extra
    x, y = along(length + FRONT)
    points.append((x + px * (half + outside), y + py * (half + outside)))
    back = []
    run = length + FRONT
    while run >= -BACK:
        half = half_at(run) + extra
        x, y = along(run)
        back.append((x - px * (half + outside), y - py * (half + outside)))
        run -= 24.0
    x, y = along(-BACK)
    back.append((x - px * (half_at(-BACK) + extra + outside), y - py * (half_at(-BACK) + extra + outside)))
    return points + back


def mask_of(polygon):
    shape = Image.new("L", ground.size, 0)
    ImageDraw.Draw(shape).polygon([(x, y) for x, y in polygon], fill=255)
    return np.array(shape, dtype=np.float32)[BOX[1]:BOX[3], BOX[0]:BOX[2]] / 255.0


# 2. The deck's paving: the courtyard's own slabs, mirrored so tiles hide.
paving = ground.crop((2100, 1010, 2550, 1310))
tile = Image.new("RGBA", (paving.width * 2, paving.height * 2))
tile.paste(paving, (0, 0))
tile.paste(paving.transpose(Image.FLIP_LEFT_RIGHT), (paving.width, 0))
tile.paste(paving.transpose(Image.FLIP_TOP_BOTTOM), (0, paving.height))
tile.paste(paving.transpose(Image.ROTATE_180), (paving.width, paving.height))

texture = Image.new("RGBA", (BOX[2] - BOX[0], BOX[3] - BOX[1]))
for ty in range(0, texture.height, tile.height):
    for tx in range(0, texture.width, tile.width):
        texture.paste(tile, (tx, ty))
texture = texture.filter(ImageFilter.GaussianBlur(0.5))

frame = np.array(ground, dtype=np.float32)
patch = np.array(texture, dtype=np.float32)
region = frame[BOX[1]:BOX[3], BOX[0]:BOX[2]]

# The ramp falls away from the courtyard: the paving cools toward the gate.
fall = []
for y in range(BOX[1], BOX[3]):
    t = max(0.0, min(1.0, (y - START[1]) / (END[1] - START[1])))
    fall.append(1.07 - 0.22 * t)
fall = np.repeat(np.array(fall, dtype=np.float32)[:, None], BOX[2] - BOX[0], axis=1)
for c in range(3):
    patch[..., c] = np.clip(patch[..., c] * fall, 0.0, 255.0)

deck = mask_of(ramp_polygon())
kerbs = np.clip(mask_of(ramp_polygon(outside=KERB)) - deck, 0.0, 1.0)
# The bridge stands above the ground, so its near wall shows under the kerb.
face = np.clip(mask_of(ramp_polygon(outside=KERB + FACE)) - mask_of(ramp_polygon(outside=KERB)), 0.0, 1.0)
face[:, (BOX[2] - BOX[0]) // 2:] = 0.0
shadow = np.clip(mask_of(ramp_polygon(outside=KERB + FACE + SHADOW)) - mask_of(ramp_polygon(outside=KERB + FACE)), 0.0, 1.0)

for c in range(3):
    region[..., c] = region[..., c] * (1.0 - shadow * 0.32)

kerb_paint = patch.copy()
for c in range(3):
    kerb_paint[..., c] = np.clip(kerb_paint[..., c] * 0.66 + 5.0, 0.0, 255.0)
face_paint = patch.copy()
for c in range(3):
    face_paint[..., c] = np.clip(face_paint[..., c] * 0.44 + 4.0, 0.0, 255.0)

for m, paint in ((deck, patch), (kerbs, kerb_paint), (face, face_paint)):
    for c in range(4):
        region[..., c] = region[..., c] * (1.0 - m) + paint[..., c] * m

frame[BOX[1]:BOX[3], BOX[0]:BOX[2]] = region
ground = Image.fromarray(np.clip(frame, 0, 255).astype(np.uint8), "RGBA")

# 3. Slabs across the deck, and the kerbs' own block joints.
draw = ImageDraw.Draw(ground)
run = 46.0
while run < length - 40:
    half = half_at(run) - 8
    x, y = along(run)
    draw.line(
        [(x + px * half, y + py * half), (x - px * half, y - py * half)],
        fill=(46, 44, 38, 96), width=2,
    )
    run += 58.0

run = 0.0
while run < length:
    half = half_at(run)
    x, y = along(run)
    for side in (1, -1):
        a = (x + px * half * side, y + py * half * side)
        b = (x + px * (half + KERB) * side, y + py * (half + KERB) * side)
        draw.line([a, b], fill=(18, 17, 14, 110), width=2)
    run += 52.0

# 4. Buttress piers along both kerbs, so the span reads as stone work.
pier = Image.new("RGBA", ground.size, (0, 0, 0, 0))
pier_draw = ImageDraw.Draw(pier)
run = 150.0
while run < length - 260:
    half = half_at(run)
    for side in (1, -1):
        inner = half - 2
        outer = half + KERB + 13
        points = []
        for dr, dc in ((-20, inner), (20, inner), (20, outer), (-20, outer)):
            x, y = along(run + dr)
            points.append((x + px * dc * side, y + py * dc * side))
        shade = (116, 111, 98, 255) if side == 1 else (92, 88, 77, 255)
        # Its own drop shadow, so the pier stands off the ground it reaches.
        pier_draw.polygon([(x + 6, y + 10) for x, y in points], fill=(0, 0, 0, 52))
        pier_draw.polygon(points, fill=shade)
        pier_draw.line(points + [points[0]], fill=(26, 24, 20, 210), width=2)
    run += 230.0

pier_np = np.array(pier, dtype=np.float32)
frame = np.array(ground, dtype=np.float32)
region = frame[BOX[1]:BOX[3], BOX[0]:BOX[2]]
pier_box = pier_np[BOX[1]:BOX[3], BOX[0]:BOX[2]]
alpha = pier_box[..., 3:4] / 255.0
for c in range(4):
    region[..., c] = region[..., c] * (1.0 - alpha[..., 0]) + pier_box[..., c] * alpha[..., 0]
frame[BOX[1]:BOX[3], BOX[0]:BOX[2]] = region
ground = Image.fromarray(np.clip(frame, 0, 255).astype(np.uint8), "RGBA")
draw = ImageDraw.Draw(ground)

# 5. Kerb edges: a dark seam on the deck side, a light top on the outer side.
for side in (1, -1):
    inner = []
    outer = []
    run = -BACK
    while run <= length + FRONT:
        half = half_at(run)
        x, y = along(run)
        inner.append((x + px * half * side, y + py * half * side))
        outer.append((x + px * (half + KERB) * side, y + py * (half + KERB) * side))
        run += 20.0
    draw.line(inner, fill=(22, 20, 17, 170), width=3)
    draw.line(outer, fill=(88, 84, 72, 170), width=3)

# 6. A stone threshold across the ramp where the gate stands.
for offset in (0.0, 8.0, 16.0):
    x, y = along(length - 6 + offset)
    half = half_at(length - 6 + offset) - 6
    draw.line(
        [(x + px * half, y + py * half), (x - px * half, y - py * half)],
        fill=(54, 51, 43, 110), width=2,
    )

ground.save(BASE + "a1-monastery-gate-ground.png")
print("painted", ground.size)
