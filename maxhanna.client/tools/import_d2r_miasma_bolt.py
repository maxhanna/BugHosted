"""Bake Miasma Bolt's missile and its cast aura from the D2R extract's art.

The Warlock's bolts are HD particle systems. `hd/missiles/miasma_bolt_missile.json`
names `vfx/particles/missiles/chaos_miasma/vfx_chaos_miasma_bolt_missile.particles`
and no DCC, so unlike Fire Bolt or Holy Bolt there is no cel animation to import:
the bolt in Diablo II Resurrected is a lit mesh wrapped in churning smoke. The
shadow cast itself is an overlay, `overlays/warlock/warlock_shadow_cast_1`.

Both strips are rebuilt from the textures those two systems name, so the runtime
plays the extract's own miasma art instead of borrowing another skill's missile:

    pyro/T_FX_fire_plate_med_04             the flame plate the bolt is lit by
    noise/T_FX_Noise_Cells_Conviction_glow_02  the hot cells inside it
    noise/T_FX_cloudnoise_dark_02           the dark smoke around it
    mask/T_FX_grad_ChaosMissile_01          the bolt's own soft edge mask
    mask/T_FX_smoke_mask_2x2_realistic      the cast's smoke
    mask/T_FX_Blurry_Smoke_Mask_01          the haze around the caster
    mask/T_FX_FlatBottomTightGradient02     the column's own falloff
    noise/T_FX_Noise_Plasma_Ropey_02        the plasma ropes in both
    noise/T_FX_Noise_Goopy_03               the churn of the column
    gradient/T_FX_gradientMap_ChaosMissile_01  the ramp both are coloured by

The frames are one loop: the plate boils, the smoke turns the other way and the
core pulses, sampled through the gradient's magenta band. The aura is a column
of that chaos smoke round the caster with its ring of light on the ground.

Two strips are written:

    missiles/d2-miasmabolt/0000.webp ...       the missile
    missiles/d2-miasmabolt-aura/0000.webp ...  the cast aura
    missiles/manifest.json                     (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_miasma_bolt.py
    python tools/import_d2r_miasma_bolt.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

from import_d2r_holy_shield import decode_texture
from d2r_vfx_bake import DEFAULT_SOURCE, publish

PROJECT_ROOT = Path(__file__).resolve().parents[1]

RUNTIME_ID = "d2-miasmabolt"
FRAME_SIZE = 88
FRAME_COUNT = 12
BODY_RADIUS = 36
PUFFS = 7

AURA_ID = "d2-miasmabolt-aura"
AURA_WIDTH = 128
AURA_HEIGHT = 176
AURA_FRAMES = 12

TEXTURE_DIR = ("hd", "vfx", "textures")
TEXTURES = {
    "plate": ("pyro", "T_FX_fire_plate_med_04.texture"),
    "cells": ("noise", "T_FX_Noise_Cells_Conviction_glow_02.texture"),
    "smoke": ("noise", "T_FX_cloudnoise_dark_02.texture"),
    "edge": ("mask", "T_FX_grad_ChaosMissile_01.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
    "auraSmoke": ("mask", "T_FX_smoke_mask_2x2_realistic.texture"),
    "auraHaze": ("mask", "T_FX_Blurry_Smoke_Mask_01.texture"),
    "auraColumn": ("mask", "T_FX_FlatBottomTightGradient02.texture"),
    "auraPlasma": ("noise", "T_FX_Noise_Plasma_Ropey_02.texture"),
    "auraGoop": ("noise", "T_FX_Noise_Goopy_03.texture"),
}

# The magenta band of the chaos ramp, lifted to the brightness the particles
# reach when their colour keys are added to the cone. Index 0.2 is the deep
# rose, 0.45 the hot pink the game's bolt shows.
BOLT_LOW = 0.20
BOLT_HIGH = 0.46
BOLT_GAIN = 2.2
HEAD_COLOUR = np.array([255.0, 208.0, 246.0])


def load_gray(source: Path, key: str) -> Image.Image:
    """One VFX texture's luminance: the masks keep their shape in RGB, not alpha."""
    return ImageOps.grayscale(decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES[key])))


def ramp_stops(gradient: Image.Image) -> np.ndarray:
    """The colour ramp, sampled across the map's own middle row."""
    row = gradient.height // 2
    return np.array(
        [gradient.getpixel((round((gradient.width - 1) * step / 255), row))[:3] for step in range(256)],
        dtype=np.float64,
    )


