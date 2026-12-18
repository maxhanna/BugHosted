"""Build the Cairn Stones' animated sprite sheet from the original D2R HD art.

The extract's ``hd/objects/env_stone`` folder ships the five marked stones
(``stone_alpha``, ``stone_beta``, ``stone_gamma``, ``stone_delta``,
``stone_lambda``) and the unmarked sixth (``stone_theta``) as Granny models,
their textures and their animation timelines:

* mesh render layer 1 is the standing rock itself;
* mesh render layer 16 is the stone-cut rune, shown while the stone sleeps
  (the game's ``Neutral`` state);
* mesh render layer 8 is the glowing rune, textured with
  ``StoneEmissives_alb.texture``, shown while the stone burns
  (``Operating`` / ``Opened``). The ``Operating`` timeline ramps the rune's
  emissive material from 0 to 3 over 2 seconds, so this tool bakes that ramp
  into twelve frames, with the original glyph UVs and textures.

Each model is yawed so its glowing rune faces the camera, then rasterised at
3x supersampling with its own albedo and ORM (ambient-occlusion) textures.

Outputs:

* ``assets/d2survivors/objects/cairn-stones.png`` - six columns (one per
  stone) by thirteen rows: row 0 is the unlit stone with its carved rune,
  rows 1..12 are the lit ignition frames;
* ``src/app/d2survivors/d2-cairn-stones-assets.generated.ts`` - its path,
  cell size, row/frame layout and the stone's anchor within a cell.

Usage:
    python tools/build_cairn_stones_sheet.py
    python tools/build_cairn_stones_sheet.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

import d2r_gr2
from d2r_gr2 import Obj, Variant
from import_d2r_holy_shield import decode_texture

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
ASSET_PATH = Path("assets/d2survivors/objects/cairn-stones.png")
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-cairn-stones-assets.generated.ts"

#: The cell every stone is drawn in.
CELL_WIDTH = 128
CELL_HEIGHT = 224
#: The unlit row, then the ignition frames under it.
NEUTRAL_ROW = 0
LIT_FIRST_ROW = 1
LIT_FRAMES = 12
STONES = 6
#: The Operating timeline's emissive ramp length in seconds.
IGNITE_SECONDS = 2.0

#: The six object models, in objects.txt order (StoneAlpha .. StoneTheta).
STONE_MODELS = (
    "stone_alpha",
    "stone_beta",
    "stone_gamma",
    "stone_delta",
    "stone_lambda",
    "stone_theta",
)

#: Render settings: a slight downward look at the rune face, like D2R's view.
SUPERSAMPLE = 3
PIXELS_PER_UNIT = 11.0
ANCHOR_BOTTOM = 212
VIEW_ELEVATION_DEGREES = 18.0

#: Material emission at the end of the Operating ramp.
EMISSIVE_PEAK = 3.0
EMISSIVE_GAIN = 0.42
EMISSION_TINT = np.array([0.74, 0.94, 1.0], dtype=np.float32)
BLOOM_GAIN = 1.05
BLOOM_ALPHA = 0.85
BLOOM_COLOUR = np.array([0.32, 0.78, 1.0], dtype=np.float32)

TEXTURE_CACHE: dict[str, np.ndarray] = {}


def unwrap(value):
    """Follow Granny variant wrappers to the value inside."""
    while isinstance(value, Variant):
        value = value.obj
    return value


class StoneMesh:
    """One model mesh: geometry, UVs, material groups and render layer."""

    def __init__(self, tree_mesh: Obj) -> None:
        vertices = unwrap(tree_mesh["PrimaryVertexData"]["Vertices"])
        raw = np.array([vertex["Position"] for vertex in vertices], dtype=np.float64)
        scale = np.where(raw[:, 3] > 0, np.exp2(raw[:, 3] / 32767.0 * 13.0), 1.0)
        self.positions = raw[:, :3] / 32767.0 * scale[:, None]
        normals = np.array([vertex["Normal"][:3] for vertex in vertices], dtype=np.float64) / 127.0
        self.normals = normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
        halves = np.array([vertex["TextureCoordinates0"] for vertex in vertices], dtype=np.uint16)
        self.uvs = np.frombuffer(halves.tobytes(), dtype="<f2").reshape(-1, 2).astype(np.float64)

        extension = unwrap(tree_mesh.get("ExtendedData"))
        fields = extension.f if isinstance(extension, Obj) else {}
        self.layer = int(fields.get("meshRenderLayer", 1))

        topology = tree_mesh["PrimaryTopology"]
        indices_key = "Indices16" if topology.get("Indices16") else "Indices"
        index_field = "Int16" if indices_key == "Indices16" else "Int32"
        indices = np.array(
            [entry[index_field] for entry in unwrap(topology[indices_key])], dtype=np.int64
        ).reshape(-1, 3)
        self.groups: list[tuple[np.ndarray, dict[str, str]]] = []
        for group in unwrap(topology.get("Groups")) or []:
            first = group.get("TriFirst", 0)
            count = group.get("TriCount", 0)
            material = tree_mesh["MaterialBindings"][group.get("MaterialIndex", 0)]["Material"]
            maps: dict[str, str] = {}
            for entry in unwrap(material.get("Maps")) or []:
                texture = unwrap((entry.get("Map") or {}).get("Texture"))
                if texture is not None:
                    maps[entry.get("Usage")] = unwrap(texture.get("FromFileName"))
            self.groups.append((indices[first:first + count], maps))

    def rotate_y(self, angle: float) -> None:
        cosine, sine = math.cos(angle), math.sin(angle)
        for attribute in ("positions", "normals"):
            array = getattr(self, attribute).copy()
            array[:, 0] = getattr(self, attribute)[:, 0] * cosine + getattr(self, attribute)[:, 2] * sine
            array[:, 2] = -getattr(self, attribute)[:, 0] * sine + getattr(self, attribute)[:, 2] * cosine
            setattr(self, attribute, array)


def load_meshes(source: Path, stone: str) -> list[StoneMesh]:
    path = source / "hd" / "objects" / "env_stone" / stone / "model" / "torso_lod0.model"
    tree = d2r_gr2.parse_tree(d2r_gr2.Gr2File.read(path.read_bytes()))
    return [StoneMesh(mesh) for mesh in tree["Meshes"]]


def texture(source: Path, texture_path: str) -> np.ndarray:
    """Decode one D2R texture and cache it as float RGBA."""
    if texture_path not in TEXTURE_CACHE:
        relative = texture_path[len("data/"):] if texture_path.startswith("data/") else texture_path
        image = decode_texture(source / relative).convert("RGBA")
        TEXTURE_CACHE[texture_path] = np.asarray(image, dtype=np.float32) / 255.0
    return TEXTURE_CACHE[texture_path]


def sample_texture(image: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Bilinear sample of a float texture array at UV coordinates."""
    height, width, _ = image.shape
    x = np.clip(u % 1.0, 0.0, 0.999999) * width - 0.5
    y = np.clip(v % 1.0, 0.0, 0.999999) * height - 0.5
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    fx = (x - x0)[..., None]
    fy = (y - y0)[..., None]
    x0m = np.clip(x0, 0, width - 1)
    y0m = np.clip(y0, 0, height - 1)
    x1m = np.clip(x0 + 1, 0, width - 1)
    y1m = np.clip(y0 + 1, 0, height - 1)
    top = image[y0m, x0m] * (1 - fx) + image[y0m, x1m] * fx
    bottom = image[y1m, x0m] * (1 - fx) + image[y1m, x1m] * fx
    return top * (1 - fy) + bottom * fy


