"""Render the Monastery Gate's own D2R wall for the Tamoe Highland ramp.

The monastery's outer gate is the ``facade1`` preset's north entrance.  D2R
builds it from two HD models in ``hd/env/model/act1/monastry``:

* ``act1_monastry_architecture/wall_entrance01_lod0.model`` - the gate wall:
  the pointed stone arch between its columns, the reliefs, the wall lamps and
  the orange tiled eaves;
* ``act1_monastry_architecture/entrance_threshold01_lod0.model`` - the round
  three-step threshold with the carved emblem in front of the arch.

The preset places the wall at x=265.5576, z=164.4966 mirrored on X (scale
x=-1) and the threshold at x=305.5, z=164.5, so their centres line up on the
same arch.  This tool bakes that placement with the classic D2 isometric
camera (yaw -45 degrees, 30 degree elevation) into one transparent sprite the
runtime draws in place of the old classic facade tiles.  The arch opening is
baked transparent and its pixel rectangle is recorded so the game's existing
``DoorMonasteryDoubleRight`` (token D8) sheet still fills the doorway.

Outputs:

* ``assets/d2survivors/objects/monastery-gate.png`` - the gatehouse sprite;
* ``src/app/d2survivors/d2-monastery-gate-assets.generated.ts`` - the sprite
  path, size, ground anchor and arch opening rectangle.

Usage:
    python tools/import_d2r_monastery_gate.py
    python tools/import_d2r_monastery_gate.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
import d2r_gr2  # noqa: E402
from build_cairn_stones_sheet import Obj, unwrap  # noqa: E402
from import_d2r_holy_shield import decode_texture  # noqa: E402

PROJECT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
ASSET_PATH = Path("assets/d2survivors/objects/monastery-gate.png")
GENERATED = PROJECT / "src" / "app" / "d2survivors" / "d2-monastery-gate-assets.generated.ts"

MODEL_ROOT = Path("hd/env/model/act1/monastry/act1_monastry_architecture")
#: Preset entities in hd/env/preset/act1/monastry/facade1.json.
WALL_MODEL = "wall_entrance01_lod0.model"
WALL_POS_X = 265.5576
WALL_POS_Z = 164.4966
WALL_SCALE_X = -1.0
THRESHOLD_MODEL = "entrance_threshold01_lod0.model"
THRESHOLD_POS_X = 305.5
THRESHOLD_POS_Z = 164.5
#: World point the gate's doorway is centred on, used to recenter both pieces.
GATE_CENTER_X = 285.4
GATE_Z = 164.5

#: Classic D2 isometric camera, matching the map's 2:1 tile backdrop.
VIEW_YAW_DEGREES = -45.0
VIEW_ELEVATION_DEGREES = 30.0
#: Backdrop pixels per D2R world unit: a 10-unit tile is a 160x80 D2 tile.
VIEW_SCALE = 10.0
SUPERSAMPLE = 2
MARGIN_PX = 12

TEXTURE_CACHE: dict[str, np.ndarray] = {}


class GateMesh:
    """One model mesh: geometry, UVs, material groups and normals."""

    def __init__(self, tree_mesh: Obj) -> None:
        vertices = unwrap(tree_mesh["PrimaryVertexData"]["Vertices"])
        raw = np.array([vertex["Position"] for vertex in vertices], dtype=np.float64)
        scale = np.where(raw[:, 3] > 0, np.exp2(raw[:, 3] / 32767.0 * 13.0), 1.0)
        self.positions = raw[:, :3] / 32767.0 * scale[:, None]
        normals = np.array([vertex["Normal"][:3] for vertex in vertices], dtype=np.float64) / 127.0
        self.normals = normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
        halves = np.array([vertex["TextureCoordinates0"] for vertex in vertices], dtype=np.uint16)
        self.uvs = np.frombuffer(halves.tobytes(), dtype="<f2").reshape(-1, 2).astype(np.float64)

        topology = tree_mesh["PrimaryTopology"]
        indices_key = "Indices16" if topology.get("Indices16") else "Indices"
        if indices_key == "Indices16":
            # Indices16 are unsigned in the file; the schema exposes them as
            # signed Int16, so mask values over 32767 back above the sign bit.
            indices = np.array(
                [int(entry["Int16"]) & 0xFFFF for entry in unwrap(topology[indices_key])],
                dtype=np.int64,
            )
            if indices.max(initial=0) >= len(self.positions):
                raise SystemExit("model index out of range for unsigned 16-bit table")
        else:
            indices = np.array(
                [entry["Int32"] for entry in unwrap(topology[indices_key])], dtype=np.int64
            )
        indices = indices.reshape(-1, 3)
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

    def place(self, offset_x: float, offset_z: float, scale_x: float = 1.0) -> None:
        self.positions[:, 0] = self.positions[:, 0] * scale_x + offset_x
        self.positions[:, 2] = self.positions[:, 2] + offset_z
        if scale_x < 0:
            self.normals[:, 0] *= -1.0


def load_meshes(source: Path, filename: str, offset_x: float, offset_z: float,
                scale_x: float = 1.0) -> list[GateMesh]:
    path = source / MODEL_ROOT / filename
    tree = d2r_gr2.parse_tree(d2r_gr2.Gr2File.read(path.read_bytes()))
    meshes = [GateMesh(mesh) for mesh in tree["Meshes"]]
    for mesh in meshes:
        mesh.place(offset_x, offset_z, scale_x)
    return meshes


def texture(source: Path, texture_path: str) -> np.ndarray:
    if texture_path not in TEXTURE_CACHE:
        relative = texture_path[len("data/"):] if texture_path.startswith("data/") else texture_path
        image = decode_texture(source / relative).convert("RGBA")
        TEXTURE_CACHE[texture_path] = np.asarray(image, dtype=np.float32) / 255.0
    return TEXTURE_CACHE[texture_path]


def sample_texture(image: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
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


def project(points: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Project world points to classic isometric pixels: right, up and depth."""
    yaw = math.radians(VIEW_YAW_DEGREES)
    elevation = math.radians(VIEW_ELEVATION_DEGREES)
    cos_yaw, sin_yaw = math.cos(yaw), math.sin(yaw)
    cos_elevation, sin_elevation = math.cos(elevation), math.sin(elevation)
    right = points[:, 0] * cos_yaw - points[:, 2] * sin_yaw
    forward = points[:, 0] * sin_yaw + points[:, 2] * cos_yaw
    up = points[:, 1] * cos_elevation - forward * sin_elevation
    depth = points[:, 1] * sin_elevation + forward * cos_elevation
    return right, up, depth