def ramp_lookup(stops: np.ndarray, values: np.ndarray) -> np.ndarray:
    """Vectorised lookup into the ramp: 0 is its dark end, 1 its hot end."""
    scaled = np.clip(values, 0.0, 1.0) * (len(stops) - 1)
    index = np.floor(scaled).astype(int)
    nxt = np.minimum(index + 1, len(stops) - 1)
    fraction = (scaled - index)[..., None]
    return stops[index] * (1 - fraction) + stops[nxt] * fraction


def chaos_colour(stops: np.ndarray, values: np.ndarray) -> np.ndarray:
    """The ramp's magenta band, lifted to the brightness the game's bolt shows."""
    return np.clip(ramp_lookup(stops, BOLT_LOW + (BOLT_HIGH - BOLT_LOW) * values) * BOLT_GAIN, 0, 255)


def rotate(array: np.ndarray, degrees: float) -> np.ndarray:
    image = Image.fromarray((np.clip(array, 0, 1) * 255).astype(np.uint8))
    return np.asarray(image.rotate(degrees, resample=Image.BICUBIC, expand=False), dtype=np.float64) / 255


def as_unit(image: Image.Image, size: tuple[int, int]) -> np.ndarray:
    array = np.asarray(image.resize(size, Image.LANCZOS), dtype=np.float64) / 255
    return (array - array.min()) / (array.max() - array.min())


def drift(array: np.ndarray, shift_x: int, shift_y: int) -> np.ndarray:
    return np.roll(array, (shift_y, shift_x), axis=(0, 1))


def bake_frames(source: Path) -> list[Image.Image]:
    gradient = decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES["gradient"]))
    stops = ramp_stops(gradient)
    size = (FRAME_SIZE, FRAME_SIZE)
    plate = as_unit(load_gray(source, "plate"), size)
    cells = as_unit(load_gray(source, "cells"), size)
    smoke = as_unit(load_gray(source, "smoke"), (FRAME_SIZE * 2, FRAME_SIZE * 2))
    smoke = np.asarray(
        Image.fromarray((smoke * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)),
        dtype=np.float64,
    ) / 255
    smoke = (smoke - smoke.min()) / (smoke.max() - smoke.min())
    smoke = smoke[:FRAME_SIZE, :FRAME_SIZE]
    # The bolt's own mask: a soft comet head that fades out from its left side.
    edge = as_unit(load_gray(source, "edge"), size)

    # The flame plate's cells are the bolt's body: a soft threshold keeps their
    # own torn edges instead of blurring them into a round cloud.
    flame = np.clip((plate - 0.40) / 0.34, 0, 1) ** 0.85
    # The hot cells sit inside the plate, so they read as the parts burning.
    hot = np.clip((cells - 0.42) / 0.40, 0, 1)

    yy, xx = np.mgrid[0:FRAME_SIZE, 0:FRAME_SIZE]
    centre = (FRAME_SIZE - 1) / 2
    distance = np.hypot(xx - centre, yy - centre)
    radius = distance / BODY_RADIUS
    outside = radius > 1.0
    radial = np.clip(1.0 - radius, 0, 1) ** 0.55
    # The extract's comet mask runs bright at its head and fades along the tail:
    # it lifts the head of the bolt without cutting the body away.
    head = 0.55 + 0.45 * edge
    core = np.exp(-((distance / (BODY_RADIUS * 0.30)) ** 2) * 2.0)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # The plate boils one way, the smoke turns the other: the flame keeps its
        # cells while the dark cloud rolls over them.
        boiled = rotate(flame, 14 * math.sin(phase) + 6)
        swirl = rotate(smoke, -30 - 210 * frame / FRAME_COUNT)
        cells_shifted = drift(hot, int(round(7 * math.cos(phase))), int(round(7 * math.sin(phase))))
        body = np.clip(0.95 * boiled + 0.40 * cells_shifted, 0, 1) * (0.55 + 0.85 * swirl)
        density = (body ** 0.80 * radial * head * 2.3) ** 0.9
        density = np.clip(density - 0.05, 0, 1)
        density[outside] = 0
        density[density < 0.04] = 0

        colour = chaos_colour(stops, 0.30 + 0.62 * density)
        alpha = np.clip(density * 2.2, 0, 1) ** 0.72

        # The hot head is the bolt's core: bright pink, small, pulsing with the boil.
        pulse = 0.72 + 0.28 * math.sin(phase)
        core_alpha = np.clip(core * pulse * 1.15, 0, 1)
        colour = colour * (1 - core_alpha[..., None]) + HEAD_COLOUR[None, None, :] * core_alpha[..., None]
        alpha = np.clip(alpha + core_alpha * 0.9, 0, 1)

        # Loose smoke breaks off the rim, the trail of entropy the bolt leaves.
        for puff in range(PUFFS):
            angle = phase + puff * (2 * math.pi / PUFFS) + 0.35 * math.sin(phase * 2 + puff)
            reach = BODY_RADIUS * (0.80 + 0.30 * math.sin(phase * 3 + puff * 1.9))
            puff_x = centre + math.cos(angle) * reach
            puff_y = centre + math.sin(angle) * reach
            blob = np.exp(-(((xx - puff_x) ** 2 + (yy - puff_y) ** 2) / 26.0))
            strength = np.clip(blob * (0.42 + 0.30 * math.sin(phase * 2 + puff)), 0, 1)
            puff_colour = chaos_colour(stops, np.full_like(density, 0.35))
            colour = colour * (1 - strength[..., None]) + puff_colour * strength[..., None]
            alpha = np.clip(alpha + strength * 0.6, 0, 1)

        pixels = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(pixels, "RGBA"))
    return frames