def project(points, center, scale, width, height, anchor_y_min, elevation_deg):
    """Orthographic projection looking along -Z, with a downward tilt."""
    elevation = math.radians(elevation_deg)
    relative = points - center
    x = width * 0.5 + relative[:, 0] * scale
    y = anchor_y_min - (
        relative[:, 1] * math.cos(elevation) - relative[:, 2] * math.sin(elevation)
    ) * scale
    depth = relative[:, 1] * math.sin(elevation) + relative[:, 2] * math.cos(elevation)
    return x, y, depth


def render_layer(
    source: Path,
    meshes: list[StoneMesh],
    layer: int,
    center: np.ndarray,
    *,
    emissive: bool = False,
    width: int = CELL_WIDTH * SUPERSAMPLE,
    height: int = CELL_HEIGHT * SUPERSAMPLE,
):
    """Rasterise one mesh render layer, returning colour, alpha and emission."""
    color = np.zeros((height, width, 3), dtype=np.float32)
    alpha = np.zeros((height, width), dtype=np.float32)
    emission = np.zeros((height, width, 3), dtype=np.float32)
    depth_buffer = np.full((height, width), -1e9, dtype=np.float32)

    # Key light from upper-left front, with a soft fill from the right.
    key = np.array([-0.45, 0.75, 0.55], dtype=np.float64)
    key /= np.linalg.norm(key)
    fill = np.array([0.35, 0.25, -0.8], dtype=np.float64)
    fill /= np.linalg.norm(fill)

    for mesh in meshes:
        if mesh.layer != layer:
            continue
        x, y, depth = project(
            mesh.positions, center, PIXELS_PER_UNIT * SUPERSAMPLE,
            width, height, ANCHOR_BOTTOM * SUPERSAMPLE, VIEW_ELEVATION_DEGREES,
        )
        for triangles, maps in mesh.groups:
            albedo_path = maps.get("AlbedoTexture")
            if not albedo_path:
                continue
            albedo = texture(source, albedo_path)
            orm = texture(source, maps["ORMTexture"]) if maps.get("ORMTexture") else None
            for triangle in triangles:
                x0, y0, z0 = x[triangle[0]], y[triangle[0]], depth[triangle[0]]
                x1, y1, z1 = x[triangle[1]], y[triangle[1]], depth[triangle[1]]
                x2, y2, z2 = x[triangle[2]], y[triangle[2]], depth[triangle[2]]
                min_x = max(int(math.floor(min(x0, x1, x2))), 0)
                max_x = min(int(math.ceil(max(x0, x1, x2))), width - 1)
                min_y = max(int(math.floor(min(y0, y1, y2))), 0)
                max_y = min(int(math.ceil(max(y0, y1, y2))), height - 1)
                if min_x > max_x or min_y > max_y:
                    continue
                area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
                if abs(area) < 1e-9:
                    continue
                grid_x, grid_y = np.meshgrid(
                    np.arange(min_x, max_x + 1, dtype=np.float64) + 0.5,
                    np.arange(min_y, max_y + 1, dtype=np.float64) + 0.5,
                )
                w0 = ((x1 - grid_x) * (y2 - grid_y) - (x2 - grid_x) * (y1 - grid_y)) / area
                w1 = ((x2 - grid_x) * (y0 - grid_y) - (x0 - grid_x) * (y2 - grid_y)) / area
                w2 = 1.0 - w0 - w1
                inside = (w0 >= -1e-5) & (w1 >= -1e-5) & (w2 >= -1e-5)
                if not inside.any():
                    continue
                z = w0 * z0 + w1 * z1 + w2 * z2
                depth_slice = depth_buffer[min_y:max_y + 1, min_x:max_x + 1]
                mask = inside & (z > depth_slice + 1e-5)
                if not mask.any():
                    continue

                index0, index1, index2 = triangle
                normal = (
                    w0[..., None] * mesh.normals[index0]
                    + w1[..., None] * mesh.normals[index1]
                    + w2[..., None] * mesh.normals[index2]
                )
                normal /= np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-9)
                u = w0 * mesh.uvs[index0, 0] + w1 * mesh.uvs[index1, 0] + w2 * mesh.uvs[index2, 0]
                v = w0 * mesh.uvs[index0, 1] + w1 * mesh.uvs[index1, 1] + w2 * mesh.uvs[index2, 1]
                texel = sample_texture(albedo, u, v)
                shade = (
                    0.38
                    + 0.85 * np.clip(normal @ key, 0.0, 1.0)
                    + 0.22 * np.clip(normal @ fill, 0.0, 1.0)
                )
                if orm is not None:
                    ambient_occlusion = sample_texture(orm, u, v)[..., 0]
                    shade = shade * (0.55 + 0.45 * ambient_occlusion)
                rgb = texel[..., :3] * shade[..., None]
                if emissive:
                    bright = np.clip(texel[..., :3].max(axis=-1) * 1.4 - 0.35, 0.0, 1.0) ** 1.5
                    rgb = rgb * (1.0 - bright[..., None] * 0.75)
                    emitted = texel[..., :3] * bright[..., None]
                    emission_slice = emission[min_y:max_y + 1, min_x:max_x + 1]
                    emission_slice[mask] = np.maximum(emission_slice[mask], emitted[mask])

                color_slice = color[min_y:max_y + 1, min_x:max_x + 1]
                color_slice[mask] = rgb[mask]
                alpha_slice = alpha[min_y:max_y + 1, min_x:max_x + 1]
                alpha_slice[mask] = 1.0
                depth_slice[mask] = z[mask]

    return color, alpha, emission


