"""Bake the Warlock's missing cast bursts from the D2R extract art.

Each skill's particle folder names the masks, noises and gradient ramps its HD
overlay draws.  A canvas cannot play the GPU particles, so these bakes paint
the bursts from the same extract textures at a few frames a second:

* ``hd/vfx/particles/missiles/engorge/vfx_demon_engorgeCast.particles``:
  blood fluid, plasma and smoke masks around the demon (Engorge).
* ``hd/vfx/particles/overlays/warlock/consume/vfx_consume.particles``:
  magic, plasma, fire plates and soft flame pulled into the demon (Consume).
* ``hd/vfx/particles/missiles/bladedance``: the astral blade's plasma wake
  and its impact burst (Blade Warp).
* ``hd/vfx/particles/overlays/warlock/hex_purge_explode``: the wobble wave,
  energy wave and cells of Hex Purge's eruption.

    missiles/d2-engorge/0000.webp ...            Engorge cast burst on the demon
    missiles/d2-consume-cast/0000.webp ...       Consume cast burst on the demon
    missiles/d2-bladewarp/0000.webp ...          hurled-blade plasma wake
    missiles/d2-bladewarp-impact/0000.webp ...   Blade Warp impact burst
    missiles/d2-hexpurge/0000.webp ...           Hex Purge eruption burst
    missiles/manifest.json
    src/app/d2survivors/d2-missile-assets.generated.ts

Usage:
    python tools/import_d2r_warlock_casts.py --source "D:/d2r extract/data"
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
    load_gray,
    load_ramp,
    publish,
    ramp_lookup,
    rotate,
)

ENGORGE_ID = "d2-engorge"
CONSUME_ID = "d2-consume-cast"
BLADE_WARP_ID = "d2-bladewarp"
BLADE_WARP_IMPACT_ID = "d2-bladewarp-impact"
HEX_PURGE_ID = "d2-hexpurge"

ENGORGE_SIZE = 128
ENGORGE_FRAMES = 16
CONSUME_SIZE = 128
CONSUME_FRAMES = 16
WARP_WIDTH = 96
WARP_HEIGHT = 60
WARP_FRAMES = 12
WARP_IMPACT_SIZE = 128
WARP_IMPACT_FRAMES = 12
HEX_PURGE_SIZE = 144
HEX_PURGE_FRAMES = 12

# The blood ramp the other Warlock blood bakes use.  The UnholyBolt ramp the
# Engorge particles name is nearly black, so the cast burst uses warm blood.
BLOOD_RAMP = (
    (0.00, (48, 6, 10)),
    (0.30, (128, 20, 24)),
    (0.55, (212, 46, 44)),
    (0.78, (255, 124, 96)),
    (1.00, (255, 228, 202)),
)

TEXTURES = {
    "eldritch": ("gradient", "FX_T_gradientMap_Eldritch_hexAll_01.texture"),
    "purge": ("gradient", "FX_T_gradientMap_Eldritch_Purge_01.texture"),
    "chaos": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
    "trailGradient": ("gradient", "T_FX_trail_gradient_03.texture"),
    "warpTrail": ("mask", "T_FX_trailgradient_fromleft_mask_03.texture"),
    "glowCard": ("mask", "T_FX_soft_glowcard.texture"),
    "glowDot": ("mask", "T_FX_Glow_Dot_01.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Caustic_mono.texture"),
    "plasmaRopey": ("noise", "T_FX_Noise_Plasma_Ropey_02.texture"),
    "swirl": ("noise", "holybolt_T_FX_noise_swirl_01.texture"),
    "cells": ("noise", "T_FX_Noise_Cells_01.texture"),
    "magic": ("noise", "T_FX_Noise_Generic_Magic_Tile_Mono.texture"),
    "blood": ("fluid", "T_FX_fluid_blood_tile_03_Mono.texture"),
    "bloodDrop": ("mask", "T_FX_guitarPick_01.texture"),
    "smoke": ("mask", "T_FX_Blurry_Smoke_Mask_01.texture"),
    "firePlate": ("pyro", "T_FX_fire_plate_med_02.texture"),
    "softFlame": ("mask", "T_FX_softFlame_mask_.texture"),
    "wobble": ("mask", "T_FX_WobbleWave.texture"),
    "energyWave": ("mask", "T_FX_EnergyWave.texture"),
    "cloudy": ("mask", "T_FX_CloudyGradient_Mask_01.texture"),
}


def ramp_from_stops(stops: tuple[tuple[float, tuple[int, int, int]], ...], count: int = 256) -> np.ndarray:
    positions = np.array([stop[0] for stop in stops], dtype=np.float64)
    colours = np.array([stop[1] for stop in stops], dtype=np.float64)
    values = np.linspace(0.0, 1.0, count)
    return np.stack([np.interp(values, positions, colours[:, channel]) for channel in range(3)], axis=1)


def radial(size: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    axis = (np.arange(size) + 0.5) / size * 2.0 - 1.0
    yy, xx = np.meshgrid(axis, axis, indexing="ij")
    return xx, yy, np.hypot(xx, yy), np.arctan2(yy, xx)


def tile_shift(array: np.ndarray, x: float, y: float) -> np.ndarray:
    return np.roll(np.roll(array, int(round(x)), axis=1), int(round(y)), axis=0)


def crop_centre(array: np.ndarray, height: int, width: int, offset_x: int = 0, offset_y: int = 0) -> np.ndarray:
    top = (array.shape[0] - height) // 2 + offset_y
    left = (array.shape[1] - width) // 2 + offset_x
    top = max(0, min(array.shape[0] - height, top))
    left = max(0, min(array.shape[1] - width, left))
    return array[top:top + height, left:left + width]


def to_image(colour: np.ndarray, alpha: np.ndarray) -> Image.Image:
    pixels = np.dstack([
        np.clip(colour, 0, 255),
        np.clip(alpha * 255.0, 0, 255),
    ]).astype(np.uint8)
    return Image.fromarray(pixels, "RGBA")


def bake_engorge(source: Path) -> list[Image.Image]:
    ramp = ramp_from_stops(BLOOD_RAMP)
    size = ENGORGE_SIZE
    xx, yy, r, angle = radial(size)
    blood = tile_shift(blur(load_gray(source, TEXTURES["blood"], (size, size)), 0.7), 0, 0)
    plasma = blur(load_gray(source, TEXTURES["plasma"], (size, size)), 1.0)
    smoke = blur(load_gray(source, TEXTURES["smoke"], (size, size)), 1.6)
    trail = load_gray(source, TEXTURES["trailGradient"], (size, size))
    drop = load_gray(source, TEXTURES["bloodDrop"], (48, 48))
    drop_rgb = np.array([[255.0, 96.0, 78.0]])
    drop_pixels = np.dstack([
        np.broadcast_to(drop_rgb, (48, 48, 3)),
        np.clip(drop * 1.35, 0, 1) * 255.0,
    ]).astype(np.uint8)
    drop_sprite = Image.fromarray(drop_pixels, "RGBA")

    frames: list[Image.Image] = []
    for index in range(ENGORGE_FRAMES):
        p = index / (ENGORGE_FRAMES - 1)
        envelope = min(1.0, p / 0.10) * (1.0 - np.clip((p - 0.45) / 0.55, 0.0, 1.0) ** 1.4)
        front = 0.16 + 0.74 * (1.0 - (1.0 - p) ** 2.2)
        ring = np.exp(-(((r - front) / 0.16) ** 2))
        core = np.exp(-((r / 0.36) ** 2))
        blood_frame = tile_shift(blood, size * 0.18 * p, size * 0.08 * p)
        plasma_frame = tile_shift(plasma, -size * 0.10 * p, size * 0.16 * p)
        trail_frame = rotate(trail, 24.0 * p)
        body = 0.45 + 0.85 * blood_frame * 0.8 + 0.55 * plasma_frame
        density = np.clip(
            (ring * 0.72 + core * (0.35 + 0.65 * (1.0 - p)) * 0.95)
            * body * (0.65 + 0.35 * trail_frame) * envelope,
            0.0, 1.0,
        )
        density = np.where(density < 0.015, 0.0, density)
        heat = np.clip(0.10 + 0.80 * density + 0.12 * smoke * (1.0 - p), 0.0, 1.0)
        colour = ramp_lookup(ramp, heat)
        alpha = np.clip(density * 1.35, 0.0, 1.0) ** 0.9
        canvas = to_image(colour, alpha)

        for shot in range(10):
            shot_angle = shot * 2.399 + 0.5
            reach = (0.20 + 0.74 * p * (0.72 + 0.28 * ((shot * 37) % 10) / 9.0)) * size * 0.5
            shot_x = size / 2 + math.cos(shot_angle) * reach
            shot_y = size / 2 + math.sin(shot_angle) * reach * 0.92 - 12.0 * p
            if shot_x < -12 or shot_y < -12 or shot_x > size + 12 or shot_y > size + 12:
                continue
            shot_size = max(6, int(round(size * (0.10 + 0.08 * p) * (0.8 + 0.2 * ((shot * 13) % 7) / 6.0))))
            sprite = drop_sprite.rotate(shot_angle * 57.3 + 90.0 + shot * 23.0,
                                        resample=Image.Resampling.BICUBIC).resize(
                (shot_size, shot_size), Image.Resampling.LANCZOS)
            shot_alpha = float(envelope * (0.92 - 0.05 * shot))
            if shot_alpha <= 0.02:
                continue
            channel = sprite.getchannel("A").point(lambda value, k=shot_alpha: int(value * k))
            sprite.putalpha(channel)
            canvas.alpha_composite(sprite, (int(shot_x - shot_size / 2), int(shot_y - shot_size / 2)))
        frames.append(canvas)
    return frames


def bake_consume_cast(source: Path) -> list[Image.Image]:
    ramp = load_ramp(source, TEXTURES["chaos"])
    size = CONSUME_SIZE
    xx, yy, r, angle = radial(size)
    magic = blur(load_gray(source, TEXTURES["magic"], (size, size)), 0.6)
    plasma = blur(load_gray(source, TEXTURES["plasmaRopey"], (size, size)), 1.0)
    fire = load_gray(source, TEXTURES["firePlate"], (size, size))
    soft = blur(load_gray(source, TEXTURES["softFlame"], (size, size)), 1.0)
    glow = load_gray(source, TEXTURES["glowDot"], (size // 4, size // 4))

    frames: list[Image.Image] = []
    for index in range(CONSUME_FRAMES):
        p = index / (CONSUME_FRAMES - 1)
        envelope = min(1.0, p / 0.08) * (1.0 - np.clip((p - 0.86) / 0.14, 0.0, 1.0))
        front = 0.94 * (1.0 - p) ** 1.35 + 0.07
        ring = np.exp(-(((r - front) / 0.14) ** 2))
        magic_frame = rotate(magic, p * 190.0)
        plasma_frame = rotate(plasma, -p * 150.0)
        fire_frame = np.roll(fire, int(size * 0.42 * p), axis=0)
        flash = 0.0
        if p >= 0.68:
            flash = math.sin(min(1.0, (p - 0.68) / 0.32) * math.pi) ** 0.8
        core = np.exp(-((r / 0.34) ** 2))
        swirl = ring * (0.58 + 0.62 * plasma_frame) * (0.48 + 0.62 * magic_frame)
        swirl *= 0.55 + 0.70 * fire_frame * soft
        swirl *= 1.0 - 0.45 * flash
        burst = core * (0.18 + 0.95 * flash) * (0.55 + 0.60 * plasma_frame)
        raw = np.clip((swirl + burst) * envelope, 0.0, 1.0)
        density = np.where(raw < 0.015, 0.0, raw)
        colour = ramp_lookup(ramp, 0.18 + 0.76 * density)
        alpha = np.clip(density * 1.35, 0.0, 1.0) ** 0.9
        canvas = to_image(colour, alpha)

        if flash > 0.02:
            glow_size = int(size * (0.16 + 0.10 * flash))
            glow_sprite = Image.fromarray(
                np.dstack([
                    np.broadcast_to(np.array([196.0, 150.0, 255.0]), (size // 4, size // 4, 3)),
                    np.clip(glow * 1.2, 0, 1) * 255.0,
                ]).astype(np.uint8), "RGBA",
            ).resize((glow_size, glow_size), Image.Resampling.LANCZOS)
            channel = glow_sprite.getchannel("A").point(lambda value, k=flash: int(value * k * 0.85))
            glow_sprite.putalpha(channel)
            canvas.alpha_composite(glow_sprite, (int(size / 2 - glow_size / 2), int(size / 2 - glow_size / 2)))
        frames.append(canvas)
    return frames


def bake_blade_warp_wake(source: Path) -> list[Image.Image]:
    """Eldritch plasma wake for Blade Warp's hurled weapon (no weapon baked in)."""
    ramp = load_ramp(source, TEXTURES["eldritch"])
    width, height = WARP_WIDTH, WARP_HEIGHT
    wide = (width * 2, height * 2)
    trail = np.asarray(
        Image.fromarray((load_gray(source, TEXTURES["warpTrail"], wide) * 255).astype(np.uint8))
        .transpose(Image.Transpose.FLIP_LEFT_RIGHT),
        dtype=np.float64,
    ) / 255.0
    trail = blur(trail, 1.4)
    plasma = blur(load_gray(source, TEXTURES["plasma"], wide), 1.0)
    swirl = blur(load_gray(source, TEXTURES["swirl"], wide), 0.8)
    glow = load_gray(source, TEXTURES["glowCard"], (64, 64))

    rows = np.linspace(0, height - 1, height)
    cols = np.linspace(0, width - 1, width)
    head_x = width * 0.56
    tail = np.clip(1.0 - np.maximum(0.0, head_x - cols) / (head_x * 1.04), 0, 1)
    tail = np.where(cols <= head_x, tail ** 1.15, 0.0)[None, :]
    band = np.exp(-(((rows - height / 2) / (height * 0.25)) ** 2))[:, None]
    wake_shape = tail * band
    halo_colour = ramp_lookup(ramp, 0.62)

    frames: list[Image.Image] = []
    for index in range(WARP_FRAMES):
        phase = 2 * math.pi * index / WARP_FRAMES
        shift_x = int(round(width * 0.5 * index / WARP_FRAMES))
        noisy = plasma[height // 2:height // 2 + height, shift_x:shift_x + width]
        swirl_frame = crop_centre(rotate(swirl, 26 * math.sin(phase) + 8), height, width)
        trail_frame = trail[height // 2:height // 2 + height, width:width + width]
        if noisy.shape != (height, width):
            noisy = plasma[:height, :width]
        if swirl_frame.shape != (height, width):
            swirl_frame = swirl[:height, :width]
        if trail_frame.shape != (height, width):
            trail_frame = trail[:height, :width]

        density = np.clip(
            wake_shape * (0.58 + 0.68 * trail_frame) * (0.52 + 0.82 * noisy) * (0.55 + 0.55 * swirl_frame),
            0, 1,
        )
        density = np.clip(density * 1.6 - 0.02, 0, 1)
        colour = ramp_lookup(ramp, 0.20 + 0.74 * density)
        alpha = np.clip(density * 1.45, 0, 1) ** 0.85
        canvas = to_image(colour, alpha)

        halo = Image.fromarray(
            np.dstack([
                np.broadcast_to(halo_colour, (64, 64, 3)),
                glow * (0.26 + 0.08 * math.sin(phase)) * 255,
            ]).astype(np.uint8), "RGBA",
        )
        head_y = height // 2 + int(round(1.5 * math.cos(phase * 0.5)))
        canvas.alpha_composite(halo, (int(head_x) - 32, head_y - 32))
        frames.append(canvas)
    return frames


def bake_blade_warp_impact(source: Path) -> list[Image.Image]:
    ramp = load_ramp(source, TEXTURES["eldritch"])
    size = WARP_IMPACT_SIZE
    xx, yy, r, angle = radial(size)
    cells = blur(load_gray(source, TEXTURES["cells"], (size * 2, size * 2)), 0.8)
    plasma = blur(load_gray(source, TEXTURES["plasma"], (size * 2, size * 2)), 1.0)
    rays = load_gray(source, TEXTURES["trailGradient"], (size, size))
    glow = load_gray(source, TEXTURES["glowCard"], (size // 4, size // 4))

    frames: list[Image.Image] = []
    for index in range(WARP_IMPACT_FRAMES):
        p = index / (WARP_IMPACT_FRAMES - 1)
        dissolve = max(0.0, (p - 0.52) / 0.48)
        flare = math.sin(min(1.0, p / 0.58) * math.pi) ** 0.7
        front = 0.12 + 0.78 * (1.0 - (1.0 - min(1.0, p / 0.68)) ** 2.0)
        ring = np.exp(-(((r - front) / 0.10) ** 2)) * (1.0 - 0.60 * dissolve)
        cells_frame = tile_shift(crop_centre(cells, size, size, int(p * 26), int(p * 16)), 0.0, 0.0)
        plasma_frame = crop_centre(plasma, size, size, int(-p * 22), int(p * 14))
        rays_frame = rotate(rays, 28.0 + 150.0 * p) * np.clip(1.0 - r, 0, 1) ** 0.6
        core = np.exp(-((r / 0.30) ** 2))
        density = np.clip(
            ring * (0.70 + 0.55 * cells_frame) * (0.70 + 0.45 * plasma_frame)
            + core * (0.20 + 0.95 * flare) * (0.60 + 0.55 * plasma_frame) * 0.85
            + rays_frame * (0.18 + 0.55 * flare) * 0.40,
            0.0, 1.0,
        )
        density *= 1.0 - 0.72 * dissolve
        density = np.where(density < 0.015, 0.0, density)
        colour = ramp_lookup(ramp, 0.24 + 0.70 * density)
        alpha = np.clip(density * 1.30, 0.0, 1.0) ** 0.85
        canvas = to_image(colour, alpha)
        if flare > 0.02:
            glow_size = int(size * (0.24 + 0.16 * flare))
            glow_sprite = Image.fromarray(
                np.dstack([
                    np.broadcast_to(ramp_lookup(ramp, 0.80), (size // 4, size // 4, 3)),
                    np.clip(glow * 1.3, 0, 1) * 255.0,
                ]).astype(np.uint8), "RGBA",
            ).resize((glow_size, glow_size), Image.Resampling.LANCZOS)
            channel = glow_sprite.getchannel("A").point(lambda value, k=flare: int(value * k * 0.8))
            glow_sprite.putalpha(channel)
            canvas.alpha_composite(glow_sprite, (int(size / 2 - glow_size / 2), int(size / 2 - glow_size / 2)))
        frames.append(canvas)
    return frames


def bake_hex_purge(source: Path) -> list[Image.Image]:
    ramp = load_ramp(source, TEXTURES["purge"])
    size = HEX_PURGE_SIZE
    xx, yy, r, angle = radial(size)
    wobble = blur(load_gray(source, TEXTURES["wobble"], (size, size)), 0.8)
    energy = blur(load_gray(source, TEXTURES["energyWave"], (size, size)), 0.8)
    cells = blur(load_gray(source, TEXTURES["cells"], (size * 2, size * 2)), 0.8)
    plasma = blur(load_gray(source, TEXTURES["plasma"], (size * 2, size * 2)), 1.0)
    cloudy = blur(load_gray(source, TEXTURES["cloudy"], (size, size)), 1.2)

    frames: list[Image.Image] = []
    for index in range(HEX_PURGE_FRAMES):
        p = index / (HEX_PURGE_FRAMES - 1)
        dissolve = max(0.0, (p - 0.55) / 0.45)
        flare = math.sin(min(1.0, p / 0.55) * math.pi) ** 0.7
        front = 0.12 + 0.78 * (1.0 - (1.0 - p) ** 2.0)
        ring = np.exp(-(((r - front) / 0.12) ** 2)) * (1.0 - 0.55 * dissolve)
        wobble_frame = rotate(wobble, 40.0 * p)
        energy_frame = rotate(energy, -70.0 * p)
        cells_frame = tile_shift(crop_centre(cells, size, size, int(p * 20), int(p * 12)), 0.0, 0.0)
        plasma_frame = crop_centre(plasma, size, size, int(-p * 16), int(p * 10))
        wave = ring * (0.72 + 0.62 * wobble_frame) * (0.72 + 0.42 * energy_frame)
        core = np.exp(-((r / 0.32) ** 2))
        density = np.clip(
            wave * (0.55 + 0.55 * cells_frame)
            + core * (0.22 + 0.95 * flare) * (0.55 + 0.55 * plasma_frame) * 0.85
            + cloudy * core * flare * 0.18,
            0.0, 1.0,
        )
        density *= (1.0 - 0.58 * dissolve) * min(1.0, p / 0.06)
        density = np.where(density < 0.015, 0.0, density)
        colour = ramp_lookup(ramp, 0.20 + 0.76 * density)
        alpha = np.clip(density * 1.30, 0.0, 1.0) ** 0.85
        frames.append(to_image(colour, alpha))
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")

    publish(
        bake_blade_warp_wake(args.source),
        BLADE_WARP_ID,
        source="d2r extract hd warlock blade particles",
        texture_set=[
            "gradient/FX_T_gradientMap_Eldritch_hexAll_01.texture",
            "mask/T_FX_trailgradient_fromleft_mask_03.texture",
            "noise/T_FX_Noise_Plasma_Caustic_mono.texture",
            "noise/holybolt_T_FX_noise_swirl_01.texture",
            "mask/T_FX_soft_glowcard.texture",
        ],
        frame_duration_ms=45,
    )
    publish(
        bake_blade_warp_impact(args.source),
        BLADE_WARP_IMPACT_ID,
        source="d2r extract hd warlock blade particles",
        texture_set=[
            "gradient/FX_T_gradientMap_Eldritch_hexAll_01.texture",
            "gradient/T_FX_trail_gradient_03.texture",
            "noise/T_FX_Noise_Cells_01.texture",
            "noise/T_FX_Noise_Plasma_Caustic_mono.texture",
            "mask/T_FX_soft_glowcard.texture",
        ],
        frame_duration_ms=40,
    )
    publish(
        bake_engorge(args.source),
        ENGORGE_ID,
        source="d2r extract hd warlock demon particles",
        texture_set=[
            "fluid/T_FX_fluid_blood_tile_03_Mono.texture",
            "noise/T_FX_Noise_Plasma_Caustic_mono.texture",
            "mask/T_FX_Blurry_Smoke_Mask_01.texture",
            "gradient/T_FX_trail_gradient_03.texture",
            "mask/T_FX_guitarPick_01.texture",
        ],
        frame_duration_ms=50,
    )
    publish(
        bake_consume_cast(args.source),
        CONSUME_ID,
        source="d2r extract hd warlock demon particles",
        texture_set=[
            "gradient/T_FX_gradientMap_ChaosMissile_01.texture",
            "noise/T_FX_Noise_Generic_Magic_Tile_Mono.texture",
            "noise/T_FX_Noise_Plasma_Ropey_02.texture",
            "pyro/T_FX_fire_plate_med_02.texture",
            "mask/T_FX_softFlame_mask_.texture",
            "mask/T_FX_Glow_Dot_01.texture",
        ],
        frame_duration_ms=55,
    )
    publish(
        bake_hex_purge(args.source),
        HEX_PURGE_ID,
        source="d2r extract hd warlock hex purge particles",
        texture_set=[
            "gradient/FX_T_gradientMap_Eldritch_Purge_01.texture",
            "mask/T_FX_WobbleWave.texture",
            "mask/T_FX_EnergyWave.texture",
            "noise/T_FX_Noise_Cells_01.texture",
            "noise/T_FX_Noise_Plasma_Caustic_mono.texture",
            "mask/T_FX_CloudyGradient_Mask_01.texture",
        ],
        frame_duration_ms=50,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
