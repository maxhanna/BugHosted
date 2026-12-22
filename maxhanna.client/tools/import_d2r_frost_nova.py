"""Bake the Frost Nova frost wave from the HD Diablo II: Resurrected VFX textures.

The HD Frost Nova particle effect (`fx_ice_frost_nova.particles`) draws a wide
wave of pale blue-white mist around the caster.  It uses HD cloud/smoke noise,
the wavy fluid-band noise and snowflake sprites to build that wave.  The old
importer stamped the low-resolution classic `frostnova.dcc` puffs, which read
as a ring of blue blobs with a dark outline instead of a frosted wave.

This importer samples the same HD textures the HD effect uses:

  * `T_FX_cloud_noise_03.texture`            soft cloud billows
  * `T_FX_smokey_02.texture`                 fine smoke wisps
  * `T_FX_Noise_FluidBands_Spikey_02.texture` wavy frosted streaks
  * `T_FX_snowflake_atlas_4x2_alphachannel.texture` sparkle crystals

It builds one ring texture: a broad, soft mist band that is dense and bright
on the outer crest, fades gently toward the caster, and carries white sparkles.
The runtime scales this ring from the caster out to the field radius.

Usage:
    python tools/import_d2r_frost_nova.py
    python tools/import_d2r_frost_nova.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from import_d2r_holy_shield import decode_texture

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "effects" / "frost-nova-ring.png"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-frost-nova.generated.ts"
DEFAULT_SOURCES = (
    Path("D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)

TEXTURE_ROOT = ("hd", "vfx", "textures")
CLOUD_TEXTURE = TEXTURE_ROOT + ("noise", "T_FX_cloud_noise_03.texture")
SMOKE_TEXTURE = TEXTURE_ROOT + ("noise", "T_FX_smokey_02.texture")
BANDS_TEXTURE = TEXTURE_ROOT + ("noise", "T_FX_Noise_FluidBands_Spikey_02.texture")
SNOWFLAKE_TEXTURE = TEXTURE_ROOT + ("particulate", "T_FX_snowflake_atlas_4x2_alphachannel.texture")

FRAME_RATE = 16
FRAME_COUNT = 14
SIZE = 1024
# Fraction of the image half-size where the visible wave edge sits.  The
# runtime divides by the same value (FROST_NOVA_VISIBLE_EDGE) so the edge lands
# exactly on the field radius.
VISIBLE_EDGE = 0.97
OUTER_PIXELS = (SIZE / 2) * VISIBLE_EDGE

SPARKLE_SEED = 20261222


def load_luminance(path: Path) -> np.ndarray:
    image = decode_texture(path).convert("RGBA")
    pixels = np.asarray(image, dtype=np.float32) / 255.0
    return pixels[..., 0]


def load_alpha(path: Path) -> np.ndarray:
    image = decode_texture(path).convert("RGBA")
    return np.asarray(image, dtype=np.float32)[..., 3] / 255.0


def sample_wrap(texture: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Bilinear sample a texture with tiled coordinates."""
    height, width = texture.shape
    x = (u % 1.0) * width
    y = (v % 1.0) * height
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    x1 = (x0 + 1) % width
    y1 = (y0 + 1) % height
    x0 %= width
    y0 %= height
    fx = x - np.floor(x)
    fy = y - np.floor(y)
    top = texture[y0, x0] * (1 - fx) + texture[y0, x1] * fx
    bottom = texture[y1, x0] * (1 - fx) + texture[y1, x1] * fx
    return top * (1 - fy) + bottom * fy