def render(source: Path) -> tuple[Image.Image, int, int]:
    wall = load_meshes(
        source, WALL_MODEL,
        WALL_POS_X - GATE_CENTER_X,
        WALL_POS_Z - GATE_Z,
        WALL_SCALE_X,
    )
    threshold = load_meshes(
        source, THRESHOLD_MODEL,
        THRESHOLD_POS_X - GATE_CENTER_X,
        THRESHOLD_POS_Z - GATE_Z,
    )
    meshes = wall + threshold

    all_points = np.concatenate([mesh.positions for mesh in meshes], axis=0)
    right, up, _ = project(all_points)
    min_right, max_right = float(right.min()), float(right.max())
    min_up, max_up = float(up.min()), float(up.max())
    width = int(math.ceil((max_right - min_right) * VIEW_SCALE)) + MARGIN_PX * 2
    height = int(math.ceil((max_up - min_up) * VIEW_SCALE)) + MARGIN_PX * 2
    pixel_scale = VIEW_SCALE * SUPERSAMPLE
    render_width = width * SUPERSAMPLE
    render_height = height * SUPERSAMPLE

    def to_pixels(x_right: np.ndarray, x_up: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        px = (x_right - min_right) * pixel_scale + MARGIN_PX * SUPERSAMPLE
        py = (max_up - x_up) * pixel_scale + MARGIN_PX * SUPERSAMPLE
        return px, py

    color = np.zeros((render_height, render_width, 3), dtype=np.float32)
    alpha = np.zeros((render_height, render_width), dtype=np.float32)
    depth_buffer = np.full((render_height, render_width), -1e9, dtype=np.float32)

    key = np.array([-0.45, 0.75, 0.55], dtype=np.float64)
    key /= np.linalg.norm(key)
    fill = np.array([0.35, 0.25, -0.8], dtype=np.float64)
    fill /= np.linalg.norm(fill)

    for mesh in meshes:
        px, py, depth = project(mesh.positions)
        x, y = to_pixels(px, py)
        for triangles, maps in mesh.groups:
            albedo_path = maps.get("AlbedoTexture")
            if not albedo_path:
                continue
            albedo = texture(source, albedo_path)
            orm = texture(source, maps["ORMTexture"]) if maps.get("ORMTexture") else None
            for triangle in triangles:
                i0, i1, i2 = triangle
                x0, y0, z0 = x[i0], y[i0], depth[i0]
                x1, y1, z1 = x[i1], y[i1], depth[i1]
                x2, y2, z2 = x[i2], y[i2], depth[i2]
                min_x = max(int(math.floor(min(x0, x1, x2))), 0)
                max_x = min(int(math.ceil(max(x0, x1, x2))), render_width - 1)
                min_y = max(int(math.floor(min(y0, y1, y2))), 0)
                max_y = min(int(math.ceil(max(y0, y1, y2))), render_height - 1)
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
                normal = (
                    w0[..., None] * mesh.normals[i0]
                    + w1[..., None] * mesh.normals[i1]
                    + w2[..., None] * mesh.normals[i2]
                )
                normal /= np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-9)
                u = w0 * mesh.uvs[i0, 0] + w1 * mesh.uvs[i1, 0] + w2 * mesh.uvs[i2, 0]
                v = w0 * mesh.uvs[i0, 1] + w1 * mesh.uvs[i1, 1] + w2 * mesh.uvs[i2, 1]
                texel = sample_texture(albedo, u, v)
                shade = (
                    0.45
                    + 0.8 * np.clip(normal @ key, 0.0, 1.0)
                    + 0.22 * np.clip(normal @ fill, 0.0, 1.0)
                )
                if orm is not None:
                    ambient_occlusion = sample_texture(orm, u, v)[..., 0]
                    shade = shade * (0.6 + 0.4 * ambient_occlusion)
                rgb = np.clip(texel[..., :3] * shade[..., None], 0.0, 1.0) ** 0.85
                color_slice = color[min_y:max_y + 1, min_x:max_x + 1]
                color_slice[mask] = rgb[mask]
                alpha_slice = alpha[min_y:max_y + 1, min_x:max_x + 1]
                alpha_slice[mask] = 1.0
                depth_slice[mask] = z[mask]

    premultiplied = np.concatenate([color * alpha[..., None], alpha[..., None]], axis=-1)
    premultiplied = premultiplied.reshape(
        height, SUPERSAMPLE, width, SUPERSAMPLE, 4
    ).mean(axis=(1, 3))
    out_alpha = premultiplied[..., 3:4]
    out_rgb = premultiplied[..., :3] / np.maximum(out_alpha, 1e-6)
    rgba = np.concatenate(
        [np.clip(out_rgb, 0.0, 1.0), np.clip(out_alpha, 0.0, 1.0)], axis=-1
    )
    image = Image.fromarray((rgba * 255.0 + 0.5).astype(np.uint8), "RGBA")

    anchor_right, anchor_up, _ = project(np.array([[0.0, 0.0, 0.0]]))
    anchor_x, anchor_y = to_pixels(anchor_right, anchor_up)
    return image, int(round(float(anchor_x[0]) / SUPERSAMPLE)), int(round(float(anchor_y[0]) / SUPERSAMPLE))


