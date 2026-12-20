"""Bake the Warlock's Echoing Strike and Mirrored Blades effects from D2R art.

D2R ships both skills as HD weapon/particle effects rather than 2D cels:

* ``hd/missiles/missiles.json`` maps ``echoingstrike`` to ``soaringstrike`` and
  ``echoingstrike_detonate`` to ``soaringstrike_detonate``.  The soaring strike
  particle system throws a ghostly copy of the hero's weapon trailing eldritch
  plasma; the classic extraction still carries the matching thrown-weapon cel
  in ``global/missiles/extra/missileshortsword.dcc``.
* Mirrored Blades has no missile row (``skills.txt`` gives it ``cltcalc2 = 4``
  visual mirrors).  Its own effect lives in
  ``hd/vfx/particles/overlays/warlock/attack_mirrored_blades`` and builds the
  hit flare from ``T_FX_thornMask_trail_01``, the left-to-right trail mask and
  the eldritch colour ramp.

This importer paints two frame strips from those extract assets:

    missiles/d2-echoingstrike/0000.webp ...    a spectral sword and its plasma wake
    missiles/d2-mirroredblades/0000.webp ...   crossed mirror blades and star flare
    missiles/manifest.json
    src/app/d2survivors/d2-missile-assets.generated.ts

Usage:
    python tools/import_d2r_warlock_blades.py
    python tools/import_d2r_warlock_blades.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

import d2r_dcc as dcc
from d2r_vfx_bake import (
    DEFAULT_SOURCE,
    blur,
    load_gray,
    load_ramp,
    publish,
    ramp_lookup,
    rotate,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]

SOURCE = "d2r extract hd warlock blade particles"
ECHO_ID = "d2-echoingstrike"
ECHO_WIDTH = 84
ECHO_HEIGHT = 56
ECHO_FRAMES = 12
MIRROR_ID = "d2-mirroredblades"
MIRROR_SIZE = 96
MIRROR_FRAMES = 12

TEXTURES = {
    # extract textures named by the soaringstrike / bladedance / mirrored blade particles
    "ramp": ("gradient", "FX_T_gradientMap_Eldritch_01.texture"),
    "trail": ("mask", "T_FX_trailgradient_fromleft_mask_02.texture"),
    "trailSoft": ("mask", "T_FX_trailgradient_fromleft_mask_03.texture"),
    "star": ("mask", "T_FX_thornMask_trail_01.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Caustic_mono.texture"),
    "swirl": ("noise", "hollybolt_T_FX_noise_swirl_01.texture".replace("hollybolt", "holybolt")),
    "glow": ("mask", "T_FX_soft_glowcard.texture"),
}
TEXTURE_DIR = ("hd", "vfx", "textures")
SWORD_DCC = ("global", "missiles", "extra", "missileshortsword.dcc")
PALETTE_PATH = ("global", "palette", "units", "pal.dat")


def load_sword(source: Path) -> Image.Image:
    """The classic thrown short sword cel, cropped to its visible pixels."""
    animation = dcc.parse(source.joinpath(*SWORD_DCC).read_bytes())
    direction = animation["dirs"][0]
    outline = dcc.load_palette(source.joinpath(*PALETTE_PATH))
    palette = [(red, green, blue) for blue, green, red in outline]
    xmin, ymin, width, height = direction["box"]
    frame = direction["frames"][0]
    cel = dcc.frame_image(direction["bitmaps"][0], frame["width"], frame["height"], palette)
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    canvas.alpha_composite(cel, (frame["xmin"] - xmin, frame["ymin"] - ymin))
    box = canvas.getchannel("A").getbbox()
    return canvas.crop(box or (0, 0, width, height))


def tint_weapon(sword: Image.Image, stops: np.ndarray, size: int) -> Image.Image:
    """Turn the classic cel into a glowing spectral copy of the weapon."""
    scale = size / max(sword.width, sword.height)
    scaled = sword.resize((max(1, round(sword.width * scale)), max(1, round(sword.height * scale))),
                          Image.Resampling.LANCZOS)
    rgba = np.asarray(scaled, dtype=np.float64) / 255.0
    luminance = np.max(rgba[..., :3], axis=2)
    alpha = rgba[..., 3]
    value = np.clip(0.30 + 0.68 * luminance, 0, 1)
    colour = ramp_lookup(stops, value)
    # White-hot cutting edge, violet body: the weapon is still readable as a blade.
    edge = np.clip((luminance - 0.55) / 0.45, 0, 1)[..., None]
    colour = colour * (1 - edge * 0.65) + np.array([255.0, 246.0, 255.0]) * edge * 0.65
    out_alpha = np.clip(alpha * (0.62 + 0.38 * luminance) * 1.20, 0, 1)
    pixels = np.dstack([np.clip(colour, 0, 255), out_alpha * 255]).astype(np.uint8)
    return Image.fromarray(pixels, "RGBA")


def rotated(image: Image.Image, degrees: float) -> Image.Image:
    return image.rotate(degrees, resample=Image.Resampling.BICUBIC, expand=True)


def bake_echoing_strike(source: Path) -> list[Image.Image]:
    """Flying spectral weapon with the soaringstrike plasma wake."""
    stops = load_ramp(source, TEXTURES["ramp"])
    sword = load_sword(source)
    blade = tint_weapon(sword, stops, 58)
    blade_glow = blade.filter(ImageFilter.GaussianBlur(2.2))
    wide = (ECHO_WIDTH * 2, ECHO_HEIGHT * 2)
    trail = load_gray(source, TEXTURES["trail"], wide)
    trail = np.asarray(
        ImageOps.mirror(Image.fromarray((trail * 255).astype(np.uint8))),
        dtype=np.float64,
    ) / 255.0
    trail = blur(trail, 1.4)
    plasma = blur(load_gray(source, TEXTURES["plasma"], wide), 1.0)
    swirl = blur(load_gray(source, TEXTURES["swirl"], wide), 0.8)
    glow = load_gray(source, TEXTURES["glow"], (64, 64))
    star = load_gray(source, TEXTURES["star"], (28, 28))

    yy, xx = np.mgrid[0:ECHO_HEIGHT, 0:ECHO_WIDTH]
    rows = np.linspace(0, ECHO_HEIGHT - 1, ECHO_HEIGHT)
    cols = np.linspace(0, ECHO_WIDTH - 1, ECHO_WIDTH)
    # The wake spans the left two-thirds of the cell, narrow at its tail and
    # thick where it meets the weapon.
    wake_x = np.clip(1.0 - (cols / (ECHO_WIDTH * 0.68)), 0, 1)[None, :]
    wake_band = np.exp(-(((rows - ECHO_HEIGHT / 2) / (ECHO_HEIGHT * 0.22)) ** 2))[:, None]
    wake_shape = wake_x ** 1.1 * wake_band

    frames: list[Image.Image] = []
    for index in range(ECHO_FRAMES):
        phase = 2 * math.pi * index / ECHO_FRAMES
        # The wake boils backward through the two extract noise fields.
        shift_x = int(round(ECHO_WIDTH * 0.5 * index / ECHO_FRAMES))
        noisy = plasma[ECHO_HEIGHT // 2:ECHO_HEIGHT // 2 + ECHO_HEIGHT,
                       shift_x:shift_x + ECHO_WIDTH]
        swirl_frame = rotate(swirl, 26 * math.sin(phase) + 8)[
            ECHO_HEIGHT // 2:ECHO_HEIGHT // 2 + ECHO_HEIGHT,
            ECHO_WIDTH // 2 - 20:ECHO_WIDTH // 2 - 20 + ECHO_WIDTH,
        ]
        if noisy.shape != (ECHO_HEIGHT, ECHO_WIDTH):
            noisy = plasma[:ECHO_HEIGHT, :ECHO_WIDTH]
        if swirl_frame.shape != (ECHO_HEIGHT, ECHO_WIDTH):
            swirl_frame = swirl[:ECHO_HEIGHT, :ECHO_WIDTH]
        trail_frame = trail[ECHO_HEIGHT // 2:ECHO_HEIGHT // 2 + ECHO_HEIGHT,
                            ECHO_WIDTH:ECHO_WIDTH + ECHO_WIDTH]
        if trail_frame.shape != (ECHO_HEIGHT, ECHO_WIDTH):
            trail_frame = trail[:ECHO_HEIGHT, :ECHO_WIDTH]

        density = np.clip(
            wake_shape * (0.55 + 0.75 * trail_frame) * (0.50 + 0.85 * noisy) * (0.55 + 0.55 * swirl_frame),
            0, 1,
        )
        density = np.clip(density * 1.45 - 0.03, 0, 1)
        colour = ramp_lookup(stops, 0.22 + 0.72 * density)
        alpha = np.clip(density * 1.35, 0, 1) ** 0.85
        pixels = np.dstack([np.clip(colour, 0, 255), alpha * 255]).astype(np.uint8)
        canvas = Image.fromarray(pixels, "RGBA")

        # A soft eldritch halo and star glint ride on the weapon itself.
        halo = Image.new("RGBA", (ECHO_WIDTH, ECHO_HEIGHT), (0, 0, 0, 0))
        halo_pixels = np.dstack([
            np.broadcast_to(np.array([196.0, 126.0, 244.0]), (64, 64, 3)),
            glow * (0.34 + 0.10 * math.sin(phase)) * 255,
        ]).astype(np.uint8)
        halo_piece = Image.fromarray(halo_pixels, "RGBA")
        blade_x = 47 + int(round(3 * math.sin(phase)))
        blade_y = ECHO_HEIGHT // 2 + int(round(2 * math.cos(phase * 0.5)))
        halo.alpha_composite(halo_piece, (blade_x - 34, blade_y - 34))
        canvas.alpha_composite(halo)

        blade_layer = Image.new("RGBA", (ECHO_WIDTH, ECHO_HEIGHT), (0, 0, 0, 0))
        blade_layer.alpha_composite(blade_glow, (blade_x - blade_glow.width // 2,
                                                 blade_y - blade_glow.height // 2))
        canvas.alpha_composite(blade_layer)
        canvas.alpha_composite(blade, (blade_x - blade.width // 2, blade_y - blade.height // 2))

        spark = np.asarray(star, dtype=np.float64) / 255.0
        spark_colour = ramp_lookup(stops, np.full_like(spark, 0.88))
        spark_pixels = np.dstack([
            np.clip(spark_colour, 0, 255),
            np.clip(spark * (0.55 + 0.30 * math.sin(phase * 2)), 0, 1) * 255,
        ]).astype(np.uint8)
        canvas.alpha_composite(Image.fromarray(spark_pixels, "RGBA"),
                               (blade_x + 16, blade_y - 14))
        frames.append(canvas)
    return frames


def bake_mirrored_blades(source: Path) -> list[Image.Image]:
    """Crossed spectral blades and the attack_mirrored_blades star flare."""
    stops = load_ramp(source, TEXTURES["ramp"])
    sword = tint_weapon(load_sword(source), stops, 62)
    sword_glow = sword.filter(ImageFilter.GaussianBlur(2.0))
    star = load_gray(source, TEXTURES["star"], (MIRROR_SIZE, MIRROR_SIZE))
    trail = load_gray(source, TEXTURES["trailSoft"], (MIRROR_SIZE * 2, MIRROR_SIZE * 2))
    plasma = blur(load_gray(source, TEXTURES["plasma"], (MIRROR_SIZE * 2, MIRROR_SIZE * 2)), 1.2)

    # Four slash arms: the up/down mirrored copies of the two crossed blades.
    arms: list[tuple[Image.Image, float, float]] = []
    for angle in (42.0, -42.0):
        for flip in (False, True):
            piece = sword if not flip else ImageOps.mirror(sword)
            piece = piece.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
            glow_piece = sword_glow if not flip else ImageOps.mirror(sword_glow)
            glow_piece = glow_piece.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
            arms.append((piece, angle, 1.0 if not flip else -1.0))
            arms.append((glow_piece, angle, 1.0 if not flip else -1.0))

    frames: list[Image.Image] = []
    centre = MIRROR_SIZE / 2
    yy, xx = np.mgrid[0:MIRROR_SIZE, 0:MIRROR_SIZE]
    radius = np.hypot(xx - centre, yy - centre) / centre
    radial = np.clip(1.0 - radius, 0, 1) ** 1.1
    for index in range(MIRROR_FRAMES):
        progress = index / (MIRROR_FRAMES - 1)
        # Open fast, hold a beat, then dissolve.
        open_amount = min(1.0, progress / 0.38)
        dissolve = max(0.0, (progress - 0.45) / 0.55)
        flash = math.sin(min(1.0, progress / 0.55) * math.pi) ** 0.7

        shift = int(round(MIRROR_SIZE * 0.7 * progress))
        trail_frame = trail[MIRROR_SIZE // 2:MIRROR_SIZE // 2 + MIRROR_SIZE,
                            shift:shift + MIRROR_SIZE]
        if trail_frame.shape != (MIRROR_SIZE, MIRROR_SIZE):
            trail_frame = trail[:MIRROR_SIZE, :MIRROR_SIZE]
        noise = plasma[MIRROR_SIZE // 2:MIRROR_SIZE // 2 + MIRROR_SIZE,
                       shift // 2:shift // 2 + MIRROR_SIZE]
        if noise.shape != (MIRROR_SIZE, MIRROR_SIZE):
            noise = plasma[:MIRROR_SIZE, :MIRROR_SIZE]

        smear = np.clip(trail_frame * (0.35 + 0.85 * noise) * radial * (0.80 - 0.55 * dissolve), 0, 1)
        smear = blur(smear, 1.0)
        smear_colour = ramp_lookup(stops, 0.20 + 0.64 * smear)
        smear_alpha = np.clip(smear * 0.70, 0, 1) * (1.0 - 0.70 * dissolve)
        pixels = np.dstack([np.clip(smear_colour, 0, 255), smear_alpha * 255]).astype(np.uint8)
        canvas = Image.fromarray(pixels, "RGBA")

        # The star mask is the hit flare the extract's mirrored-blade overlay uses.
        star_amount = np.clip(star * radial * (0.25 + 0.95 * flash) * (1.0 - dissolve * 0.85), 0, 1)
        star_colour = ramp_lookup(stops, 0.62 + 0.30 * star)
        star_alpha = np.clip(star_amount * 1.15, 0, 1)
        star_pixels = np.dstack([np.clip(star_colour, 0, 255), star_alpha * 255]).astype(np.uint8)
        star_image = Image.fromarray(star_pixels, "RGBA").rotate(
            -18.0 + 36.0 * progress, resample=Image.Resampling.BICUBIC, expand=False,
        )
        canvas.alpha_composite(star_image)

        # The crossed weapons sweep in from the corners, then thin out.
        blade_alpha = (0.95 * open_amount) * (1.0 - 0.72 * dissolve)
        if blade_alpha > 0.02:
            arm_layer = Image.new("RGBA", (MIRROR_SIZE, MIRROR_SIZE), (0, 0, 0, 0))
            scale = 0.68 + 0.38 * open_amount
            for arm, angle, direction in arms:
                width = max(1, round(arm.width * scale))
                height = max(1, round(arm.height * scale))
                piece = arm.resize((width, height), Image.Resampling.LANCZOS)
                if dissolve > 0:
                    piece.putalpha(piece.getchannel("A").point(lambda value, f=blade_alpha: round(value * f)))
                offset = 10.0 * open_amount * direction
                angle_rad = math.radians(angle)
                px = centre + math.cos(angle_rad) * offset - width / 2
                py = centre - math.sin(angle_rad) * offset - height / 2
                arm_layer.alpha_composite(piece, (round(px), round(py)))
            canvas.alpha_composite(arm_layer)

        frames.append(canvas)
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")

    textures = [f"{folder}/{name}" for folder, name in TEXTURES.values()]

    echo = bake_echoing_strike(args.source)
    publish(
        echo,
        ECHO_ID,
        source=SOURCE,
        texture_set=[*textures, "extra/missileshortsword.dcc"],
        frame_duration_ms=55,
    )
    mirrored = bake_mirrored_blades(args.source)
    publish(
        mirrored,
        MIRROR_ID,
        source=SOURCE,
        texture_set=[*textures, "extra/missileshortsword.dcc"],
        frame_duration_ms=48,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
