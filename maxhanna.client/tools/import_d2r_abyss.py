"""Bake Abyss's tear in reality from the art the D2R extract ships for it.

`hd/missiles/apocalypse_missile.json` has a sibling for the warlock's other
level 30 Chaos skill, and the abyss particles name these textures:

    decal/T_FX_crack_abyss_03_ALB       the dark gash the skill opens
    mask/T_FX_crack_abyss_02, _04       the cracks that spread from it
    noise/T_FX_Noise_Plasma_Ropey_01_thick  the void turning inside the hole
    noise/T_FX_Noise_Cells_Conviction_glow_02  its fine glow grain
    mask/T_FX_whitegrey_Ring            the ring at the mouth of the hole
    gradient/T_FX_gradientMap_ChaosMissile_01  the chaos missile's colour ramp

The gash is painted dark and the light lives on its rim, so the game draws the
frames over the ground instead of adding them to it.

Frames are baked two to one (wide then flat), because the camera looks at the
ground as an isometric plane and the hole lies in it.

    missiles/d2-abyss/0000.webp ...          the frame strip
    missiles/manifest.json                   (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_abyss.py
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

RUNTIME_ID = "d2-abyss"
FRAME_WIDTH = 512
FRAME_HEIGHT = 256
SQUARE = 512
FRAME_COUNT = 16

TEXTURE_DIR = ("hd", "vfx", "textures")
TEXTURES = {
    "hole": ("decal", "T_FX_crack_abyss_03_ALB.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_01_thick.texture"),
    "grain": ("noise", "T_FX_Noise_Cells_Conviction_glow_02.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}


def unit(array: np.ndarray) -> np.ndarray:
    array = array.astype(np.float64) / 255.0
    return (array - array.min()) / max(1e-6, array.max() - array.min())


def sample(source: Path, key: str, size: tuple[int, int]) -> Image.Image:
    return decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES[key])).resize(
        size, Image.Resampling.LANCZOS,
    )


def load_gray(source: Path, key: str, size: tuple[int, int]) -> np.ndarray:
    return unit(np.asarray(sample(source, key, size).convert("L")))


def load_alpha(source: Path, key: str, size: tuple[int, int]) -> np.ndarray:
    """A decal's shape: this one keeps its gash in alpha and no colour at all."""
    return unit(np.asarray(sample(source, key, size).convert("RGBA"))[..., 3])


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


def rotate(mask: np.ndarray, degrees: float) -> np.ndarray:
    image = Image.fromarray(np.clip(mask * 255, 0, 255).astype(np.uint8), "L")
    return np.asarray(
        image.rotate(degrees, resample=Image.Resampling.BICUBIC),
        dtype=np.float64,
    ) / 255.0


def bake_frames(source: Path) -> list[Image.Image]:
    size = (SQUARE, SQUARE)
    ramp = chaos_ramp(source)
    # The decal is the gash itself: dark in the middle, soft at its four spikes.
    hole = load_alpha(source, "hole", size)
    hole = np.clip((hole - 0.03) * 1.3, 0, 1) ** 0.85
    plasma = load_gray(source, "plasma", size)
    grain = load_gray(source, "grain", size)

    # The rim of the gash, and the haze just outside it, are what give light.
    # Only the part of the blur that lies outside the gash is light.
    rim = np.clip((blur(hole, 4) - hole) * 4.0, 0, 1)
    bloom = np.clip((blur(hole, 24) - hole) * 2.2, 0, 1)
    # Nothing outside the tear's own light: the frame's corners stay empty.
    within = np.clip(hole + bloom * 1.4, 0, 1)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # The void turns: the plasma ropes inside it move with the pull.
        swirl = rotate(plasma, math.degrees(phase) * 0.7) * hole
        swirl = np.clip(swirl * (0.6 + 0.5 * rotate(grain, math.degrees(phase) * -0.5)), 0, 1)

        pulse = 0.84 + 0.16 * math.sin(phase * 2 + 0.6)
        light = np.clip(rim * pulse + bloom * (0.85 + 0.15 * math.sin(phase * 3)) + swirl * 0.42, 0, 1)
        glow = ramp_lookup(ramp, np.clip(0.5 + 0.42 * light + 0.1 * swirl, 0, 1))
        # The tear itself stays close to black: it is a hole, not a fire.
        colour = glow * light[..., None] + np.array([7.0, 4.0, 14.0]) * hole[..., None] * (1 - light[..., None])
        colour = np.clip(colour, 0, 255)

        alpha = np.clip(hole * 0.97 + light * 0.7, 0, 1) * within
        pixels = np.dstack([colour, np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(
            Image.fromarray(pixels, "RGBA").resize(
                (FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.LANCZOS,
            ),
        )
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
        "source": "d2r extract hd chaos abyss particles",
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
