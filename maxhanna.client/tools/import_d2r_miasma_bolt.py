"""Bake Miasma Bolt's projectile strip from the art the D2R extract ships for it.

The Warlock's bolts are HD particle systems. `hd/missiles/miasma_bolt_missile.json`
names `vfx/particles/missiles/chaos_miasma/vfx_chaos_miasma_bolt_missile.particles`
and no DCC, so unlike Fire Bolt or Holy Bolt there is no cel animation to import:
the bolt in Diablo II Resurrected is a lit mesh wrapped in churning smoke.

This tool rebuilds that strip from the same textures the particle system builds
the bolt out of, so the runtime plays the extract's own miasma art instead of
borrowing another skill's missile:

    mask/T_FX_Generic_Smoke_Mask_01.texture   the puff that shapes the cloud
    noise/T_FX_smokey_01_noglitter.texture    the cloud detail that churns
    noise/T_FX_noise_goopy_mono.texture       the slow boil inside it
    mask/T_FX_soft_glowcard.texture           the pale core
    mask/T_FX_Glow_Dot_01.texture             the sparks riding the rim
    gradient/T_FX_gradientMap_ChaosMissile_01 the ramp the bolt is coloured by

The frames are the arcs of one loop: two cloud layers counter-rotate, the noise
drifts round, the core pulses and five sparks orbit, all sampled through that
gradient map so the colours are the game's own.

Output matches the rest of `assets/d2survivors/missiles`:

    missiles/d2-miasmabolt/0000.webp ...
    missiles/manifest.json                 (frame count, size, sources)

and the shared `src/app/d2survivors/d2-missile-assets.generated.ts` frame table.

Usage:
    python tools/import_d2r_miasma_bolt.py
    python tools/import_d2r_miasma_bolt.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

from import_d2r_holy_shield import decode_texture
from import_d2r_missiles import ASSET_ROOT, DEFAULT_FRAME_MS, write_generated_ts

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

RUNTIME_ID = "d2-miasmabolt"
FRAME_SIZE = 88
FRAME_COUNT = 12
BODY_RADIUS = 38
SPARKS = 5

TEXTURE_DIR = ("hd", "vfx", "textures")
TEXTURES = {
    "smoke": ("mask", "T_FX_Generic_Smoke_Mask_01.texture"),
    "cloud": ("noise", "T_FX_smokey_01_noglitter.texture"),
    "boil": ("noise", "T_FX_noise_goopy_mono.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}


def load_gray(source: Path, key: str) -> Image.Image:
    """One VFX texture's luminance: the masks keep their shape in RGB, not alpha."""
    return ImageOps.grayscale(decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES[key])))


def ramp_stops(gradient: Image.Image) -> np.ndarray:
    """The bolt's colour ramp, sampled across the gradient map's own first row."""
    stops = [
        np.array(gradient.getpixel((round((gradient.width - 1) * step / 23), 0))[:3], dtype=np.float64)
        for step in range(24)
    ]
    return np.array(stops)


def ramp_lookup(stops: np.ndarray, values: np.ndarray) -> np.ndarray:
    """Vectorised lookup into the ramp: 0 is its dark end, 1 its white hot end."""
    scaled = np.clip(values, 0.0, 1.0) * (len(stops) - 1)
    index = np.floor(scaled).astype(int)
    nxt = np.minimum(index + 1, len(stops) - 1)
    fraction = (scaled - index)[..., None]
    return stops[index] * (1 - fraction) + stops[nxt] * fraction


def rotate(array: np.ndarray, degrees: float) -> np.ndarray:
    image = Image.fromarray((np.clip(array, 0, 1) * 255).astype(np.uint8))
    return np.asarray(image.rotate(degrees, resample=Image.BICUBIC, expand=False), dtype=np.float64) / 255


def as_unit(image: Image.Image, size: int) -> np.ndarray:
    array = np.asarray(image.resize((size, size), Image.LANCZOS), dtype=np.float64) / 255
    return (array - array.min()) / (array.max() - array.min())


