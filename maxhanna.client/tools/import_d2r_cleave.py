"""Build Cleave's sweeping weapon arc from the original D2R particle art.

The D2R Warlock Cleave has no 2D cel animation.  The game draws it as a ribbon
from ``hd/vfx/particles/overlays/warlock/cleave/vfx_cleave*.particles`` using
the extract's own VFX textures:

    mask/FX_T_HOGM_Trail_01_rotated_padded_faded   the soft trailing body
    mask/T_FX_polar_mesh_mask_noise_half           the torn, smoky ribbon edge
    mask/T_FX_Circle_mask_03                       the rounded blade head
    noise/T_FX_Noise_stringy_liquid_Tile_Mono      the torn liquid streaks
    noise/holybolt_T_FX_noise_swirl_01             the swirling energy inside
    gradient/FX_T_gradientMap_Eldritch_hexAll_01   the original eldritch colour rows
    gradient/T_FX_linearGradient                   the trail falloff

This tool renders the first, blue-violet-to-pink row of the original gradient
as a fast crescent sweep.  The blade leads on the right of the swing, the torn
ribbon trails behind it, and the whole band shrinks to a thin wisp as it ends.

The output is one row of square cels with the hero's origin at the left of the
cell.  The runtime rotates the strip to the player's facing.

Usage:
    python tools/import_d2r_cleave.py
    python tools/import_d2r_cleave.py --source "C:/path/to/d2r extract/data"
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
    TEXTURE_DIR,
    blur,
    load_gray,
    ramp_lookup,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "effects" / "cleave-sweep.png"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-cleave.generated.ts"

CELL = 256
FRAME_COUNT = 12
FRAME_RATE = 24
# The pivot sits inside the cell; the arc reaches forward to the right edge.
ORIGIN = (108, 128)
HALF_ARC = math.radians(66.0)
R_INNER = 86.0
R_OUTER = 134.0
R_PEAK = 112.0

TEXTURES = {
    "trail": ("mask", "FX_T_HOGM_Trail_01_rotated_padded_faded.texture"),
    "polar": ("mask", "T_FX_polar_mesh_mask_noise_half.texture"),
    "circle": ("mask", "T_FX_Circle_mask_03.texture"),
    "liquid": ("noise", "T_FX_Noise_stringy_liquid_Tile_Mono.texture"),
    "swirl": ("noise", "holybolt_T_FX_noise_swirl_01.texture"),
    "ramp": ("gradient", "FX_T_gradientMap_Eldritch_hexAll_01.texture"),
    "falloff": ("gradient", "T_FX_linearGradient.texture"),
}


def sample_tile(texture: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Bilinear-free wrapped sample of a 0..1 texture at 0..1 coordinates."""
    height, width = texture.shape
    x = np.mod(u, 1.0) * (width - 1)
    y = np.mod(v, 1.0) * (height - 1)
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    x1 = np.minimum(x0 + 1, width - 1)
    y1 = np.minimum(y0 + 1, height - 1)
    fx = x - x0
    fy = y - y0
    top = texture[y0, x0] * (1 - fx) + texture[y0, x1] * fx
    bottom = texture[y1, x0] * (1 - fx) + texture[y1, x1] * fx
    return top * (1 - fy) + bottom * fy


def load_ramp_row(source: Path, relative: tuple[str, ...], row: int) -> np.ndarray:
    """One of the four colour rows from the Eldritch hex gradient map."""
    from import_d2r_holy_shield import decode_texture

    image = decode_texture(source.joinpath(*TEXTURE_DIR, *relative)).convert("RGB")
    pixels = np.asarray(image, dtype=np.float64)
    row_pixels = pixels[int((row + 0.5) * image.height / 4)]
    return row_pixels


