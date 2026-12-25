"""Bake Apocalypse's pentagram of fire from the art the D2R extract ships.

`hd/missiles/apocalypse_missile.json` names one particle system,
`vfx/particles/missiles/chaos_apocalypse/vfx_chaos_apocalypse_pentagram.particles`.
Its ground mark is the extract's own decal:

    decal/T_FX_pentagram_basic_ALB      the circle and the five-point star

The decal is violet in the extract. In the game, the pentagram is drawn on the
floor by fire: only the strokes burn, and the spaces between them stay clear.
This tool takes the exact line shape from the decal's alpha channel, colours it
with the warm fire ramp the other Warlock fire bakes use, and breaks the lines
up with the extract's own fire textures:

    pyro/T_FX_firePlume_Plate_01             the flame cells on the strokes
    noise/T_FX_perlin_noise_bigger_01        the churn rolling along them
    noise/holybolt_T_FX_noise_swirl_02       the fine curl of the flame
    noise/T_FX_Noise_Cells_Conviction_glow_02 the hot grain

The first frames draw the circle and then each star stroke in turn. The rest
hold the whole burning pentagram and let the fire run along it. The frames are
baked two to one (wide then flat) because the game camera looks at the ground
as an isometric plane.

    missiles/d2-apocalypse/0000.webp ...    the frame strip
    missiles/manifest.json                  (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_apocalypse.py --source "D:/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from d2r_vfx_bake import (
    DEFAULT_SOURCE,
    blur,
    load_alpha,
    load_gray,
    publish,
    ramp_lookup,
)

RUNTIME_ID = "d2-apocalypse"
FRAME_WIDTH = 512
FRAME_HEIGHT = 256
SQUARE = 1024
FRAME_COUNT = 14
DRAW_FRAMES = 8
FRAME_DURATION_MS = 90

# Warm fire ramp: deep red at the cool edge, orange in the body, yellow-white
# at the hottest part of the stroke. Each stop is red, green, blue from 0 to 255.
FIRE_RAMP = np.array([
    [70, 6, 0],
    [150, 18, 0],
    [215, 48, 2],
    [245, 92, 8],
    [255, 142, 22],
    [255, 190, 58],
    [255, 228, 116],
    [255, 248, 204],
], dtype=np.float64)

TEXTURES = {
    "pentagram": ("decal", "T_FX_pentagram_basic_ALB.texture"),
    "plume": ("pyro", "T_FX_firePlume_Plate_01.texture"),
    "churn": ("noise", "T_FX_perlin_noise_bigger_01.texture"),
    "swirl": ("noise", "holybolt_T_FX_noise_swirl_02.texture"),
    "grain": ("noise", "T_FX_Noise_Cells_Conviction_glow_02.texture"),
}

# Geometry of the decal's own lines, in pixels of its 1024 square. The star
# vertices sit on the circle. The star is stroked top, lower right, upper left,
# upper right, lower left, back to top.
CENTER = 511.5
CIRCLE_RADIUS = 509.5
STAR_ANGLES_DEG = [-90.0, 54.0, 198.0, 342.0, 126.0, -90.0]


def stroke_order(width: int) -> tuple[np.ndarray, np.ndarray]:
    """For each pixel: the nearest line (0 = circle, 1..5 = star strokes) and
    how far along that line the pixel lies, from 0 at the start to 1 at the end.
    """
    factor = 1024.0 / width
    rows, cols = np.meshgrid(
        (np.arange(width, dtype=np.float64) + 0.5) * factor,
        (np.arange(width, dtype=np.float64) + 0.5) * factor,
        indexing="ij",
    )
    dx = cols - CENTER
    dy = rows - CENTER

    best_distance = np.full((width, width), np.inf, dtype=np.float64)
    best_stroke = np.zeros((width, width), dtype=np.int16)
    best_t = np.zeros((width, width), dtype=np.float64)

    # Circle: clockwise from the top point.
    best_distance = np.abs(np.hypot(dx, dy) - CIRCLE_RADIUS)
    angle = (np.degrees(np.arctan2(dy, dx)) + 90.0) % 360.0
    best_t = angle / 360.0

    # The five star chords.
    points = []
    for degree in STAR_ANGLES_DEG:
        rad = math.radians(degree)
        points.append((
            CENTER + math.cos(rad) * CIRCLE_RADIUS,
            CENTER + math.sin(rad) * CIRCLE_RADIUS,
        ))
    for index in range(5):
        ax, ay = points[index]
        bx, by = points[index + 1]
        line_x = bx - ax
        line_y = by - ay
        length2 = line_x * line_x + line_y * line_y
        t = np.clip(((cols - ax) * line_x + (rows - ay) * line_y) / length2, 0.0, 1.0)
        px = ax + line_x * t
        py = ay + line_y * t
        distance = np.hypot(cols - px, rows - py)
        closer = distance < best_distance
        best_distance = np.where(closer, distance, best_distance)
        best_stroke = np.where(closer, index + 1, best_stroke)
        best_t = np.where(closer, t, best_t)
    return best_stroke, best_t


def draw_fronts(frame: int) -> tuple[float, list[float]]:
    """How far the circle and the five star strokes are drawn at this frame."""
    if frame >= DRAW_FRAMES - 1:
        return 1.0, [1.0] * 5
    progress = (frame + 1) / DRAW_FRAMES
    # Circle first, then the star strokes one after another with a small overlap.
    circle = float(np.clip(progress / 0.25, 0.0, 1.0))
    start = 0.25
    span = 0.75
    duration = span * 0.4
    spacing = (span - duration) / 4.0
    star = [
        float(np.clip((progress - (start + index * spacing)) / duration, 0.0, 1.0))
        for index in range(5)
    ]
    return circle, star


def shifted(array: np.ndarray, x: float, y: float) -> np.ndarray:
    """Move a tiled texture by whole pixels; it wraps with no seam."""
    return np.roll(np.roll(array, int(round(y)), axis=0), int(round(x)), axis=1)


def bake_frames(source: Path) -> list[Image.Image]:
    size = (SQUARE, SQUARE)
    # The decal's alpha is the exact artwork of the circle and the star.
    lines = np.clip(load_alpha(source, TEXTURES["pentagram"], size) * 1.15, 0.0, 1.0)
    plume = blur(load_gray(source, TEXTURES["plume"], size), 1.0)
    churn = blur(load_gray(source, TEXTURES["churn"], size), 1.0)
    swirl = blur(load_gray(source, TEXTURES["swirl"], size), 1.0)
    grain = blur(load_gray(source, TEXTURES["grain"], size), 0.6)

    stroke, along = stroke_order(SQUARE)
    frames: list[Image.Image] = []
    for frame in range(FRAME_COUNT):
        circle_front, star_fronts = draw_fronts(frame)
        front = np.where(stroke == 0, circle_front, 0.0)
        for index in range(5):
            front = np.where(stroke == index + 1, star_fronts[index], front)
        # Soft leading edge on each stroke so the fire traces it instead of
        # popping whole lines in at once. Final fronts pass 1 so tips close.
        reveal = np.clip((front * 1.06 - along) / 0.025, 0.0, 1.0)
        drawn = lines * reveal

        phase = 2 * math.pi * frame / FRAME_COUNT
        drift_x = SQUARE * 0.30 * frame / FRAME_COUNT
        drift_y = SQUARE * 0.16 * frame / FRAME_COUNT
        plume_frame = shifted(plume, -drift_x, drift_y * 0.4)
        churn_frame = shifted(churn, drift_x * 0.7, -drift_y)
        swirl_frame = shifted(swirl, -drift_x * 0.4, -drift_y * 1.3)
        grain_frame = shifted(grain, drift_x * 1.6, drift_y * 1.2)

        texture = np.clip(
            0.42 * plume_frame + 0.28 * churn_frame + 0.20 * swirl_frame + 0.10 * grain_frame,
            0.0, 1.0,
        )
        flicker = np.clip((texture - 0.28) * 2.1, 0.0, 1.0)

        # Only the strokes burn. The decal line stays crisp and hot, while
        # ragged, texture-driven tongues lick out around it. The spaces inside
        # the star stay clear, so there is no filled ring or fire disc.
        body = np.clip(blur(drawn, 2.2) * 2.4 + drawn * 0.85, 0.0, 1.0)
        cells = np.clip(0.55 * plume_frame + 0.45 * grain_frame, 0.0, 1.0)
        # Break the even neon tube into flickering hot cells along the stroke.
        body *= 0.52 + 0.58 * np.clip((cells - 0.20) * 2.2, 0.0, 1.0)
        # Ragged flames climb off the line, so the edge is never a clean wire.
        flame_field = blur(drawn, 7.0) * 1.35 + blur(drawn, 17.0) * 1.25 + blur(drawn, 36.0) * 0.95
        flame_field = np.maximum(flame_field, np.roll(blur(drawn, 14.0), -12, axis=0) * 0.95)
        lick_noise = np.clip((plume_frame - 0.24) * 2.3, 0.0, 1.0) \
            * (0.35 + 0.65 * np.clip((churn_frame - 0.15) * 1.7, 0.0, 1.0))
        flame = np.clip((flame_field * (0.35 + 1.30 * lick_noise) - 0.18) * 3.0, 0.0, 1.0)
        far_field = blur(drawn, 34.0) * 1.1 + blur(drawn, 70.0) * 0.90
        far_noise = np.clip((swirl_frame - 0.34) * 2.2, 0.0, 1.0) \
            * np.clip((plume_frame - 0.30) * 2.4, 0.0, 1.0) * 1.8
        licks = np.clip((far_field * far_noise - 0.12) * 3.0, 0.0, 1.0)
        glow = blur(drawn, 48.0) * 0.75 + blur(drawn, 100.0) * 0.40
        pulse = 1.0 + 0.10 * math.sin(phase * 2.0)
        density = np.clip(
            (body * 1.0 + flame * 0.95 + licks * 0.85 + drawn * 0.35) * pulse
            + glow * (0.20 + 0.22 * flicker) * pulse,
            0.0, 1.0,
        )
        density = np.where(density < 0.02, 0.0, density)

        heat = np.clip(
            0.06 + 0.34 * body + 0.16 * drawn + 0.28 * flame + 0.22 * licks
            + 0.24 * density + 0.12 * flicker * drawn,
            0.0, 1.0,
        )
        colour = ramp_lookup(FIRE_RAMP, heat)
        alpha = np.clip(density * 1.38, 0.0, 1.0) ** 0.84
        # Shift the first draw frames slightly dimmer until the star closes.
        if frame < DRAW_FRAMES - 1:
            alpha *= 0.9

        square = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frame_image = Image.fromarray(square, "RGBA").resize(
            (FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.LANCZOS,
        )
        frames.append(frame_image)
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)

    publish(
        bake_frames(args.source),
        RUNTIME_ID,
        source="d2r extract hd apocalypse pentagram decal and fire particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
        frame_duration_ms=FRAME_DURATION_MS,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
