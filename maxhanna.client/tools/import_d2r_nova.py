"""Bake the D2R HD lightning arcs into a complete animated Nova sprite sheet.

Diablo II: Resurrected draws Nova from the HD particle system
`hd/vfx/particles/missiles/electric_nova/electric_nova_missile.particles`.
It is a GPU particle effect, so there is no frame sheet to copy.  The effect is
built from the HD lightning arc textures in the D2R extract:

* ``hd/vfx/textures/energy/t_fx_lightning_singlearc_atlas_2x2_mono.texture``
  holds four full-height HD lightning bolts.
* ``hd/vfx/textures/energy/t_fx_lightningcurved_shockwave_atlas_1x4_black_white.texture``
  holds four curved shockwave bolts that wrap around the ring.
* ``hd/vfx/textures/energy/t_fx_lightningarc_atlas_2x2_mono.texture`` holds
  four thin forking arcs for the stray sparks around the ring.

Ten animation phases are baked as a horizontal sheet.  Each phase rescatters
the strands and stretches new shockwave strips around the ring, so the ring
crackles through a complete cast animation.  The runtime selects a frame from
the cast progress.

Usage:
    python tools/import_d2r_nova.py
    python tools/import_d2r_nova.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from import_d2r_holy_shield import decode_texture

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "effects" / "nova-ring.png"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-nova-ring.generated.ts"
DEFAULT_SOURCES = (
    Path("D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)

TEXTURE_ROOT = ("hd", "vfx", "textures", "energy")
ARC_ATLAS = TEXTURE_ROOT + ("t_fx_lightning_singlearc_atlas_2x2_mono.texture",)
BRANCH_ATLAS = TEXTURE_ROOT + ("t_fx_lightningarc_atlas_2x2_mono.texture",)
SHOCKWAVE_ATLAS = TEXTURE_ROOT + ("t_fx_lightningcurved_shockwave_atlas_1x4_black_white.texture",)
CELL_SIZE = 512
RING_RADIUS = 200
STRAND_COUNT = 11
SHOCKWAVE_STRANDS = 4
STRAY_ARCS = 9
RING_FRAMES = 10
FRAME_RATE = 25
SEED = 7717


def load_gray(path: Path) -> np.ndarray:
    """A mono texture as 0..1 brightness."""
    image = decode_texture(path).convert("RGBA")
    array = np.asarray(image).astype(np.float32)
    if array[..., 3].min() < 250:
        return np.maximum(array[..., 0], array[..., 3]) / 255.0
    return array[..., 0] / 255.0


def load_luminance(path: Path) -> np.ndarray:
    image = decode_texture(path).convert("RGBA")
    array = np.asarray(image).astype(np.float32) / 255.0
    # Black/white VFX textures keep the bolt in RGB, not in alpha.
    return np.maximum(np.maximum(array[..., 0], array[..., 1]), array[..., 2])


def load_arc_cells(source: Path) -> list[tuple[np.ndarray, float]]:
    gray = load_gray(source.joinpath(*ARC_ATLAS))
    cells: list[tuple[np.ndarray, float]] = []
    for row in range(2):
        for column in range(2):
            cell = gray[row * 512:(row + 1) * 512, column * 512:(column + 1) * 512].copy()
            _, xs = np.where(cell > 0.08)
            cells.append((cell, (float(xs.min()) + float(xs.max())) / 2.0))
    return cells


def load_branch_cells(source: Path) -> list[np.ndarray]:
    image = decode_texture(source.joinpath(*BRANCH_ATLAS)).convert("RGBA")
    alpha = np.asarray(image).astype(np.float32)[..., 3] / 255.0
    cells: list[np.ndarray] = []
    for row in range(2):
        for column in range(2):
            cell = alpha[row * 256:(row + 1) * 256, column * 256:(column + 1) * 256]
            ys, xs = np.where(cell > 0.08)
            cells.append(cell[ys.min():ys.max() + 1, xs.min():xs.max() + 1].copy())
    return cells


def load_shockwave_cells(source: Path) -> list[np.ndarray]:
    """The 1x4 curved shockwave atlas: four curved bolts, one per row."""
    atlas = load_luminance(source.joinpath(*SHOCKWAVE_ATLAS))
    height = atlas.shape[0] // 4
    cells: list[np.ndarray] = []
    for row in range(4):
        cell = atlas[row * height:(row + 1) * height].copy()
        cell = np.clip((cell - 0.03) / 0.83, 0.0, 1.3)
        cells.append(cell)
    return cells


def add_pixel(canvas: np.ndarray, dx: np.ndarray, dy: np.ndarray, values: np.ndarray) -> None:
    x0 = np.floor(dx).astype(int)
    y0 = np.floor(dy).astype(int)
    fx = dx - x0
    fy = dy - y0
    for ox, wx in ((0, 1.0 - fx), (1, fx)):
        for oy, wy in ((0, 1.0 - fy), (1, fy)):
            xx = x0 + ox
            yy = y0 + oy
            ok = (xx >= 0) & (xx < CELL_SIZE) & (yy >= 0) & (yy < CELL_SIZE)
            np.add.at(canvas, (yy[ok], xx[ok]), (values * wx * wy)[ok])


def splat(
    canvas: np.ndarray,
    src: np.ndarray,
    source_center_x: float,
    start_angle: float,
    span: float,
    radius: float,
    radial_scale: float,
    flip: bool,
) -> None:
    """Wrap one tall bolt around the ring along an arc of ``span`` radians."""
    height = src.shape[0]
    ys, xs = np.where(src > 0.06)
    values = src[ys, xs]
    if flip:
        ys = height - 1 - ys
    theta = start_angle + ((ys / (height - 1)) - 0.5) * span
    rr = radius + (xs - source_center_x) * radial_scale
    dx = CELL_SIZE / 2 + rr * np.cos(theta)
    dy = CELL_SIZE / 2 + rr * np.sin(theta)
    add_pixel(canvas, dx, dy, values)


def wrap_shockwave(
    canvas: np.ndarray,
    strip: np.ndarray,
    start_angle: float,
    span: float,
    radius: float,
    radial_scale: float,
    gain: float,
) -> None:
    """Wrap one curved HD shockwave strip around the ring."""
    height, width = strip.shape
    ys, xs = np.where(strip > 0.05)
    if not len(ys):
        return
    values = strip[ys, xs] * gain
    theta = start_angle + ((xs / (width - 1)) - 0.5) * span
    rr = radius + (ys - height / 2.0) * radial_scale
    dx = CELL_SIZE / 2 + rr * np.cos(theta)
    dy = CELL_SIZE / 2 + rr * np.sin(theta)
    add_pixel(canvas, dx, dy, values)


def stamp(
    canvas: np.ndarray,
    src: np.ndarray,
    center: tuple[float, float],
    angle: float,
    length: float,
) -> None:
    """Place one short stray arc at any angle inside or around the ring."""
    height, width = src.shape
    ys, xs = np.where(src > 0.06)
    values = src[ys, xs]
    scale = length / (height - 1)
    sy = (ys - (height - 1) / 2.0) * scale
    sx = (xs - (width - 1) / 2.0) * scale
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)
    dx = center[0] + sx * cos_a - sy * sin_a
    dy = center[1] + sx * sin_a + sy * cos_a
    add_pixel(canvas, dx, dy, values)


def blur(mask: np.ndarray, radius: float) -> np.ndarray:
    image = Image.fromarray(np.clip(mask * 255, 0, 255).astype(np.uint8), "L")
    return np.asarray(image.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32) / 255.0


def build_frame(
    phase: int,
    arcs: list[tuple[np.ndarray, float]],
    branches: list[np.ndarray],
    shockwaves: list[np.ndarray],
) -> Image.Image:
    rng = random.Random(SEED + phase * 131)
    core = np.zeros((CELL_SIZE, CELL_SIZE), dtype=np.float32)
    for index in range(STRAND_COUNT):
        cell, center_x = arcs[(index * 3 + phase * 5 + rng.randrange(4)) % 4]
        theta = (index / STRAND_COUNT) * math.tau + (phase / RING_FRAMES) * 0.22
        theta += rng.uniform(-0.10, 0.10)
        span = math.radians(rng.uniform(42, 74))
        radius = RING_RADIUS + rng.uniform(-7, 7)
        radial_scale = (RING_RADIUS * span / 512.0) * rng.uniform(0.24, 0.36)
        splat(
            core,
            cell * rng.uniform(0.6, 1.08),
            center_x,
            theta,
            span,
            radius,
            radial_scale,
            rng.random() < 0.5,
        )
    # Real curved HD shockwave strips wrap around the ring as broad hot arcs.
    shock = np.zeros((CELL_SIZE, CELL_SIZE), dtype=np.float32)
    for index in range(SHOCKWAVE_STRANDS):
        strip = shockwaves[(index + phase) % 4]
        start = index * math.tau / SHOCKWAVE_STRANDS + (phase / RING_FRAMES) * math.tau * 0.5
        span = math.radians(rng.uniform(95, 140))
        radius = RING_RADIUS + rng.uniform(-8, 8)
        wrap_shockwave(
            shock,
            strip,
            start,
            span,
            radius,
            radial_scale=rng.uniform(0.32, 0.44),
            gain=rng.uniform(0.48, 0.72),
        )
    stray = np.zeros((CELL_SIZE, CELL_SIZE), dtype=np.float32)
    for _ in range(STRAY_ARCS):
        cell = branches[rng.randrange(4)]
        theta = rng.uniform(0, math.tau)
        radius = RING_RADIUS * rng.uniform(0.52, 1.04)
        center = (
            CELL_SIZE / 2 + radius * math.cos(theta),
            CELL_SIZE / 2 + radius * math.sin(theta),
        )
        angle = theta + math.pi / 2 + rng.uniform(-0.9, 0.9)
        stamp(stray, cell * rng.uniform(0.45, 0.85), center, angle, rng.uniform(26, 66))
    core = np.clip(core, 0, 1.5)
    shock = np.clip(shock, 0, 1.3)
    stray = np.clip(stray, 0, 1.0)
    total = core + shock * 0.9 + stray * 0.85
    wide_haze = blur(total, 19.0)
    wide_halo = blur(total, 9.0)
    halo = blur(total, 4.0)
    mid = blur(total, 1.8)
    sharp = np.clip(0.60 * total + 0.70 * blur(total, 1.0), 0, 1.6)
    # Additive electric ramp: white-hot core, blue halo, faint violet haze.
    red = wide_haze * 55 + wide_halo * 40 + halo * 74 + mid * 135 + sharp * 210
    green = wide_haze * 80 + wide_halo * 60 + halo * 118 + mid * 190 + sharp * 238
    blue = wide_haze * 215 + wide_halo * 130 + halo * 195 + mid * 250 + sharp * 255
    rgb = np.stack([red, green, blue], axis=-1)
    # Soft clamp so crossed strands burn white instead of clipping to a flat core.
    rgb = 255.0 * (1.0 - np.exp(-rgb / 255.0))
    rgb = np.clip(rgb * 1.35, 0, 255)
    coverage = np.clip(np.max(rgb, axis=-1) / 255.0 * 1.25, 0, 1)
    safe = np.maximum(coverage, 0.004)[..., None]
    normalized = np.clip(rgb / safe, 0, 255)
    output = np.zeros((CELL_SIZE, CELL_SIZE, 4), dtype=np.uint8)
    output[..., :3] = normalized.astype(np.uint8)
    output[..., 3] = (coverage * 255).astype(np.uint8)
    return Image.fromarray(output, "RGBA")


def write_metadata(path: str, cell: int, frames: int, frame_rate: int) -> None:
    lines = [
        "/* Generated by tools/import_d2r_nova.py. Do not edit by hand. */",
        "",
        "export interface NovaRingArt {",
        "  path: string;",
        "  cell: number;",
        "  frames: number;",
        "  frameRate: number;",
        "}",
        "",
        "export const NOVA_RING_ART: NovaRingArt = {",
        f'  path: "{path}",',
        f"  cell: {cell},",
        f"  frames: {frames},",
        f"  frameRate: {frame_rate},",
        "};",
        "",
    ]
    METADATA.write_text("\n".join(lines), encoding="utf-8")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=None)
    args = parser.parse_args(argv)

    if args.source is not None:
        source = args.source
    else:
        source = next((path for path in DEFAULT_SOURCES if path.exists()), DEFAULT_SOURCES[0])
    if not source.exists():
        print(f"Source data folder not found: {source}", file=sys.stderr)
        return 1

    arcs = load_arc_cells(source)
    branches = load_branch_cells(source)
    shockwaves = load_shockwave_cells(source)
    sheet = Image.new("RGBA", (CELL_SIZE * RING_FRAMES, CELL_SIZE), (0, 0, 0, 0))
    for phase in range(RING_FRAMES):
        sheet.alpha_composite(build_frame(phase, arcs, branches, shockwaves), (phase * CELL_SIZE, 0))
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUTPUT, "PNG", optimize=True)
    write_metadata("assets/d2survivors/effects/nova-ring.png", CELL_SIZE, RING_FRAMES, FRAME_RATE)
    print(f"nova ring  {RING_FRAMES} frames  {sheet.width}x{sheet.height}  {OUTPUT.stat().st_size:,} bytes")
    print(f"wrote {OUTPUT.relative_to(PROJECT_ROOT)}")
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
