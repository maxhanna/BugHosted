"""Shared helpers for the D2R particle-texture missile bakers.

Flame Wave, Apocalypse, Abyss and Miasma Chain each paint their frames from
textures in the D2R extract.  They share the same plumbing: decode a texture,
stretch it to 0..1, sample a gradient row, look up colours on that ramp, blur a
mask, then write the WebP strip, the manifest entry and the runtime frame
table.  Each tool keeps only its own texture list, sizes and bake recipe.

Usage is through the tools, for example:

    python tools/import_d2r_apocalypse.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from import_d2r_holy_shield import decode_texture
from import_d2r_missiles import ASSET_ROOT, DEFAULT_FRAME_MS, write_generated_ts

DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
TEXTURE_DIR = ("hd", "vfx", "textures")


def unit(array: np.ndarray) -> np.ndarray:
    """One texture sample as 0..1, with its own black point stretched out."""
    array = array.astype(np.float64) / 255.0
    return (array - array.min()) / max(1e-6, array.max() - array.min())


def sample(source: Path, relative: tuple[str, ...], size: tuple[int, int] | None = None) -> Image.Image:
    """A VFX texture, decoded and optionally stretched to the bake's size."""
    image = decode_texture(source.joinpath(*TEXTURE_DIR, *relative))
    return image if size is None else image.resize(size, Image.Resampling.LANCZOS)


def load_gray(source: Path, relative: tuple[str, ...], size: tuple[int, int]) -> np.ndarray:
    """A VFX texture's shape, which its masks keep in RGB rather than alpha."""
    image = sample(source, relative).convert("L").resize(size, Image.Resampling.LANCZOS)
    return unit(np.asarray(image))


def load_alpha(source: Path, relative: tuple[str, ...], size: tuple[int, int]) -> np.ndarray:
    """A decal's shape when it keeps its art in the alpha channel."""
    return unit(np.asarray(sample(source, relative, size).convert("RGBA"))[..., 3])


def load_ramp(source: Path, relative: tuple[str, ...]) -> np.ndarray:
    """A gradient map's colours, sampled across its own middle row."""
    gradient = decode_texture(source.joinpath(*TEXTURE_DIR, *relative))
    return np.asarray(gradient.convert("RGB"), dtype=np.float64)[gradient.height // 2]


def ramp_lookup(stops: np.ndarray, values: np.ndarray) -> np.ndarray:
    """Colour each 0..1 value from the gradient row, interpolating between texels."""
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


def write_frames(
    frames: list[Image.Image],
    runtime_id: str,
    *,
    source: str,
    texture_set: list[str],
    frame_duration_ms: int = DEFAULT_FRAME_MS,
) -> dict:
    """Write the WebP strip and return its manifest entry."""
    output = ASSET_ROOT / runtime_id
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
        "frameDirectory": runtime_id,
        "frameDurationMs": frame_duration_ms,
        "source": source,
        "textureSet": texture_set,
    }


def publish(
    frames: list[Image.Image],
    runtime_id: str,
    *,
    source: str,
    texture_set: list[str],
    frame_duration_ms: int = DEFAULT_FRAME_MS,
) -> dict:
    """Write the strip, add its manifest entry and refresh the runtime frame table."""
    entry = write_frames(
        frames,
        runtime_id,
        source=source,
        texture_set=texture_set,
        frame_duration_ms=frame_duration_ms,
    )
    manifest_path = ASSET_ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    manifest[runtime_id] = entry
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    write_generated_ts(manifest)

    print(f"{runtime_id}: {entry['frames']} frames {entry['width']}x{entry['height']} -> {ASSET_ROOT / runtime_id}")
    print(f"manifest: {manifest_path}")
    return entry