def bake_aura_frames(source: Path) -> list[Image.Image]:
    """The shadow cast's own column of chaos smoke, round the caster's feet."""
    gradient = decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES["gradient"]))
    stops = ramp_stops(gradient)
    size = (AURA_WIDTH, AURA_HEIGHT)
    smoke = as_unit(load_gray(source, "auraSmoke"), size)
    haze = as_unit(load_gray(source, "auraHaze"), size)
    column = as_unit(load_gray(source, "auraColumn"), size)
    plasma = as_unit(load_gray(source, "auraPlasma"), size)
    goop = as_unit(load_gray(source, "auraGoop"), size)

    yy, xx = np.mgrid[0:AURA_HEIGHT, 0:AURA_WIDTH]
    centre_x = (AURA_WIDTH - 1) / 2
    ground_y = AURA_HEIGHT * 0.82
    # The column rises off the ground and fades out at its top.
    rise = np.clip((ground_y - yy) / (AURA_HEIGHT * 0.86), 0, 1) ** 0.7
    # The ring of light the cast leaves on the floor round the feet.
    ring = np.exp(-(((xx - centre_x) / (AURA_WIDTH * 0.26)) ** 2
                    + ((yy - ground_y) / (AURA_WIDTH * 0.10)) ** 2) * 1.6)

    frames = []
    for frame in range(AURA_FRAMES):
        phase = 2 * math.pi * frame / AURA_FRAMES
        # The smoke climbs and churns; the plasma ropes twist through it.
        churn = rotate(smoke, -26 * math.sin(phase) - 8)
        ropes = rotate(plasma, 20 + 46 * math.sin(phase * 0.5))
        goo = drift(goop, int(round(9 * math.cos(phase))), int(round(-11 * math.sin(phase))))
        column_shape = np.clip(column * (0.55 + 0.75 * rise), 0, 1)
        density = np.clip(
            column_shape * (0.55 * churn + 0.35 * haze + 0.30 * goo + 0.25 * ropes),
            0, 1,
        ) * (0.85 + 0.35 * rise)
        density = np.clip(density + ring * (0.55 + 0.12 * math.sin(phase * 3)), 0, 1)
        density[density < 0.05] = 0

        colour = chaos_colour(stops, 0.24 + 0.62 * density)
        # The floor ring is the hot end of the ramp, as the cast's light is.
        hot_ring = np.clip(ring * 1.3, 0, 1)
        colour = colour * (1 - hot_ring[..., None]) + HEAD_COLOUR[None, None, :] * hot_ring[..., None] * 0.9
        alpha = np.clip(density * 1.5, 0, 1) ** 0.8

        pixels = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(pixels, "RGBA"))
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    parser.add_argument("--preview", type=Path, default=None, help="also write a contact sheet here")
    args = parser.parse_args(argv)

    frames = bake_frames(args.source)
    textures = [f"{folder}/{name}" for folder, name in TEXTURES.values()]
    publish(
        frames,
        RUNTIME_ID,
        source="d2r extract hd chaos miasma bolt particles",
        texture_set=textures,
    )
    aura = bake_aura_frames(args.source)
    publish(
        aura,
        AURA_ID,
        source="d2r extract hd warlock shadow cast particles",
        texture_set=textures,
    )

    if args.preview:
        sheet = Image.new("RGBA", (FRAME_SIZE * len(frames), FRAME_SIZE), (12, 10, 16, 255))
        for index, frame in enumerate(frames):
            sheet.alpha_composite(frame, (index * FRAME_SIZE, 0))
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(args.preview)
        print(f"preview: {args.preview}")
    print(f"{RUNTIME_ID}: {len(frames)} frames {FRAME_SIZE}x{FRAME_SIZE}")
    print(f"{AURA_ID}: {len(aura)} frames {AURA_WIDTH}x{AURA_HEIGHT}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
