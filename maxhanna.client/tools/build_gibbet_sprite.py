"""Render Deckard Cain's gibbet (cage) from the original D2R HD object.

The extract's ``hd/objects/env_manmade/gibbet`` ships the Strangler's gibbet
from Tristram as a skinned Granny model: a wooden post with a pulley arm, the
hanging iron cage, and Deckard Cain's own model bound inside the cage.  Its
``Neutral`` clip is the cage hanging still.  This tool bakes that resting
silhouette as one sprite, at the D2R isometric camera, so the cage stands in
Tristram the way the original draws it.  Cain's mesh is not baked in: the game
draws its animated Cain NPC inside the cage, behind the bars, so he can move
and face the hero.

Only the object's own parts are rendered (render layer 1: post, pulley arm,
rope reel, crank and cage).  Layer 2 holds Cain.  The model is yawed so the
post stands on the left and the cage hangs to its right, square to the camera.

Outputs:

* ``assets/d2survivors/objects/gibbet.png`` - the cage sprite, transparent;
* ``src/app/d2survivors/d2-gibbet-assets.generated.ts`` - its path, cell size,
  the post's ground anchor within the cell and the cage box (art pixels) where
  Cain is drawn behind the bars.

Usage:
    python tools/build_gibbet_sprite.py
    python tools/build_gibbet_sprite.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_cairn_stones_sheet as cairn  # noqa: E402
from build_cairn_stones_sheet import StoneMesh, downsample, project, sample_texture, texture, unwrap

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path("D:/d2r extract/data")
ASSET_PATH = Path("assets/d2survivors/objects/gibbet.png")
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-gibbet-assets.generated.ts"
MODEL = Path("hd/objects/env_manmade/gibbet/model/torso_lod0.model")

SUPERSAMPLE = cairn.SUPERSAMPLE
#: Art pixels per model unit; a Cain-height of 6.4 units is about 77 pixels.
PIXELS_PER_UNIT = 12.0
CELL_WIDTH = 240
CELL_HEIGHT = 230
ANCHOR_X = 110
ANCHOR_Y = 210
VIEW_ELEVATION_DEGREES = 18.0
#: Turn the object so the post stands left and the cage hangs right, facing us.
VIEW_YAW_DEGREES = 90.0
#: Render layer 1 is the gibbet itself; layer 2 is Cain's bound model.
OBJECT_LAYERS = (1,)
#: The cage mesh's albedo names it apart from post and rope.
CAGE_ALBEDO = "gibbet_cage_alb"


def rotate_y(points: np.ndarray, degrees: float) -> None:
    angle = math.radians(degrees)
    cosine, sine = math.cos(angle), math.sin(angle)
    x = points[:, 0].copy()
    z = points[:, 2].copy()
    points[:, 0] = x * cosine + z * sine
    points[:, 2] = -x * sine + z * cosine


def load_meshes(source: Path) -> list[StoneMesh]:
    tree = cairn.d2r_gr2.parse_tree(cairn.d2r_gr2.Gr2File.read((source / MODEL).read_bytes()))
    meshes = [StoneMesh(mesh) for mesh in unwrap(tree["Meshes"])]
    for mesh in meshes:
        rotate_y(mesh.positions, VIEW_YAW_DEGREES)
        rotate_y(mesh.normals, VIEW_YAW_DEGREES)
    return meshes


def is_cage(mesh: StoneMesh) -> bool:
    return any(map_entry.get("AlbedoTexture", "").find(CAGE_ALBEDO) >= 0
               for _, map_entry in mesh.groups)


def render(source: Path, meshes: list[StoneMesh]) -> Image.Image:
    width = CELL_WIDTH * SUPERSAMPLE
    height = CELL_HEIGHT * SUPERSAMPLE
    color = np.zeros((height, width, 3), dtype=np.float32)
    alpha = np.zeros((height, width), dtype=np.float32)
    depth_buffer = np.full((height, width), -1e9, dtype=np.float32)
    key = np.array([-0.45, 0.75, 0.55], dtype=np.float64)
    key /= np.linalg.norm(key)
    fill = np.array([0.35, 0.25, -0.8], dtype=np.float64)
    fill /= np.linalg.norm(fill)
    center = np.array([0.0, 0.0, 0.0])

    for mesh in meshes:
        if mesh.layer not in OBJECT_LAYERS:
            continue
        x, y, depth = project(
            mesh.positions, center, PIXELS_PER_UNIT * SUPERSAMPLE,
            width, height, ANCHOR_Y * SUPERSAMPLE, VIEW_ELEVATION_DEGREES,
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
                color[min_y:max_y + 1, min_x:max_x + 1][mask] = rgb[mask]
                alpha[min_y:max_y + 1, min_x:max_x + 1][mask] = 1.0
                depth_slice[mask] = z[mask]

    return downsample(color, alpha)


def cage_box(meshes: list[StoneMesh]) -> tuple[int, int, int, int]:
    """The hanging cage's box in art pixels, for clipping Cain behind the bars."""
    cages = [mesh for mesh in meshes if mesh.layer in OBJECT_LAYERS and is_cage(mesh)]
    if not cages:
        raise SystemExit("the gibbet model has no cage mesh")
    left = top = math.inf
    right = bottom = -math.inf
    for mesh in cages:
        x, y, _ = project(
            mesh.positions, np.array([0.0, 0.0, 0.0]), PIXELS_PER_UNIT,
            CELL_WIDTH, CELL_HEIGHT, ANCHOR_Y, VIEW_ELEVATION_DEGREES,
        )
        left = min(left, float(x.min()))
        right = max(right, float(x.max()))
        top = min(top, float(y.min()))
        bottom = max(bottom, float(y.max()))
    left_i = math.floor(left)
    top_i = math.floor(top)
    return left_i, top_i, math.ceil(right) - left_i, math.ceil(bottom) - top_i


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="the D2R extract's data folder")
    args = parser.parse_args()

    meshes = load_meshes(args.source)
    sprite = render(args.source, meshes)
    output = PROJECT_ROOT / "src" / ASSET_PATH
    output.parent.mkdir(parents=True, exist_ok=True)
    sprite.save(output, "PNG", optimize=True)
    left, top, width, height = cage_box(meshes)

    lines = [
        "// Generated by tools/build_gibbet_sprite.py. Do not edit by hand.",
        "// Deckard Cain's gibbet from Tristram, rendered from D2R's HD object:",
        "// the post and the hanging iron cage on the isometric camera. Cain is",
        "// drawn at runtime inside the cage box, behind the bars.",
        "",
        "export const D2_GIBBET_ART = {",
        f'  path: "{ASSET_PATH.as_posix()}",',
        f"  frameWidth: {CELL_WIDTH},",
        f"  frameHeight: {CELL_HEIGHT},",
        f"  anchorX: {ANCHOR_X},",
        f"  anchorY: {ANCHOR_Y},",
        f"  cageLeft: {left},",
        f"  cageTop: {top},",
        f"  cageWidth: {width},",
        f"  cageHeight: {height},",
        "} as const;",
        "",
    ]
    GENERATED.write_text("\n".join(lines), encoding="utf-8")
    print(f"gibbet sprite: {CELL_WIDTH}x{CELL_HEIGHT}, cage box {left},{top} {width}x{height}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
