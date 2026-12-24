"""Bake a complete Frost Nova sprite sheet from the HD D2R VFX textures.

Diablo II: Resurrected draws Frost Nova from the HD particle system
`hd/vfx/particles/missiles/frost_nova/fx_ice_frost_nova.particles`.  That
system has no 2D cel sheet: it combines the HD cloud/smoke noise, the wavy
fluid-band noise, the trail and sharp falloff masks, the blue lightning gradient
and the snowflake sprite atlas into a ring of cold mist.

This importer samples those same HD textures for every frame of the sheet.  The
sheet has ten frames of the ring churning and sparkling in place.  The runtime
selects a frame and scales the ring from the caster out to the field radius, so
the frost wave moves outward and changes shape as it goes.

The texture set comes from the HD particle file:

  * `T_FX_cloud_noise_03.texture`                 soft cloud billows
  * `T_FX_smokey_02.texture`                      fine smoke wisps
  * `T_FX_Noise_FluidBands_Spikey_02.texture`      wavy frosted streaks
  * `T_FX_snowflake_atlas_4x2_alphachannel.texture` sparkle crystals
  * `T_FX_trailgradient_mask_02.texture`           soft ring fade mask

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
TRAIL_MASK_TEXTURE = TEXTURE_ROOT + ("mask", "T_FX_trailgradient_mask_02.texture")

FRAME_COUNT = 10
FRAME_RATE = 25
SIZE = 512
# Fraction of the image half-size where the visible wave edge sits.  The
# runtime divides by the same value (FROST_NOVA_VISIBLE_EDGE) so the edge lands
# exactly on the field radius.
VISIBLE_EDGE = 0.97
OUTER_PIXELS = (SIZE / 2) * VISIBLE_EDGE

SPARKLE_COUNT = 170
SPARKLE_SEED = 20261222
SPARKLE_CELLS = 128


def load_luminance(path: Path) -> np.ndarray:
    image = decode_texture(path).convert("RGBA")
    pixels = np.asarray(image, dtype=np.float32) / 255.0
    # Shape textures keep their mask in RGB; alpha is solid white.
    return pixels[..., :3].max(axis=-1)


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


def sparkle_specs() -> list[dict[str, float]]:
    rng = np.random.default_rng(SPARKLE_SEED)
    specs: list[dict[str, float]] = []
    for index in range(SPARKLE_COUNT):
        if index % 5 == 0:
            base_radius = rng.uniform(0.99, 1.06)
        elif index % 5 == 1:
            base_radius = rng.uniform(0.60, 0.74)
        else:
            base_radius = rng.uniform(0.70, 1.0)
        specs.append({
            "angle": rng.uniform(0.0, math.pi * 2),
            "radius": base_radius,
            "outward": rng.uniform(0.04, 0.12),
            "spin": rng.uniform(-0.10, 0.10),
            "size": rng.uniform(4.0, 15.0),
            "row": float(int(rng.integers(0, 4))),
            "col": float(int(rng.integers(0, 2))),
            "strength": rng.uniform(0.50, 1.0),
            "twinkle": rng.uniform(0.0, math.pi * 2),
            "frequency": rng.uniform(0.7, 1.9),
            "tint": 0.0 if rng.random() < 0.5 else 1.0,
        })
    return specs


def build_frames(source: Path) -> list[Image.Image]:
    cloud_texture = load_luminance(source.joinpath(*CLOUD_TEXTURE))
    smoke_texture = load_luminance(source.joinpath(*SMOKE_TEXTURE))
    bands_texture = load_luminance(source.joinpath(*BANDS_TEXTURE))
    snow_texture = load_alpha(source.joinpath(*SNOWFLAKE_TEXTURE))
    trail = load_luminance(source.joinpath(*TRAIL_MASK_TEXTURE))

    coords = np.arange(SIZE, dtype=np.float32) + 0.5
    px, py = np.meshgrid(coords, coords)
    centre = SIZE / 2
    x = (px - centre) / OUTER_PIXELS
    y = (py - centre) / OUTER_PIXELS
    radius = np.sqrt(x * x + y * y)
    angle = np.arctan2(y, x)

    specks = sparkle_specs()
    frames: list[Image.Image] = []
    for frame_index in range(FRAME_COUNT):
        phase = frame_index / FRAME_COUNT
        cycle = phase * math.pi * 2

        nx = x * VISIBLE_EDGE
        ny = y * VISIBLE_EDGE

        # Each layer drifts at its own speed, so the frost wave churns without
        # changing its overall ring footprint.
        cloud = sample_wrap(cloud_texture, nx * 1.15 + 0.13 + phase * 0.10, ny * 1.15 + 0.37 - phase * 0.06)
        smoke = sample_wrap(smoke_texture, nx * 1.95 + 0.41 - phase * 0.16, ny * 1.95 + 0.17 + phase * 0.09)
        billow = sample_wrap(cloud_texture, nx * 0.62 + 0.71 + phase * 0.07, ny * 0.62 + 0.09 + phase * 0.05)

        band_u = angle / (math.pi * 2) * 5.0 + 0.42 * np.sin(radius * 11.0 + cloud * 5.0 + cycle)
        band_u += phase * 0.55
        band_v = radius * 3.4 + smoke * 1.3 - phase * 0.8
        streaks = sample_wrap(bands_texture, band_u, band_v)
        streaks = np.clip((streaks - 0.36) / 0.52, 0.0, 1.0)

        wisps = np.clip((0.40 * billow + 0.45 * cloud + 0.30 * smoke - 0.28) / 0.45, 0.0, 1.0)

        inner_fade = smoothstep(0.46 - phase * 0.02, 0.92, radius) ** 1.25
        outer_fade = 1.0 - smoothstep(0.968, 1.012, radius)
        crest_center = 0.935 - phase * 0.018
        crest = np.exp(-(((radius - crest_center) / 0.038) ** 2)) * outer_fade
        trail_shape = sample_wrap(trail, np.full_like(x, 0.5 + 0.15 * math.sin(cycle)), np.clip(1.0 - radius, 0.0, 1.0))

        body = inner_fade * outer_fade * (0.25 + 0.56 * wisps ** 1.1 + 0.32 * streaks * wisps)
        body *= 0.90 + 0.10 * trail_shape
        alpha = np.clip(body + 0.32 * crest * (0.55 + 0.45 * streaks) + 0.10 * crest * wisps, 0.0, 0.94)
        alpha *= 1.0 - smoothstep(1.012, 1.045, radius)
        # The ring starts bright and thins slightly as the wave breaks up.
        alpha *= 1.0 - 0.16 * phase

        brightness = np.clip(
            0.22 + 0.50 * wisps + 0.38 * streaks * wisps + 0.42 * crest
            + 0.26 * smoothstep(0.80, 0.98, radius),
            0.0, 1.0,
        )
        rgb = ramp(brightness)

        ring_pixels = np.empty((SIZE, SIZE, 4), dtype=np.uint8)
        ring_pixels[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
        ring_pixels[..., 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
        ring = Image.fromarray(ring_pixels, "RGBA")

        # Sparkles from the HD snowflake atlas: 4 rows x 2 columns of 128px cells.
        sparkles = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        for speck in specks:
            theta = speck["angle"] + phase * speck["spin"] * math.pi * 2
            sparkle_radius = speck["radius"] * (0.94 + phase * speck["outward"] * 4.0)
            theta += 0.04 * math.sin(cycle * speck["frequency"] + speck["twinkle"])
            sx = centre + math.cos(theta) * sparkle_radius * OUTER_PIXELS
            sy = centre + math.sin(theta) * sparkle_radius * OUTER_PIXELS
            if sparkle_radius < 0.5 or sparkle_radius > 1.08:
                continue
            twinkle = 0.55 + 0.45 * abs(math.sin(cycle * speck["frequency"] + speck["twinkle"]))
            size = speck["size"] * (0.75 + 0.25 * twinkle)
            draw_size = max(2, int(round(size)))
            row = int(speck["row"])
            col = int(speck["col"])
            cell = snow_texture[
                row * SPARKLE_CELLS:(row + 1) * SPARKLE_CELLS,
                col * SPARKLE_CELLS:(col + 1) * SPARKLE_CELLS,
            ]
            cell_image = Image.fromarray((cell * 255.0).astype(np.uint8), "L")
            cell_image = cell_image.resize((draw_size, draw_size), Image.Resampling.LANCZOS)
            cell_alpha = np.asarray(cell_image, dtype=np.float32) / 255.0
            tint = (232, 246, 255) if speck["tint"] == 0.0 else (255, 255, 255)
            sprite_pixels = np.empty((draw_size, draw_size, 4), dtype=np.uint8)
            sprite_pixels[..., 0] = tint[0]
            sprite_pixels[..., 1] = tint[1]
            sprite_pixels[..., 2] = tint[2]
            sprite_pixels[..., 3] = np.clip(
                cell_alpha * speck["strength"] * twinkle * 255.0, 0, 255
            ).astype(np.uint8)
            sparkles.alpha_composite(
                Image.fromarray(sprite_pixels, "RGBA"),
                (int(round(sx - draw_size / 2)), int(round(sy - draw_size / 2))),
            )

        ring.alpha_composite(sparkles)
        ring = ring.filter(ImageFilter.GaussianBlur(0.25))

        # Soft bloom behind the wave, built from the ring's own light.
        bloom = ring.filter(ImageFilter.GaussianBlur(8))
        bloom_pixels = np.asarray(bloom, dtype=np.float32).copy()
        bloom_pixels[..., 3] *= 0.50
        bloom = Image.fromarray(np.clip(bloom_pixels, 0, 255).astype(np.uint8), "RGBA")
        bloom.alpha_composite(ring)
        frames.append(bloom)
    return frames


def write_metadata(path: str, cell: int, frames: int, frame_rate: int, duration: float) -> None:
    lines = [
        "/* Generated by tools/import_d2r_frost_nova.py. Do not edit by hand. */",
        "",
        "export interface FrostNovaArt {",
        "  path: string;",
        "  cell: number;",
        "  frames: number;",
        "  frameRate: number;",
        "  duration: number;",
        "}",
        "",
        "export const FROST_NOVA_ART: FrostNovaArt = {",
        f'  path: "{path}",',
        f"  cell: {cell},",
        f"  frames: {frames},",
        f"  frameRate: {frame_rate},",
        f"  duration: {duration:g},",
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

    frames = build_frames(source)
    sheet = Image.new("RGBA", (SIZE * len(frames), SIZE), (0, 0, 0, 0))
    for index, frame in enumerate(frames):
        sheet.alpha_composite(frame, (index * SIZE, 0))
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUTPUT, "PNG", optimize=True)
    duration = len(frames) / FRAME_RATE
    write_metadata("assets/d2survivors/effects/frost-nova-ring.png", SIZE, len(frames), FRAME_RATE, duration)
    print(f"frost-nova HD wave sheet  {len(frames)} frames  {sheet.width}x{sheet.height}  {OUTPUT.stat().st_size:,} bytes")
    print(f"wrote {OUTPUT.relative_to(PROJECT_ROOT)}")
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