def align_to_rune(meshes: list[StoneMesh]) -> None:
    """Yaw a stone about Y so its glowing rune faces the camera."""
    glow = next((mesh for mesh in meshes if mesh.layer == 8), None)
    if glow is None or not len(glow.normals):
        return
    normal = glow.normals.mean(axis=0)
    angle = -math.atan2(normal[0], normal[2])
    for mesh in meshes:
        mesh.rotate_y(angle)


def composite_over(back_rgb, back_alpha, front_rgb, front_alpha):
    """Straight-alpha composite of one buffer over another."""
    out_alpha = front_alpha + back_alpha * (1.0 - front_alpha)
    numerator = (
        front_rgb * front_alpha[..., None]
        + back_rgb * back_alpha[..., None] * (1.0 - front_alpha[..., None])
    )
    out_rgb = numerator / np.maximum(out_alpha[..., None], 1e-6)
    return out_rgb.astype(np.float32), out_alpha.astype(np.float32)


def downsample(rgb: np.ndarray, alpha: np.ndarray) -> Image.Image:
    """Box-filter the supersampled buffer into one sprite cell."""
    height, width, _ = rgb.shape
    premultiplied = np.concatenate([rgb * alpha[..., None], alpha[..., None]], axis=-1)
    premultiplied = premultiplied.reshape(
        height // SUPERSAMPLE, SUPERSAMPLE, width // SUPERSAMPLE, SUPERSAMPLE, 4
    ).mean(axis=(1, 3))
    out_alpha = premultiplied[..., 3:4]
    out_rgb = premultiplied[..., :3] / np.maximum(out_alpha, 1e-6)
    rgba = np.concatenate([np.clip(out_rgb, 0.0, 1.0), np.clip(out_alpha, 0.0, 1.0)], axis=-1)
    return Image.fromarray((rgba * 255.0 + 0.5).astype(np.uint8), "RGBA")


