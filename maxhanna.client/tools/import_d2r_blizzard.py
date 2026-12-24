"""Bake Blizzard's falling ice columns and ground bursts from the HD D2R art.

Diablo II: Resurrected draws Blizzard from the HD particle systems named by
`hd/missiles/blizzard.json`, `icestormfallvar_01..04.json` and
`icestormimpactvar_01..02.json`.  Those systems have no cel sheets: they build
tall snowy columns and blue ice bursts from the VFX textures below.

The old runtime spikes came from low-resolution DCC cels.  This tool replaces
them with frames baked from the same HD textures the particle files name:

    mask/T_FX_FlatBottomGradientWide         column silhouette
    noise/T_FX_cloud_noise_03                churning cloud body
    noise/T_FX_billowy_cloud_noise_gray      billowing snow cloud
    volumetric/T_FX_puffy_smoke_plate        puffed snow clumps
    volumetric/T_FX_vol_smoke_wispy_atlas_4x4  torn wisps along the edges
    mask/T_FX_Generic_Smoke_Mask_01          round snow puffs
    mask/T_FX_soft_glowcard                  bright snowflake glows
    debris/T_FX_debris_basic                 ice chunks
    particulate/T_FX_snowflake_atlas_4x2_alphachannel  snow crystals
    mask/T_FX_ray_ring_mask_02               impact rays
    mask/T_FX_CircleMask_01                  ground ice patch
    mask/T_FX_Flash_Center                   impact flash
    volumetric/T_FX_Vol_ChunkyCloud_Atlas_2x2  impact snow clouds
    geo/T_FX_Geo_Ice                         ice surface detail

It refreshes the runtime art ids already used by Blizzard:

    missiles/d2-icestormfallvar01..04   8 falling-column frames each
    missiles/d2-icestormimpactvar01..03 8 impact-burst frames each
    missiles/manifest.json
    src/app/d2survivors/d2-missile-assets.generated.ts

Usage:
    python tools/import_d2r_blizzard.py
    python tools/import_d2r_blizzard.py --source "C:/path/to/d2r extract/data"
    python tools/import_d2r_blizzard.py --preview C:/temp/blizzard-preview.jpg
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from d2r_vfx_bake import DEFAULT_SOURCE, publish
from import_d2r_holy_shield import decode_texture
from import_d2r_missiles import ASSET_ROOT, write_generated_ts

PROJECT_ROOT = Path(__file__).resolve().parents[1]
TEXTURE_ROOT = ("hd", "vfx", "textures")
FALL_IDS = [
    "d2-icestormfallvar01",
    "d2-icestormfallvar02",
    "d2-icestormfallvar03",
    "d2-icestormfallvar04",
]
IMPACT_IDS = [
    "d2-icestormimpactvar01",
    "d2-icestormimpactvar02",
    "d2-icestormimpactvar03",
]
FRAME_COUNT = 8
FRAME_DURATION_MS = 60
FALL_WIDTH = 128
FALL_HEIGHT = 448
IMPACT_SIZE = 128
RUNTIME_SOURCE = "d2r extract hd blizzard icestorm particles"

TEXTURES = {
    "column": ("mask", "T_FX_FlatBottomGradientWide.texture"),
    "cloud": ("noise", "T_FX_cloud_noise_03.texture"),
    "billow": ("noise", "T_FX_billowy_cloud_noise_gray.texture"),
    "puffy": ("volumetric", "T_FX_puffy_smoke_plate.texture"),
    "wispy": ("volumetric", "T_FX_vol_smoke_wispy_atlas_4x4.texture"),
    "smoke": ("mask", "T_FX_Generic_Smoke_Mask_01.texture"),
    "glow": ("mask", "T_FX_soft_glowcard.texture"),
    "debris": ("debris", "T_FX_debris_basic.texture"),
    "snow": ("particulate", "T_FX_snowflake_atlas_4x2_alphachannel.texture"),
    "rays": ("mask", "T_FX_ray_ring_mask_02.texture"),
    "circle": ("mask", "T_FX_CircleMask_01.texture"),
    "flash": ("mask", "T_FX_Flash_Center.texture"),
    "chunks": ("volumetric", "T_FX_Vol_ChunkyCloud_Atlas_2x2.texture"),
    "geo": ("geo", "T_FX_Geo_Ice.texture"),
}


def load_mask(source: Path, key: str) -> np.ndarray:
    image = decode_texture(source.joinpath(*TEXTURE_ROOT, *TEXTURES[key])).convert("RGBA")
    pixels = np.asarray(image, dtype=np.float32) / 255.0
    return np.clip(pixels[..., :3].max(axis=-1), 0.0, 1.0)


def load_alpha(source: Path, key: str) -> np.ndarray:
    image = decode_texture(source.joinpath(*TEXTURE_ROOT, *TEXTURES[key])).convert("RGBA")
    return np.asarray(image, dtype=np.float32)[..., 3] / 255.0


def unit(array: np.ndarray) -> np.ndarray:
    low = float(array.min())
    high = float(array.max())
    return np.clip((array - low) / max(1e-6, high - low), 0.0, 1.0)


def sample_wrap(texture: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    height, width = texture.shape
    x = np.mod(u, 1.0) * width
    y = np.mod(v, 1.0) * height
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


def sample_clamp(texture: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    height, width = texture.shape
    x = np.clip(u, 0.0, 1.0) * (width - 1)
    y = np.clip(v, 0.0, 1.0) * (height - 1)
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    x1 = np.minimum(x0 + 1, width - 1)
    y1 = np.minimum(y0 + 1, height - 1)
    fx = x - x0
    fy = y - y0
    top = texture[y0, x0] * (1 - fx) + texture[y0, x1] * fx
    bottom = texture[y1, x0] * (1 - fx) + texture[y1, x1] * fx
    return top * (1 - fy) + bottom * fy


def smoothstep(edge0: float, edge1: float, value: np.ndarray) -> np.ndarray:
    t = np.clip((value - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def frost_ramp(brightness: np.ndarray) -> np.ndarray:
    stops = (
        (0.0, (28, 86, 196)),
        (0.32, (68, 146, 232)),
        (0.62, (140, 205, 250)),
        (0.84, (210, 238, 255)),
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
        mix = np.clip((brightness - start_at) / (end_at - start_at), 0.0, 1.0)
        for channel in range(3):
            value = start_rgb[channel] + (end_rgb[channel] - start_rgb[channel]) * mix
            result[..., channel] = np.where(mask, value, result[..., channel])
    return result


def atlas_cell(texture: np.ndarray, columns: int, rows: int, cell: int) -> np.ndarray:
    column = cell % columns
    row = (cell // columns) % rows
    height, width = texture.shape
    x0 = int(round(column * width / columns))
    x1 = int(round((column + 1) * width / columns))
    y0 = int(round(row * height / rows))
    y1 = int(round((row + 1) * height / rows))
    return texture[y0:y1, x0:x1]


def sprite_patch(mask: np.ndarray, size: int, rgb: tuple[int, int, int], alpha: float) -> Image.Image:
    image = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8), "L")
    image = image.resize((max(1, size), max(1, size)), Image.Resampling.LANCZOS)
    values = np.asarray(image, dtype=np.float32) / 255.0
    pixels = np.zeros((values.shape[0], values.shape[1], 4), dtype=np.uint8)
    for channel in range(3):
        pixels[..., channel] = np.clip(rgb[channel], 0, 255).astype(np.uint8)
    pixels[..., 3] = np.clip(values * alpha * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(pixels, "RGBA")


def rotated_patch(mask: np.ndarray, size: int, rgb: tuple[int, int, int], alpha: float, angle: float) -> Image.Image:
    patch = sprite_patch(mask, size, rgb, alpha)
    return patch.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)


def composite(canvas: Image.Image, patch: Image.Image, cx: float, cy: float) -> None:
    x = int(round(cx - patch.width / 2))
    y = int(round(cy - patch.height / 2))
    canvas.alpha_composite(patch, (x, y))


def snow_cells(snow: np.ndarray) -> list[np.ndarray]:
    return [atlas_cell(snow, 2, 4, cell) for cell in range(8)]


def debris_cells(debris: np.ndarray) -> list[np.ndarray]:
    return [atlas_cell(debris, 2, 2, cell) for cell in range(4)]


def chunk_cells(chunks: np.ndarray) -> list[np.ndarray]:
    return [atlas_cell(chunks, 2, 2, cell) for cell in range(4)]


def bake_fall_frame(
    textures: dict[str, np.ndarray],
    flakes: list[np.ndarray],
    shards: list[np.ndarray],
    clouds: list[np.ndarray],
    variant: int,
    frame: int,
) -> Image.Image:
    phase = frame / FRAME_COUNT
    seed = variant * 1.371 + 0.29
    width, height = FALL_WIDTH, FALL_HEIGHT
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    x = (xx + 0.5 - width / 2) / (width / 2)
    v = (height - 1 - yy) / (height - 1)  # 0 at ground impact, 1 at sky tail

    centre = 0.11 * np.sin(v * 2.4 + seed + phase * 0.7) * (0.25 + 0.75 * v)
    u = x - centre
    cloud = sample_wrap(textures["cloud"], u * 0.85 + 0.17 + phase * 0.10 + seed, v * 2.5 - phase * 0.24)
    billow = sample_wrap(textures["billow"], u * 1.35 + 0.43 - phase * 0.08, v * 3.8 + phase * 0.18 + seed)
    puffy = sample_wrap(textures["puffy"], u * 1.05 + 0.29 + phase * 0.06, v * 3.1 - phase * 0.20 + seed)
    wisp = sample_wrap(textures["wispy"], u * 0.92 + 0.11 + phase * 0.13, v * 2.35 + phase * 0.15 + seed * 0.4)
    smoke = sample_wrap(textures["smoke"], u * 1.5 + phase * 0.09, v * 3.6 - phase * 0.17)

    # The edges are torn by the cloud noise instead of being a straight cone.
    half = 0.56 + 0.10 * np.sin(v * math.pi + seed * 1.7) - 0.15 * v
    ragged = u + (cloud - 0.5) * 0.32 + (puffy - 0.5) * 0.24
    lateral = 1.0 - smoothstep(0.42, 1.03, np.abs(ragged) / half)
    column_u = u / (2.0 * half * 0.86) + 0.5
    column = sample_clamp(textures["column"], column_u, 1.0 - v)
    cloud_shape = np.clip((0.48 * cloud + 0.42 * billow + 0.34 * puffy + 0.28 * wisp - 0.26) / 0.52, 0.0, 1.0)
    shape = lateral * (0.18 + 0.82 * column * (0.42 + 0.58 * cloud_shape))

    body = 0.32 + 0.58 * cloud_shape + 0.18 * smoke + 0.14 * puffy
    density = shape * body
    base_boost = np.exp(-(((v - 0.04) / 0.18) ** 2) - (u / 0.42) ** 2 * 1.2)
    density = np.clip(density * 0.98 + base_boost * 0.24, 0.0, 0.84)
    density *= 1.0 - smoothstep(0.88, 1.0, v)
    density[density < 0.03] = 0.0

    brightness = np.clip(0.10 + 0.64 * density + 0.16 * base_boost + 0.20 * cloud * billow, 0.0, 1.0)
    rgb = frost_ramp(brightness)
    alpha = np.clip((density - 0.02) * 1.18, 0.0, 0.88) ** 0.95
    pixels = np.dstack([rgb, alpha * 255.0]).astype(np.uint8)
    canvas = Image.fromarray(pixels, "RGBA")

    rng = np.random.default_rng(4100 + variant * 97)
    glow = textures["glow"]
    # Big billowing snow clouds packed inside the column, from the HD chunky
    # cloud atlas.  These give the HD columns their fluffy, torn silhouette.
    for index in range(28):
        base_v = rng.uniform(0.01, 0.96)
        vv = (base_v + phase * rng.uniform(0.06, 0.14)) % 1.0
        cx = float(0.11 * math.sin(vv * 2.4 + seed + phase * 0.7) * (0.25 + 0.75 * vv))
        hh = 0.56 + 0.10 * math.sin(vv * math.pi + seed * 1.7) - 0.15 * vv
        uu = cx + rng.uniform(-0.95, 0.95) * hh
        cell = clouds[(variant * 3 + index + frame // 3) % len(clouds)]
        size = int(round(rng.uniform(20, 42) * (1.0 - 0.22 * vv)))
        strength = rng.uniform(0.50, 0.86) * (0.6 + 0.4 * math.sin(phase * math.pi * 2 + index) ** 2)
        tint = (170, 220, 255) if index % 3 else (236, 248, 255)
        px = width / 2 + uu * (width / 2)
        py = (1.0 - vv) * (height - 1)
        composite(canvas, sprite_patch(cell, size, tint, strength), px, py)

    # Falling snow clusters: bright HD snow clumps inside and along the column.
    for index in range(24):
        base_v = rng.uniform(0.02, 0.96)
        vv = (base_v + phase * rng.uniform(0.07, 0.16)) % 1.0
        cx = float(0.11 * math.sin(vv * 2.4 + seed + phase * 0.7) * (0.25 + 0.75 * vv))
        hh = 0.56 + 0.10 * math.sin(vv * math.pi + seed * 1.7) - 0.15 * vv
        uu = cx + rng.uniform(-0.98, 0.98) * hh
        size = int(round(rng.uniform(9, 23) * (1.0 - 0.20 * vv)))
        strength = rng.uniform(0.60, 1.0) * (0.50 + 0.50 * math.sin(phase * math.pi * 2 + index) ** 2)
        tint = (246, 253, 255) if index % 3 else (170, 224, 255)
        px = width / 2 + uu * (width / 2)
        py = (1.0 - vv) * (height - 1)
        composite(canvas, sprite_patch(glow, size, tint, strength * 0.88), px, py)

    # Bright snow crystals from the HD snowflake atlas.
    for index in range(18):
        base_v = rng.uniform(0.04, 0.98)
        vv = (base_v + phase * rng.uniform(0.08, 0.19)) % 1.0
        cx = float(0.11 * math.sin(vv * 2.4 + seed + phase * 0.7) * (0.25 + 0.75 * vv))
        hh = 0.56 + 0.10 * math.sin(vv * math.pi + seed * 1.7) - 0.15 * vv
        uu = cx + rng.uniform(-1.18, 1.18) * hh
        cell = flakes[(variant * 3 + index + frame // 2) % len(flakes)]
        size = int(round(rng.uniform(9, 20)))
        twinkle = 0.45 + 0.55 * math.sin(phase * math.pi * 2 + index * 1.7) ** 2
        tint = (255, 255, 255) if index % 2 else (184, 232, 255)
        px = width / 2 + uu * (width / 2)
        py = (1.0 - vv) * (height - 1)
        composite(canvas, sprite_patch(cell, size, tint, (0.55 + 0.45 * twinkle) * 0.85), px, py)

    # Ice chunks torn out of the falling column, from the HD debris sheet.
    for index in range(14):
        base_v = rng.uniform(0.02, 0.88)
        vv = (base_v + phase * rng.uniform(0.06, 0.14)) % 1.0
        cx = float(0.11 * math.sin(vv * 2.4 + seed + phase * 0.7) * (0.25 + 0.75 * vv))
        hh = 0.56 + 0.10 * math.sin(vv * math.pi + seed * 1.7) - 0.15 * vv
        uu = cx + rng.uniform(-1.02, 1.02) * hh
        cell = shards[(variant * 2 + index) % len(shards)]
        size = int(round(rng.uniform(7, 16)))
        angle = rng.uniform(-55, 55) + phase * rng.uniform(-70, 70)
        tint = (210, 238, 255) if index % 3 else (154, 216, 255)
        px = width / 2 + uu * (width / 2)
        py = (1.0 - vv) * (height - 1)
        composite(canvas, rotated_patch(cell, size, tint, 0.90, angle), px, py)

    # Detail from the ice surface texture breaks up the flat glow in the body.
    detail = sample_wrap(textures["geo"], u * 1.3 + phase * 0.04, v * 4.2 - phase * 0.12)
    detail_pixels = np.asarray(canvas, dtype=np.float32) / 255.0
    detail_pixels[..., :3] *= (0.86 + 0.24 * detail[..., None])
    return Image.fromarray(np.clip(detail_pixels * 255.0, 0, 255).astype(np.uint8), "RGBA")


def bake_impact_frame(
    textures: dict[str, np.ndarray],
    flakes: list[np.ndarray],
    shards: list[np.ndarray],
    clouds: list[np.ndarray],
    variant: int,
    frame: int,
) -> Image.Image:
    phase = frame / (FRAME_COUNT - 1)
    seed = variant * 2.113 + 0.57
    width = height = IMPACT_SIZE
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    cx0 = (width - 1) / 2
    ground = height * 0.82
    x = (xx - cx0) / (width / 2)
    y = (ground - yy) / (height / 2)  # upward from the ground

    spread = 0.55 + 0.65 * phase
    radius = np.sqrt((x / (0.72 * spread)) ** 2 + ((y - 0.05) / (0.52 * spread)) ** 2)
    radial = np.clip(1.0 - radius, 0.0, 1.0) ** 0.7
    ground_patch = np.clip(1.0 - np.sqrt((x / 0.88) ** 2 + ((yy - ground) / (height * 0.19)) ** 2), 0.0, 1.0) ** 0.8

    angle = np.arctan2(y, x)
    ray_u = 0.5 + np.cos(angle + phase * 0.7 + seed) * np.clip(radius * 1.05, 0.0, 1.0) * 0.5
    ray_v = 0.5 + np.sin(angle + phase * 0.7 + seed) * np.clip(radius * 1.05, 0.0, 1.0) * 0.5
    rays = sample_wrap(textures["rays"], ray_u, ray_v)
    rays *= radial * (1.0 - 0.45 * phase)

    cloud = sample_wrap(textures["billow"], x * 1.7 + 0.23 + phase * 0.22 + seed, y * 1.7 + 0.41 - phase * 0.15)
    chunks = sample_wrap(textures["chunks"], x * 1.6 + 0.31 - phase * 0.12, y * 1.6 + 0.17 + phase * 0.10)
    smoke = sample_wrap(textures["puffy"], x * 1.9 + 0.13 + phase * 0.10, y * 1.9 + 0.37 + seed)
    body = radial * (0.30 + 0.46 * cloud + 0.50 * chunks + 0.34 * smoke)
    frosted_ground = ground_patch * (0.35 + 0.45 * cloud + 0.25 * smoke)

    flash = sample_clamp(textures["flash"], 0.5 + x / (0.95 + 0.5 * phase), 0.5 - (y - 0.15) / (0.95 + 0.5 * phase))
    flash_strength = max(0.0, 1.0 - phase * 1.7)
    density = np.clip(body * 0.82 + frosted_ground * 0.56 + rays * 0.30 + flash * flash_strength * 0.58, 0.0, 0.86)
    density *= (1.0 - smoothstep(0.58, 1.0, phase) * 0.42)
    density[density < 0.04] = 0.0

    brightness = np.clip(0.12 + 0.64 * density + 0.36 * rays + 0.42 * flash * flash_strength, 0.0, 1.0)
    rgb = frost_ramp(brightness)
    alpha = np.clip((density - 0.02) * 1.32, 0.0, 0.92) ** 0.9 * (1.0 - 0.32 * phase)
    pixels = np.dstack([rgb, alpha * 255.0]).astype(np.uint8)
    canvas = Image.fromarray(pixels, "RGBA")

    rng = np.random.default_rng(7200 + variant * 113)
    glow = textures["glow"]
    # Snow burst: crystals and chunks fly outward and drop back to the ground.
    for index in range(30):
        angle2 = rng.uniform(0.0, math.pi * 2)
        speed = rng.uniform(0.35, 1.05)
        reach = speed * (0.15 + 0.85 * phase)
        px = cx0 + math.cos(angle2) * reach * width * 0.40
        py = ground - math.sin(angle2) * reach * height * 0.32 - math.sin(phase * math.pi) * rng.uniform(0, 16)
        if index % 4 == 0:
            cell = shards[(variant + index) % len(shards)]
            size = int(round(rng.uniform(6, 13) * (1.0 - 0.25 * phase)))
            composite(canvas, rotated_patch(cell, size, (208, 238, 255), (1.0 - phase) * 0.85, rng.uniform(0, 360)),
                      px, py)
        elif index % 4 == 1:
            cell = flakes[(variant * 2 + index + frame // 2) % len(flakes)]
            size = int(round(rng.uniform(7, 16) * (1.0 - 0.25 * phase)))
            composite(canvas, sprite_patch(cell, size, (240, 252, 255), (1.0 - phase * 0.8) * 0.88), px, py)
        else:
            cell = clouds[(variant + index) % len(clouds)]
            size = int(round(rng.uniform(10, 24) * (0.7 + 0.5 * phase)))
            composite(canvas, sprite_patch(cell, size, (150, 218, 255), (1.0 - phase) * 0.58), px, py)
    for index in range(12):
        angle2 = rng.uniform(-math.pi, 0.0)
        reach = rng.uniform(0.2, 0.85) * phase
        px = cx0 + math.cos(angle2) * reach * width * 0.35
        py = ground + math.sin(angle2) * reach * height * 0.14
        composite(canvas, sprite_patch(glow, int(rng.uniform(5, 11)), (190, 235, 255), (1.0 - phase) * 0.75), px, py)
    return canvas


def bake_all(source: Path) -> tuple[dict[str, list[Image.Image]], list[str]]:
    textures = {key: unit(load_mask(source, key)) for key in TEXTURES if key != "snow"}
    textures["snow"] = load_alpha(source, "snow")
    flakes = snow_cells(textures["snow"])
    shards = debris_cells(textures["debris"])
    clouds = chunk_cells(textures["chunks"])
    frames: dict[str, list[Image.Image]] = {}
    for variant, runtime_id in enumerate(FALL_IDS):
        frames[runtime_id] = [
            bake_fall_frame(textures, flakes, shards, clouds, variant, frame)
            for frame in range(FRAME_COUNT)
        ]
    for variant, runtime_id in enumerate(IMPACT_IDS):
        frames[runtime_id] = [
            bake_impact_frame(textures, flakes, shards, clouds, variant, frame)
            for frame in range(FRAME_COUNT)
        ]
    textures_used = [f"{folder}/{name}" for folder, name in TEXTURES.values()]
    return frames, textures_used


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    parser.add_argument("--preview", type=Path, default=None, help="also write a contact sheet here")
    args = parser.parse_args(argv)

    frames, textures_used = bake_all(args.source)
    manifest_path = ASSET_ROOT / "manifest.json"
    for runtime_id, strip in frames.items():
        publish(
            strip,
            runtime_id,
            source=RUNTIME_SOURCE,
            texture_set=textures_used,
            frame_duration_ms=FRAME_DURATION_MS,
        )

    if args.preview is not None:
        cell = 240
        columns = 4
        rows = len(frames)
        sheet = Image.new("RGBA", (columns * cell, rows * cell), (24, 29, 38, 255))
        draw = ImageDraw.Draw(sheet)
        for row, (runtime_id, strip) in enumerate(frames.items()):
            for column, frame in enumerate(strip):
                scaled = frame.copy()
                scaled.thumbnail((cell - 8, cell - 8), Image.Resampling.LANCZOS)
                x = column * cell + (cell - scaled.width) // 2
                y = row * cell + (cell - scaled.height) // 2
                sheet.alpha_composite(scaled, (x, y))
            draw.text((row * 0 + 6, row * cell + 4), runtime_id, fill=(225, 238, 255, 255))
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        sheet.convert("RGB").save(args.preview, "JPEG", quality=90)
        print(f"preview: {args.preview}")

    # publish refreshed each manifest entry; make sure the generated table
    # reflects every refreshed id in one pass.
    import json
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    write_generated_ts(manifest)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