def smoothstep(edge0: float, edge1: float, value: np.ndarray) -> np.ndarray:
    t = np.clip((value - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def ramp(brightness: np.ndarray) -> np.ndarray:
    """Map brightness 0..1 to the frost ramp: cobalt -> pale cyan -> white."""
    stops = (
        (0.0, (56, 122, 212)),
        (0.42, (124, 182, 240)),
        (0.75, (202, 228, 252)),
        (1.0, (255, 255, 255)),
    )
    result = np.zeros(brightness.shape + (3,), dtype=np.float32)
    for index in range(len(stops) - 1):
        start_at, start_rgb = stops[index]
        end_at, end_rgb = stops[index + 1]
        if index == 0:
            mask = brightness <= end_at
        elif index == len(stops) - 2:
            mask = brightness > start_at
        else:
            mask = (brightness > start_at) & (brightness <= end_at)
        span = end_at - start_at
        mix = np.clip((brightness - start_at) / span, 0.0, 1.0)
        for channel in range(3):
            channel_value = start_rgb[channel] + (end_rgb[channel] - start_rgb[channel]) * mix
            result[..., channel] = np.where(mask, channel_value, result[..., channel])
    return result


def build_ring(source: Path) -> Image.Image:
    cloud_texture = load_luminance(source.joinpath(*CLOUD_TEXTURE))
    smoke_texture = load_luminance(source.joinpath(*SMOKE_TEXTURE))
    bands_texture = load_luminance(source.joinpath(*BANDS_TEXTURE))
    snow_texture = load_alpha(source.joinpath(*SNOWFLAKE_TEXTURE))

    coords = np.arange(SIZE, dtype=np.float32) + 0.5
    px, py = np.meshgrid(coords, coords)
    centre = SIZE / 2
    x = (px - centre) / OUTER_PIXELS
    y = (py - centre) / OUTER_PIXELS
    radius = np.sqrt(x * x + y * y)
    angle = np.arctan2(y, x)
    # Texture coordinates run over the whole image (outer edge = 1 unit).
    nx = x * VISIBLE_EDGE
    ny = y * VISIBLE_EDGE

    cloud = sample_wrap(cloud_texture, nx * 1.15 + 0.13, ny * 1.15 + 0.37)
    smoke = sample_wrap(smoke_texture, nx * 1.95 + 0.41, ny * 1.95 + 0.17)
    billow = sample_wrap(cloud_texture, nx * 0.62 + 0.71, ny * 0.62 + 0.09)
    # Wavy streaks that follow the ring, bent by the cloud noise.
    band_u = angle / (math.pi * 2) * 5.0 + 0.42 * np.sin(radius * 11.0 + cloud * 5.0)
    band_v = radius * 3.4 + smoke * 1.3
    streaks = sample_wrap(bands_texture, band_u, band_v)
    streaks = np.clip((streaks - 0.38) / 0.52, 0.0, 1.0)

    wisps = np.clip((0.40 * billow + 0.45 * cloud + 0.30 * smoke - 0.30) / 0.45, 0.0, 1.0)

    # Radial shape: soft inner fade, dense body, bright crest at the outer rim,
    # then a short soft outer falloff.
    inner_fade = smoothstep(0.48, 0.92, radius) ** 1.25
    outer_fade = 1.0 - smoothstep(0.968, 1.012, radius)
    crest = np.exp(-(((radius - 0.935) / 0.038) ** 2)) * outer_fade

    body = inner_fade * outer_fade * (0.26 + 0.56 * wisps ** 1.1 + 0.30 * streaks * wisps)
    alpha = np.clip(body + 0.30 * crest * (0.55 + 0.45 * streaks) + 0.10 * crest * wisps, 0.0, 0.94)
    alpha *= 1.0 - smoothstep(1.012, 1.045, radius)

    brightness = np.clip(
        0.22 + 0.50 * wisps + 0.38 * streaks * wisps + 0.42 * crest + 0.26 * smoothstep(0.80, 0.98, radius),
        0.0, 1.0,
    )
    rgb = ramp(brightness)

    ring_pixels = np.empty((SIZE, SIZE, 4), dtype=np.uint8)
    ring_pixels[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    ring_pixels[..., 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    ring = Image.fromarray(ring_pixels, "RGBA")

    # Sparkles from the HD snowflake atlas: 4 rows x 2 columns of 128px cells.
    rng = np.random.default_rng(SPARKLE_SEED)
    cell_size = snow_texture.shape[0] // 4  # 128
    sparkles = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    for index in range(230):
        if index % 5 == 0:
            sparkle_radius = rng.uniform(1.01, 1.06)
        elif index % 5 == 1:
            sparkle_radius = rng.uniform(0.60, 0.74)
        else:
            sparkle_radius = rng.uniform(0.70, 1.0)
        theta = rng.uniform(0.0, math.pi * 2)
        sx = centre + math.cos(theta) * sparkle_radius * OUTER_PIXELS
        sy = centre + math.sin(theta) * sparkle_radius * OUTER_PIXELS
        if sparkle_radius > 1.0:
            size = rng.uniform(4.0, 9.0)
        else:
            size = rng.uniform(5.0, 15.0)
        if size > 11.0:
            cell_col = 0
        else:
            cell_col = int(rng.integers(0, 2))
        cell_row = int(rng.integers(0, 4))
        cell_alpha = snow_texture[
            cell_row * cell_size:(cell_row + 1) * cell_size,
            cell_col * cell_size:(cell_col + 1) * cell_size,
        ]
        cell_image = Image.fromarray((cell_alpha * 255.0).astype(np.uint8), "L")
        draw_size = max(2, int(round(size)))
        cell_image = cell_image.resize((draw_size, draw_size), Image.Resampling.LANCZOS)
        cell_alpha_resized = np.asarray(cell_image, dtype=np.float32) / 255.0
        strength = rng.uniform(0.55, 1.0)
        if rng.random() < 0.5:
            tint = (232, 246, 255)
        else:
            tint = (255, 255, 255)
        sprite_pixels = np.empty((draw_size, draw_size, 4), dtype=np.uint8)
        sprite_pixels[..., 0] = tint[0]
        sprite_pixels[..., 1] = tint[1]
        sprite_pixels[..., 2] = tint[2]
        sprite_pixels[..., 3] = np.clip(cell_alpha_resized * strength * 255.0, 0, 255).astype(np.uint8)
        sprite = Image.fromarray(sprite_pixels, "RGBA")
        sparkles.alpha_composite(
            sprite,
            (int(round(sx - draw_size / 2)), int(round(sy - draw_size / 2))),
        )

    ring.alpha_composite(sparkles)
    ring = ring.filter(ImageFilter.GaussianBlur(0.35))

    # Soft bloom behind the wave, built from the ring's own light.
    bloom = ring.filter(ImageFilter.GaussianBlur(11))
    bloom_pixels = np.asarray(bloom, dtype=np.float32).copy()
    bloom_pixels[..., 3] *= 0.55
    bloom = Image.fromarray(np.clip(bloom_pixels, 0, 255).astype(np.uint8), "RGBA")
    bloom.alpha_composite(ring)
    return bloom


def write_metadata(path: str, size: int, duration: float) -> None:
    lines = [
        "/* Generated by tools/import_d2r_frost_nova.py. Do not edit by hand. */",
        "",
        "export interface FrostNovaArt {",
        "  path: string;",
        "  size: number;",
        "  duration: number;",
        "}",
        "",
        "export const FROST_NOVA_ART: FrostNovaArt = {",
        f'  path: "{path}",',
        f"  size: {size},",
        f"  duration: {duration},",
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

    ring = build_ring(source)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    ring.save(OUTPUT, "PNG", optimize=True)
    duration = FRAME_COUNT / FRAME_RATE
    write_metadata("assets/d2survivors/effects/frost-nova-ring.png", SIZE, duration)
    print(f"frost-nova HD wave ring  {SIZE}x{SIZE}  {OUTPUT.stat().st_size:,} bytes")
    print(f"wrote {OUTPUT.relative_to(PROJECT_ROOT)}")
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