def bake_frames(source: Path) -> list[Image.Image]:
    size = (CELL, CELL)
    trail = blur(load_gray(source, TEXTURES["trail"], size), 1.0)
    polar = blur(load_gray(source, TEXTURES["polar"], size), 0.8)
    circle = blur(load_gray(source, TEXTURES["circle"], size), 0.8)
    liquid = blur(load_gray(source, TEXTURES["liquid"], size), 0.7)
    swirl = blur(load_gray(source, TEXTURES["swirl"], size), 0.7)
    falloff = blur(load_gray(source, TEXTURES["falloff"], size), 0.5)
    ramp = load_ramp_row(source, TEXTURES["ramp"], 0)  # blue -> violet -> pink/white

    ox, oy = ORIGIN
    ys, xs = np.mgrid[0:CELL, 0:CELL].astype(np.float64)
    dx = xs - ox
    dy = ys - oy
    radius = np.hypot(dx, dy)
    angle = np.arctan2(dy, dx)

    # Ribbon coordinate across its width and around the swing.
    radial = (radius - R_INNER) / (R_OUTER - R_INNER)
    arc_u = (angle + HALF_ARC) / (2.0 * HALF_ARC)
    radial_band = np.exp(-((np.clip(radial, 0.0, 1.0) - 0.55) / 0.32) ** 4)
    radial_band *= (radial > 0.0) & (radial < 1.0)

    frames: list[Image.Image] = []
    for frame in range(FRAME_COUNT):
        progress = frame / max(1, FRAME_COUNT - 1)
        phase = frame / FRAME_COUNT
        trail_span = math.radians(126.0)
        # The blade crosses the arc in the first half of the strip; the ribbon
        # then closes from the tail while the whole effect fades in the runtime.
        sweep = min(1.0, 0.12 + progress * 0.88 / 0.55)
        head = -HALF_ARC + min(1.0, sweep) * 2.0 * HALF_ARC
        tail = head - trail_span
        if progress > 0.55:
            close = (progress - 0.55) / 0.45
            tail = max(tail, -HALF_ARC + close * 2.0 * HALF_ARC * 0.86)
        tail = max(-HALF_ARC, min(tail, head))

        in_arc = (angle >= tail) & (angle <= head) & (angle >= -HALF_ARC) & (angle <= HALF_ARC)
        along = (angle - tail) / max(1e-5, head - tail)
        # Bright leading blade, softer wisps in the tail; fade the very ends.
        lead_weight = np.clip(along, 0.0, 1.0) ** 1.35
        edge_soft = np.clip((angle + HALF_ARC) / 0.16, 0.0, 1.0) * np.clip((HALF_ARC - angle) / 0.12, 0.0, 1.0)
        visible = in_arc.astype(np.float64) * edge_soft

        # Sample the game's own textures around the ribbon.
        u_arc = arc_u * 1.45 + phase * 0.85
        v_band = radial * 0.95 + phase * 0.35
        smoke = sample_tile(polar, u_arc, v_band)
        streaks = sample_tile(liquid, u_arc * 1.25 - phase * 0.55, v_band * 0.80 + phase * 0.20)
        wisps = sample_tile(swirl, arc_u * 1.1 + 0.25 + phase * 0.65, radial * 0.72 - phase * 0.30)
        soft_body = sample_tile(trail, arc_u * 0.85 + 0.08, radial * 0.70 + 0.15)
        blade_head = sample_tile(circle, arc_u * 2.0 + 0.1, radial * 0.9)
        liner = sample_tile(falloff, arc_u * 1.0, radial * 1.0)

        smoke_shape = np.clip(smoke * 0.65 + soft_body * 0.55, 0.0, 1.0)
        torn = np.clip((streaks * 0.75 + wisps * 0.55 - 0.22) * 1.8, 0.0, 1.0)
        body = radial_band * visible * (0.34 + 0.80 * smoke_shape) * (0.42 + 0.72 * torn)

        # The leading blade is a bright edge near the head of the swing, with a
        # crisp outer rim that follows the whole visible trail.
        head_angle = np.exp(-((angle - head + 0.045) / 0.14) ** 2)
        blade = radial_band * visible * head_angle * (0.75 + 0.55 * blade_head)
        blade += np.exp(-((radius - R_OUTER + 0.14) / 14.0) ** 2) * visible * head_angle * 0.60
        edge_line = (
            np.exp(-((radial - 0.88) / 0.075) ** 2)
            * visible
            * (0.30 + 0.70 * lead_weight)
            * (0.55 + 0.45 * torn)
        )

        # Soft outer haze and trailing smoke behind the bright ribbon.
        haze_band = np.exp(-((radius - R_PEAK - 6.0) / 34.0) ** 2) * visible
        haze = haze_band * (0.20 + 0.45 * wisps) * (0.25 + 0.75 * lead_weight) * 0.28
        tail_wisp = np.where(
            (angle >= tail - 0.20) & (angle <= head) & (angle >= -HALF_ARC),
            np.clip(1.0 - np.abs((angle - tail) / 0.22), 0.0, 1.0) * np.clip(0.7 - along, 0.0, 0.7),
            0.0,
        ) * radial_band

        density = np.clip(
            body * (0.50 + 0.58 * lead_weight) * 1.35
            + blade * 1.45
            + edge_line * 0.75
            + haze
            + tail_wisp * 0.55,
            0.0, 1.0,
        )
        density = np.where(density < 0.012, 0.0, density)

        # Blue-white rim and blade, blue-violet body, pink trailing wisps.
        heat = np.clip(
            0.10 + 0.22 * radial + 0.24 * lead_weight
            + 0.14 * torn + 0.30 * blade + 0.22 * edge_line + 0.08 * liner,
            0.08, 0.90,
        )
        colour = ramp_lookup(ramp, heat)
        # Lift the brightest edge and blade pixels toward a blue-white highlight.
        hot_white = np.clip((blade * 0.75 + edge_line * 0.50 + density * 0.25 - 0.35) * 1.8, 0.0, 1.0) * 0.72
        colour = colour * (1.0 - hot_white[..., None]) + np.array([214.0, 224.0, 255.0]) * hot_white[..., None]

        alpha = np.clip(density * 0.98, 0.0, 0.96) ** 0.82
        rgba = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(rgba, "RGBA"))
    return frames


