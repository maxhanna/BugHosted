"""Bake Bind Demon's binding channel from the art the D2R extract ships for it.

`hd/missiles/bind_demon_channel.json` names one particle system, and that
system draws the binding with the same textures the warlock's chain uses:

    graphic/T_FX_warlock_chain01        the thorned chain that does the binding
    mask/T_FX_Glow_Dot_01               the glow at each link
    mask/T_FX_Hemisphere_Exponential     the light the chain gives off
    noise/T_FX_Noise_Plasma_Ropey_02    the miasma hanging in the chain
    gradient/T_FX_gradientMap_ChaosMissile_01  the chaos colour ramp

The chain is wrapped into a ring, because that is what the binding does: it
closes around the demon.  The ring is baked two to one (wide then flat) so it
lies on the isometric ground the game draws.

    missiles/d2-bind-demon/0000.webp ...     the frame strip
    missiles/manifest.json                   (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_bind_demon.py
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from import_d2r_holy_shield import decode_texture
from import_d2r_missiles import ASSET_ROOT, DEFAULT_FRAME_MS, write_generated_ts

DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

RUNTIME_ID = "d2-bind-demon"
FRAME_WIDTH = 512
FRAME_HEIGHT = 256
SQUARE = 512
FRAME_COUNT = 12

# The ring in the square frame: the band's middle line, and how thick it is.
RING_RADIUS = 180
RING_THICKNESS = 84
SUPERSAMPLE = 2

TEXTURE_DIR = ("hd", "vfx", "textures")
TEXTURES = {
    "chain": ("graphic", "T_FX_warlock_chain01.texture"),
    "glow": ("mask", "T_FX_Glow_Dot_01.texture"),
    "light": ("mask", "T_FX_Hemisphere_Exponential.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_02.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}


def unit(array: np.ndarray) -> np.ndarray:
    array = array.astype(np.float64) / 255.0
    return (array - array.min()) / max(1e-6, array.max() - array.min())


def sample(source: Path, key: str, size: tuple[int, int]) -> Image.Image:
    return decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES[key])).resize(
        size, Image.Resampling.LANCZOS,
    )


def chaos_ramp(source: Path) -> np.ndarray:
    gradient = decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES["gradient"]))
    return np.asarray(gradient.convert("RGB"), dtype=np.float64)[gradient.height // 2]


def ramp_lookup(stops: np.ndarray, values: np.ndarray) -> np.ndarray:
    scaled = np.clip(values, 0.0, 1.0) * (len(stops) - 1)
    index = np.floor(scaled).astype(int)
    nxt = np.minimum(index + 1, len(stops) - 1)
    fraction = (scaled - index)[..., None]
    return stops[index] * (1 - fraction) + stops[nxt] * fraction


def blur(mask: np.ndarray, radius: float) -> np.ndarray:
    image = Image.fromarray(np.clip(mask * 255, 0, 255).astype(np.uint8), "L")
    return np.asarray(image.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float64) / 255.0


def bake_frames(source: Path) -> list[Image.Image]:
    ramp = chaos_ramp(source)
    band_size = (1024, 128)
    chain = unit(np.asarray(sample(source, "chain", band_size).convert("L"))) ** 0.85
    plasma = unit(np.asarray(sample(source, "plasma", band_size).convert("L")))
    # One glow dot per link, and the dome of light the whole binding throws.
    glow = unit(np.asarray(sample(source, "glow", band_size).convert("L"))) * chain
    light = unit(np.asarray(sample(source, "light", (SQUARE, SQUARE)).convert("L")))
    light = np.asarray(
        Image.fromarray((light * 255).astype(np.uint8)).resize(
            (SQUARE * SUPERSAMPLE, SQUARE * SUPERSAMPLE), Image.Resampling.BICUBIC,
        ), dtype=np.float64,
    ) / 255.0

    # Silver links with a white core, the way the skill's own icon draws them.
    core = np.clip(chain ** 2.2, 0, 1)
    halo = np.clip(blur(chain, 4) * 1.25, 0, 1)
    silver = np.array([214.0, 222.0, 236.0])
    miasma = ramp_lookup(ramp, 0.62)
    band_colour = silver[None, None, :] * chain[..., None] + np.array([255.0, 255.0, 255.0]) * (core * 0.5)[..., None]
    band_alpha = np.clip(chain * 0.95 + halo * 0.3, 0, 1)

    side = SQUARE * SUPERSAMPLE
    axis = np.arange(side) - side / 2 + 0.5
    grid_x, grid_y = np.meshgrid(axis, axis)
    distance = np.hypot(grid_x, grid_y)
    angle = np.arctan2(grid_y, grid_x)

    height, width = chain.shape
    radius = RING_RADIUS * SUPERSAMPLE
    thickness = RING_THICKNESS * SUPERSAMPLE

    frames = []
    for frame in range(FRAME_COUNT):
        phase = frame / FRAME_COUNT
        # The chain tightens as the binding takes hold, and the links turn.
        ring = radius * (1.08 - 0.20 * phase)
        offset = phase * width
        column = ((angle + math.pi) / (2 * math.pi) * width + offset) % width
        row = (distance - ring) / thickness * height + height / 2
        inside = (np.abs(distance - ring) <= thickness / 2) & (row >= 0) & (row < height - 1)

        row_index = np.clip(row.astype(int), 0, height - 1)
        column_index = np.clip(column.astype(int), 0, width - 1)
        colour = band_colour[row_index, column_index]
        alpha = np.where(inside, band_alpha[row_index, column_index], 0.0)
        dots = np.where(inside, glow[row_index, column_index], 0.0)
        wisp = np.where(inside, plasma[row_index, column_index], 0.0) * alpha

        # The light the binding gives off, brightest just inside the ring.
        aura = np.clip(blur(alpha, 40 * SUPERSAMPLE) * 3.2, 0, 1) * (0.4 + 0.6 * light)
        flare = np.clip(blur(alpha, 8 * SUPERSAMPLE) * 1.7, 0, 1)
        # The glow at the links pulses as the chain pulls tight.
        pulse = 0.55 + 0.45 * math.sin(math.pi * min(1.0, phase * 1.4))

        colour = (colour
                  + miasma[None, None, :] * (aura * 1.15 * pulse)[..., None]
                  + miasma[None, None, :] * (flare * 0.5 + wisp * 0.4)[..., None]
                  + np.array([255.0, 240.0, 252.0]) * (dots * 0.55 * pulse)[..., None])
        total_alpha = np.clip(alpha + aura * 0.55 * pulse + flare * 0.35, 0, 1)

        square = np.dstack([np.clip(colour, 0, 255), np.clip(total_alpha * 255, 0, 255)]).astype(np.uint8)
        image = Image.fromarray(square, "RGBA").resize((SQUARE, SQUARE), Image.Resampling.LANCZOS)
        image = image.resize((FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.LANCZOS)
        frames.append(image)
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
        "source": "d2r extract hd bind demon chain particles",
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