def blurred_emission(emission: np.ndarray) -> np.ndarray:
    """Two soft halo masks around the rune, kept at supersampled resolution."""
    strength = np.clip(emission.max(axis=-1) * 255.0, 0.0, 255.0).astype(np.uint8)
    mask = Image.fromarray(strength, "L")
    near = np.asarray(
        mask.filter(ImageFilter.GaussianBlur(3 * SUPERSAMPLE)), dtype=np.float32
    ) / 255.0
    far = np.asarray(
        mask.filter(ImageFilter.GaussianBlur(9 * SUPERSAMPLE)), dtype=np.float32
    ) / 255.0
    return near * 0.45 + far * 0.55


def build_stone(source: Path, stone: str):
    """Render a stone's unlit cell and its lit ignition frames."""
    meshes = load_meshes(source, stone)
    align_to_rune(meshes)
    rock_mesh = next(mesh for mesh in meshes if mesh.layer == 1)
    positions = rock_mesh.positions
    center = np.array([
        (positions[:, 0].min() + positions[:, 0].max()) * 0.5,
        positions[:, 1].min(),
        (positions[:, 2].min() + positions[:, 2].max()) * 0.5,
    ])

    rock_rgb, rock_alpha, _ = render_layer(source, meshes, 1, center)
    neutral_rgb, neutral_alpha = rock_rgb, rock_alpha
    if any(mesh.layer == 16 for mesh in meshes):
        cut_rgb, cut_alpha, _ = render_layer(source, meshes, 16, center)
        neutral_rgb, neutral_alpha = composite_over(rock_rgb, rock_alpha, cut_rgb, cut_alpha)
    neutral = downsample(neutral_rgb, neutral_alpha)

    lit_frames: list[Image.Image] = []
    if any(mesh.layer == 8 for mesh in meshes):
        glow_rgb, glow_alpha, emission = render_layer(source, meshes, 8, center, emissive=True)
        base_rgb, base_alpha = composite_over(rock_rgb, rock_alpha, glow_rgb, glow_alpha)
        halo = blurred_emission(emission)
        for frame in range(LIT_FRAMES):
            progress = frame / (LIT_FRAMES - 1)
            intensity = EMISSIVE_PEAK * progress
            rgb = base_rgb + emission * (intensity * EMISSIVE_GAIN) * EMISSION_TINT
            rgb = rgb + halo[..., None] * BLOOM_COLOUR * (BLOOM_GAIN * progress)
            frame_alpha = np.maximum(base_alpha, np.clip(halo * (BLOOM_ALPHA * progress), 0.0, 1.0))
            lit_frames.append(downsample(np.clip(rgb, 0.0, 1.0), frame_alpha))
    return neutral, lit_frames


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="the D2R extract's data folder")
    args = parser.parse_args()

    rows = 1 + LIT_FRAMES
    sheet = Image.new("RGBA", (CELL_WIDTH * STONES, CELL_HEIGHT * rows), (0, 0, 0, 0))
    for index, stone in enumerate(STONE_MODELS):
        neutral, lit_frames = build_stone(args.source, stone)
        sheet.alpha_composite(neutral, (index * CELL_WIDTH, NEUTRAL_ROW * CELL_HEIGHT))
        for frame, image in enumerate(lit_frames):
            sheet.alpha_composite(
                image, (index * CELL_WIDTH, (LIT_FIRST_ROW + frame) * CELL_HEIGHT)
            )
        print(f"{stone}: unlit + {len(lit_frames)} lit frames")

    output = PROJECT_ROOT / "src" / ASSET_PATH
    output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output, "PNG", optimize=True)

    lines = [
        "// Generated by tools/build_cairn_stones_sheet.py. Do not edit by hand.",
        "// The Cairn Stones of the Stony Field, rendered from D2R's HD objects:",
        "// row 0 is each unlit stone with its carved rune, rows 1..12 the original",
        "// 2-second emissive ignition ramp that lights the rune.",
        "",
        "export const D2_CAIRN_STONES_ART = {",
        f'  path: "{ASSET_PATH.as_posix()}",',
        f"  frameWidth: {CELL_WIDTH},",
        f"  frameHeight: {CELL_HEIGHT},",
        f"  stones: {STONES},",
        f"  neutralRow: {NEUTRAL_ROW},",
        f"  litFirstRow: {LIT_FIRST_ROW},",
        f"  litFrames: {LIT_FRAMES},",
        f"  igniteSeconds: {IGNITE_SECONDS},",
        f"  anchorX: {CELL_WIDTH // 2},",
        f"  anchorY: {CELL_HEIGHT},",
        "} as const;",
        "",
    ]
    GENERATED.write_text("\n".join(lines), encoding="utf-8")
    print(f"cairn stones: {STONES} stones, {rows} rows, {CELL_WIDTH}x{CELL_HEIGHT} cells"
          f" -> {ASSET_PATH.as_posix()} ({sheet.width}x{sheet.height})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