def write_metadata(path: str, cell: tuple[int, int], origin: tuple[int, int],
                   frames: int, frame_rate: int) -> None:
    lines = [
        "/* Generated by tools/import_d2r_cleave.py. Do not edit by hand. */",
        "",
        "export interface CleaveSweepArt {",
        "  path: string;",
        "  cellWidth: number;",
        "  cellHeight: number;",
        "  originX: number;",
        "  originY: number;",
        "  frames: number;",
        "  frameRate: number;",
        "}",
        "",
        "export const CLEAVE_SWEEP_ART: CleaveSweepArt = {",
        f'  path: "{path}",',
        f"  cellWidth: {cell[0]},",
        f"  cellHeight: {cell[1]},",
        f"  originX: {origin[0]},",
        f"  originY: {origin[1]},",
        f"  frames: {frames},",
        f"  frameRate: {frame_rate},",
        "};",
        "",
    ]
    METADATA.write_text("\n".join(lines), encoding="utf-8")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args(argv)
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")

    frames = bake_frames(args.source)
    cell = (CELL, CELL)
    sheet = Image.new("RGBA", (cell[0] * len(frames), cell[1]), (0, 0, 0, 0))
    for index, frame in enumerate(frames):
        sheet.alpha_composite(frame, (index * cell[0], 0))
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUTPUT, "PNG", optimize=True)
    write_metadata(
        "assets/d2survivors/effects/cleave-sweep.png", cell, ORIGIN,
        len(frames), FRAME_RATE,
    )
    print(f"cleave sweep  {len(frames)} frames  cell {cell[0]}x{cell[1]}  "
          f"origin {ORIGIN[0]},{ORIGIN[1]}  {sheet.width}x{sheet.height}  "
          f"{OUTPUT.stat().st_size:,} bytes")
    print(f"wrote {OUTPUT.relative_to(PROJECT_ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