def bake_frames(source: Path) -> list[Image.Image]:
    stops = ramp_stops(decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES["gradient"])))
    smoke = as_unit(load_gray(source, "smoke"), FRAME_SIZE)
    cloud = as_unit(load_gray(source, "cloud"), FRAME_SIZE)
    boil = as_unit(load_gray(source, "boil"), FRAME_SIZE * 2)
    boil = np.asarray(
        Image.fromarray((boil * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2)),
        dtype=np.float64,
    ) / 255
    boil = (boil - boil.min()) / (boil.max() - boil.min())

    yy, xx = np.mgrid[0:FRAME_SIZE, 0:FRAME_SIZE]
    centre = (FRAME_SIZE - 1) / 2
    distance = np.hypot(xx - centre, yy - centre)
    radius = distance / BODY_RADIUS
    outside = radius > 1.0
    radial = np.clip(1.0 - radius, 0, 1) ** 1.35
    core = np.exp(-((distance / (BODY_RADIUS * 0.30)) ** 2) * 2.2)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # Two cloud layers turning against each other read as rolling smoke.
        outer = rotate(cloud, 26 + 260 * frame / FRAME_COUNT)
        inner = rotate(cloud, -18 - 320 * frame / FRAME_COUNT)
        puff = rotate(smoke, 8 * math.sin(phase))
        shift = (int(round(11 * math.cos(phase))), int(round(11 * math.sin(phase))))
        boil_shifted = np.roll(boil[:FRAME_SIZE, :FRAME_SIZE], shift, axis=(0, 1))
        body = np.clip(0.58 * outer + 0.52 * inner, 0, 1) ** 1.1
        density = (
            body ** 0.9 * puff ** 1.3 * (0.55 + 0.70 * boil_shifted) * radial * 3.1
        ) ** 0.9
        density = np.clip(density - 0.10, 0, 1)
        density[outside] = 0
        density[density < 0.045] = 0

        colour = ramp_lookup(stops, 0.30 + 0.62 * density)
        alpha = np.clip(density * 1.45 - 0.03, 0, 1) ** 0.85

        # The pale core pulses with the boil rather than sitting still.
        pulse = 0.72 + 0.28 * math.sin(phase)
        core_alpha = np.clip(core * pulse * 0.85, 0, 1)
        hot = ramp_lookup(stops, np.full_like(density, 0.97))
        colour = colour * (1 - core_alpha[..., None]) + hot * core_alpha[..., None]
        alpha = np.clip(alpha + core_alpha * 0.9, 0, 1)

        # Sparks orbit the rim, breathing in and out with the churn.
        for spark in range(SPARKS):
            angle = phase + spark * (2 * math.pi / SPARKS) + 0.3 * math.sin(phase * 2 + spark)
            reach = BODY_RADIUS * (0.52 + 0.22 * math.sin(phase * 3 + spark * 1.7))
            spark_x = centre + math.cos(angle) * reach
            spark_y = centre + math.sin(angle) * reach
            blob = np.exp(-(((xx - spark_x) ** 2 + (yy - spark_y) ** 2) / 5.0))
            strength = np.clip(blob * (0.55 + 0.35 * math.sin(phase * 2 + spark)), 0, 1)
            colour = colour * (1 - strength[..., None]) + ramp_lookup(stops, np.ones_like(density)) * strength[..., None]
            alpha = np.clip(alpha + strength, 0, 1)

        pixels = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(pixels, "RGBA"))
    return frames


def write_frames(frames: list[Image.Image]) -> dict:
    output = ASSET_ROOT / RUNTIME_ID
    output.mkdir(parents=True, exist_ok=True)
    for stale in output.glob("*.webp"):
        stale.unlink()
    for index, frame in enumerate(frames):
        frame.save(output / f"{index:04d}.webp", "WEBP", lossless=True, method=6)
    return {
        "frames": len(frames),
        "encodedFrames": len(frames),
        "width": frames[0].width,
        "height": frames[0].height,
        "frameDirectory": RUNTIME_ID,
        "frameDurationMs": DEFAULT_FRAME_MS,
        "source": "d2r extract hd particle textures",
        "textureSet": [f"{folder}/{name}" for folder, name in TEXTURES.values()],
    }


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    args = parser.parse_args(argv)

    frames = bake_frames(args.source)
    entry = write_frames(frames)

    manifest_path = ASSET_ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    manifest[RUNTIME_ID] = entry
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    write_generated_ts(manifest)

    print(f"{RUNTIME_ID}: {entry['frames']} frames {entry['width']}x{entry['height']} -> {ASSET_ROOT / RUNTIME_ID}")
    print(f"manifest: {manifest_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
