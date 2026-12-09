"""Bake Miasma Chain's tether from the art the D2R extract ships for it.

`hd/missiles/miasma_chains.json` names its particle system, and that system
draws the chain from `vfx/textures/graphic/T_FX_warlock_chain01.texture`: one
long band of thorned links, meant to repeat along the tether.  The miasma that
hangs off it comes from the same system's plasma noise, and the ChaosMissile
gradient is the colour ramp those particles share with Miasma Bolt and Abyss.

The band is baked at its own size so the game can repeat it as a pattern along
the arc: the links keep their real shape and their real spacing.

    missiles/d2-miasma-chain/0000.webp ...    the frame strip
    missiles/manifest.json                    (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_miasma_chain.py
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

RUNTIME_ID = "d2-miasma-chain"
FRAME_WIDTH = 1024
FRAME_HEIGHT = 128
FRAME_COUNT = 6

TEXTURE_DIR = ("hd", "vfx", "textures")
TEXTURES = {
    "chain": ("graphic", "T_FX_warlock_chain01.texture"),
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
    size = (FRAME_WIDTH, FRAME_HEIGHT)
    ramp = chaos_ramp(source)
    chain = sample(source, "chain", size).convert("L")
    chain = unit(np.asarray(chain)) ** 0.85
    plasma = unit(np.asarray(sample(source, "plasma", size).convert("L")))

    # Silver links with a white-hot core, cold miasma hanging off their thorns.
    core = np.clip(chain ** 2.2, 0, 1)
    halo = np.clip(blur(chain, 5) * 1.35, 0, 1)
    silver = np.array([214.0, 222.0, 236.0])
    miasma = ramp_lookup(ramp, 0.62)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        drift = int(round(FRAME_WIDTH * frame / FRAME_COUNT))
        wisp = np.roll(plasma, drift, axis=1) * chain * (0.12 + 0.06 * math.sin(phase))
        # The miasma pulses along the chain instead of the links moving.
        pulse = 0.85 + 0.15 * math.sin(phase)

        colour = (silver[None, None, :] * chain[..., None]
                  + np.array([36.0, 24.0, 60.0]) * miasma[None, None, :] * halo[..., None] * 0.5
                  + np.array([255.0, 255.0, 255.0]) * (core * 0.5)[..., None]
                  + miasma[None, None, :] * wisp[..., None] * 0.9)
        alpha = np.clip(chain * 0.95 + halo * 0.28 * pulse + wisp * 0.5, 0, 1)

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
        "source": "d2r extract hd warlock chain particles",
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