def arch_opening(image: Image.Image) -> tuple[int, int, int, int]:
    """Bounding box of the transparent doorway hole inside the wall."""
    alpha = np.asarray(image.convert("RGBA"))[..., 3]
    height, width = alpha.shape
    transparent = alpha < 24
    # The doorway is the largest transparent region that does not touch the
    # outer border.  It is sealed at its foot by the round threshold.
    seen = np.zeros_like(transparent, dtype=bool)
    best: tuple[int, int, int, int, int] | None = None
    for start_y, start_x in zip(*np.where(transparent)):
        if seen[start_y, start_x]:
            continue
        queue = deque([(int(start_y), int(start_x))])
        seen[start_y, start_x] = True
        count = 0
        min_x = max_x = int(start_x)
        min_y = max_y = int(start_y)
        touches_border = False
        while queue:
            y, x = queue.popleft()
            count += 1
            min_x = min(min_x, x)
            max_x = max(max_x, x)
            min_y = min(min_y, y)
            max_y = max(max_y, y)
            if x == 0 or y == 0 or x == width - 1 or y == height - 1:
                touches_border = True
            for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= ny < height and 0 <= nx < width and transparent[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    queue.append((ny, nx))
        if touches_border or count < 200:
            continue
        if best is None or count > best[0]:
            best = (count, min_x, min_y, max_x, max_y)
    if best is None:
        raise SystemExit("could not find the doorway hole in the rendered gate")
    _, min_x, min_y, max_x, max_y = best
    # The transparent region is the through-view of the tunnel; the door sits
    # in the front plane, so its rectangle also covers the visible inner reveal
    # of the arch on the right and below the pointed head.
    return min_x - 14, min_y - 10, max_x - min_x + 46, max_y - min_y + 25


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="the D2R extract's data folder")
    args = parser.parse_args()

    image, anchor_x, anchor_y = render(args.source)
    arch_x, arch_y, arch_width, arch_height = arch_opening(image)
    # The preset wall runs along the opposite isometric diagonal to the
    # facade1 ground map, so mirror the sprite and its anchor/arch to lie
    # parallel to the wall and its ramp.
    image = ImageOps.mirror(image)
    anchor_x = image.width - anchor_x
    arch_x = image.width - arch_x - arch_width
    output = PROJECT / "src" / ASSET_PATH
    output.parent.mkdir(parents=True, exist_ok=True)
    image.save(output, "PNG", optimize=True)

    GENERATED.write_text(
        "// Generated by tools/import_d2r_monastery_gate.py. Do not edit by hand.\n"
        "// The Monastery Gate's D2R HD wall_entrance01 arch and its round\n"
        "// entrance_threshold01 steps, rendered in the classic isometric view.\n\n"
        "export const D2_MONASTERY_GATE_ART = {\n"
        f'  path: "{ASSET_PATH.as_posix()}",\n'
        f"  width: {image.width},\n"
        f"  height: {image.height},\n"
        f"  anchorX: {anchor_x},\n"
        f"  anchorY: {anchor_y},\n"
        "  arch: {\n"
        f"    x: {arch_x},\n"
        f"    y: {arch_y},\n"
        f"    width: {arch_width},\n"
        f"    height: {arch_height},\n"
        "  },\n"
        "} as const;\n",
        encoding="utf-8",
    )
    print(
        f"{ASSET_PATH.as_posix()}: {image.width}x{image.height} sprite, "
        f"anchor ({anchor_x},{anchor_y}), arch "
        f"({arch_x},{arch_y},{arch_width}x{arch_height})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
