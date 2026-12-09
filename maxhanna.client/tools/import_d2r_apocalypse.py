"""Bake Apocalypse's pentagram of hellfire from the art the D2R extract ships.

`hd/missiles/apocalypse_missile.json` names one particle system,
`vfx/particles/missiles/chaos_apocalypse/vfx_chaos_apocalypse_pentagram.particles`,
and that system is built from the extract's own textures:

    decal/T_FX_pentagram_basic_ALB         the pentagram and its circle
    gradient/FX_T_gradientMap_ChaosFire_01 the chaos fire's colour ramp
    noise/holybolt_T_FX_noise_swirl_02     the hellfire swirling inside it
    noise/T_FX_perlin_noise_bigger_01      the churn of that fire
    noise/T_FX_Noise_Cells_Conviction_glow_02  the fire's fine grain

The frames are baked two to one (wide then flat) because the game's camera
looks at the ground as an isometric plane: a circle drawn square would stand
on its edge, and a pentagram should lie on the ground.

    missiles/d2-apocalypse/0000.webp ...    the frame strip
    missiles/manifest.json                  (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_apocalypse.py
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

RUNTIME_ID = "d2-apocalypse"
# Wide, then flattened by the isometric camera: a square in world space.
FRAME_WIDTH = 512
FRAME_HEIGHT = 256
SQUARE = 512
FRAME_COUNT = 16

TEXTURE_DIR = ("hd", "vfx", "textures")
TEXTURES = {
    "pentagram": ("decal", "T_FX_pentagram_basic_ALB.texture"),
    "gradient": ("gradient", "FX_T_gradientMap_ChaosFire_01.texture"),
    "swirl": ("noise", "holybolt_T_FX_noise_swirl_02.texture"),
    "churn": ("noise", "T_FX_perlin_noise_bigger_01.texture"),
    "grain": ("noise", "T_FX_Noise_Cells_Conviction_glow_02.texture"),
}


def unit(array: np.ndarray) -> np.ndarray:
    array = array.astype(np.float64) / 255.0
    return (array - array.min()) / max(1e-6, array.max() - array.min())


def load_gray(source: Path, key: str, size: tuple[int, int]) -> np.ndarray:
    image = decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES[key]))
    return unit(np.asarray(image.convert("L").resize(size, Image.Resampling.LANCZOS)))


def pentagram_mask(source: Path) -> np.ndarray:
    """The drawn lines of the decal, whether it keeps them in alpha or in light."""
    image = decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES["pentagram"]))
    alpha = np.asarray(image.convert("RGBA").resize((SQUARE, SQUARE), Image.Resampling.LANCZOS))
    if alpha[..., 3].max() - alpha[..., 3].min() > 12:
        return unit(alpha[..., 3])
    return unit(255.0 - alpha[..., :3].max(axis=2))


def chaos_ramp(source: Path) -> np.ndarray:
    gradient = decode_texture(source.joinpath(*TEXTURE_DIR, *TEXTURES["gradient"]))
    row = np.asarray(gradient.convert("RGB"), dtype=np.float64)[gradient.height // 2]
    return row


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
    lines = pentagram_mask(source) ** 0.7
    swirl = load_gray(source, "swirl", (SQUARE, SQUARE))
    churn = load_gray(source, "churn", (SQUARE, SQUARE))
    grain = load_gray(source, "grain", (SQUARE, SQUARE))

    # The circle the pentagram is drawn in, filled with hellfire that thins out.
    axis = np.linspace(-1.0, 1.0, SQUARE)
    grid_x, grid_y = np.meshgrid(axis, axis)
    distance = np.hypot(grid_x, grid_y)
    inside = np.clip(1.0 - (distance / 0.92) ** 2, 0, 1) ** 1.4

    bloom = np.clip(blur(lines, 6) * 0.9 + blur(lines, 20) * 0.55 + blur(lines, 44) * 0.3, 0, 1)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        turned = Image.fromarray(np.clip(swirl * 255, 0, 255).astype(np.uint8), "L").rotate(
            math.degrees(phase) * 0.35, resample=Image.Resampling.BICUBIC,
        )
        swirl_frame = np.asarray(turned, dtype=np.float64) / 255.0
        drift = int(round(SQUARE * 0.25 * frame / FRAME_COUNT))
        churn_frame = np.roll(churn, drift, axis=1) * np.roll(churn, drift, axis=0)
        churn_frame = unit(churn_frame)

        fire = inside * (0.25 + 1.15 * swirl_frame) * (0.45 + 0.75 * churn_frame) * (0.55 + 0.35 * grain)
        fire = np.clip(fire * 1.9, 0, 1)
        # The lines burn their hottest where they cross and along the circle.
        line_heat = np.clip(0.55 + 0.6 * lines + 0.2 * fire, 0, 1)
        # A little thickness on the strokes so they read as fire, not a drawing.
        density = np.clip(lines * 1.3 + blur(lines, 3) * 0.9 + bloom * 1.15 + fire * 0.95, 0, 1)
        flicker = 0.9 + 0.1 * math.sin(phase * 2)
        density = np.clip(density * flicker, 0, 1)

        heat = np.clip(0.30 + 0.62 * density + 0.22 * line_heat * lines, 0, 1)
        colour = ramp_lookup(ramp, heat)
        alpha = np.clip(density * 1.25, 0, 1) ** 0.85

        square = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frame_image = Image.fromarray(square, "RGBA").resize(
            (FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.LANCZOS,
        )
        frames.append(frame_image)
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
        "source": "d2r extract hd apocalypse pentagram particles",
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
