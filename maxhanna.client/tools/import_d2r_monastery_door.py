"""Render the game's HD monastery double door for the Monastery Gate.

The D2R extract ships ``hd/objects/doors/door_monastery_double_right``: a
skinned two-leaf arched wooden door.  The classic D8 DCC drew the leaves for
the old isometric wall angle, so they splay in front of the HD gate facade.
This tool renders the HD door with the same isometric camera as
``import_d2r_monastery_gate.py``.  Each leaf swings inward around its own
hinge from shut to open over four frames.

Both leaves are baked into one four-frame strip.  The generated metadata also
records the cell's place in the 411x469 gate sprite's pixel space so the
runtime can draw the doors behind the gatehouse stonework.

Outputs:

* ``assets/d2survivors/objects/monastery-door.png`` - four-frame door strip;
* ``src/app/d2survivors/d2-monastery-door-assets.generated.ts`` - the sprite
  path, cell size, frame count and placement in the gate sprite.

Usage:
    python tools/import_d2r_monastery_door.py
    python tools/import_d2r_monastery_door.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
import d2r_gr2  # noqa: E402
from import_d2r_monastery_gate import (  # noqa: E402
    GateMesh,
    SUPERSAMPLE,
    VIEW_SCALE,
    project,
    sample_texture,
    texture,
)

DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
PROJECT = Path(__file__).resolve().parent.parent
OUTPUT = PROJECT / "src" / "assets" / "d2survivors" / "objects" / "monastery-door.png"
GENERATED = PROJECT / "src" / "app" / "d2survivors" / "d2-monastery-door-assets.generated.ts"
DOOR_ROOT = Path("hd/objects/doors/door_monastery_double_right")
DOOR_MODEL = DOOR_ROOT / "model" / "torso_lod0.model"

FRAME_WIDTH = 128
FRAME_HEIGHT = 192
FRAME_COUNT = 4
FRAME_ANGLES = (0.0, 30.0, 60.0, 85.0)
BOTTOM_PAD = 10
# Placement of the frame cell in the mirrored gate sprite (411x469) pixel space.
GATE_SPRITE_WIDTH = 411
GATE_DOOR_X = 113
GATE_DOOR_Y = 182

# The gate facade projects frontally under the isometric camera, so the door
# plane is turned -45 degrees around Y to face the camera square-on.
DOOR_YAW_DEGREES = -45.0

# Hinge points come from the skeleton's R_door_bind_jnt (left leaf) and
# L_door_bind_jnt (right leaf) bind transforms.  The leaves swing toward
# local -Z, into the monastery.
LEFT_HINGE = (-2.322, 1.058)
RIGHT_HINGE = (8.196, 1.058)


def load_meshes(source: Path) -> list[GateMesh]:
    tree = d2r_gr2.parse_tree(d2r_gr2.Gr2File.read((source / DOOR_MODEL).read_bytes()))
    return [GateMesh(mesh) for mesh in tree["Meshes"]]


def rotate_y(points: np.ndarray, degrees: float) -> None:
    angle = math.radians(degrees)
    cosine, sine = math.cos(angle), math.sin(angle)
    x = points[:, 0].copy()
    z = points[:, 2].copy()
    points[:, 0] = x * cosine + z * sine
    points[:, 2] = -x * sine + z * cosine


def swing_leaf(mesh: GateMesh, hinge: tuple[float, float], degrees: float) -> None:
    if abs(degrees) < 1e-6:
        return
    angle = math.radians(degrees)
    cosine, sine = math.cos(angle), math.sin(angle)
    dx = mesh.positions[:, 0] - hinge[0]
    dz = mesh.positions[:, 2] - hinge[1]
    mesh.positions[:, 0] = hinge[0] + dx * cosine + dz * sine
    mesh.positions[:, 2] = hinge[1] - dx * sine + dz * cosine
    rotate_y(mesh.normals, degrees)


def place_meshes(meshes: list[GateMesh], opening_degrees: float) -> None:
    # Mesh 0 is the left leaf (hinge on its left), mesh 1 the right leaf.
    swing_leaf(meshes[0], LEFT_HINGE, opening_degrees)
    swing_leaf(meshes[1], RIGHT_HINGE, -opening_degrees)
    for mesh in meshes:
        rotate_y(mesh.positions, DOOR_YAW_DEGREES)
        rotate_y(mesh.normals, DOOR_YAW_DEGREES)


def render_frame(source: Path, opening_degrees: float, box: tuple[float, float, float, float]) -> Image.Image:
    meshes = load_meshes(source)
    place_meshes(meshes, opening_degrees)
    min_right, max_right, min_up, max_up = box

    render_width = FRAME_WIDTH * SUPERSAMPLE
    render_height = FRAME_HEIGHT * SUPERSAMPLE
    content_width = (max_right - min_right) * VIEW_SCALE
    content_height = (max_up - min_up) * VIEW_SCALE
    left_pad = (FRAME_WIDTH - content_width) / 2.0
    top_pad = FRAME_HEIGHT - content_height - BOTTOM_PAD
    pixel_scale = VIEW_SCALE * SUPERSAMPLE

    color = np.zeros((render_height, render_width, 3), dtype=np.float32)
    alpha = np.zeros((render_height, render_width), dtype=np.float32)
    depth_buffer = np.full((render_height, render_width), -1e9, dtype=np.float32)

    key = np.array([-0.45, 0.75, 0.55], dtype=np.float64)
    key /= np.linalg.norm(key)
    fill = np.array([0.35, 0.25, -0.8], dtype=np.float64)
    fill /= np.linalg.norm(fill)

    for mesh in meshes:
        right, up, depth = project(mesh.positions)
        px = (right - min_right) * pixel_scale + left_pad * SUPERSAMPLE
        py = (max_up - up) * pixel_scale + top_pad * SUPERSAMPLE
        for triangles, maps in mesh.groups:
            albedo_path = maps.get("AlbedoTexture")
            if not albedo_path:
                continue
            albedo = texture(source, albedo_path)
            orm = texture(source, maps["ORMTexture"]) if maps.get("ORMTexture") else None
            for triangle in triangles:
                i0, i1, i2 = triangle
                x0, y0, z0 = px[i0], py[i0], depth[i0]
                x1, y1, z1 = px[i1], py[i1], depth[i1]
                x2, y2, z2 = px[i2], py[i2], depth[i2]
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
        FRAME_HEIGHT, SUPERSAMPLE, FRAME_WIDTH, SUPERSAMPLE, 4
    ).mean(axis=(1, 3))
    out_alpha = premultiplied[..., 3:4]
    out_rgb = premultiplied[..., :3] / np.maximum(out_alpha, 1e-6)
    rgba = np.concatenate(
        [np.clip(out_rgb, 0.0, 1.0), np.clip(out_alpha, 0.0, 1.0)], axis=-1
    )
    return Image.fromarray((rgba * 255.0 + 0.5).astype(np.uint8), "RGBA")


def closed_box(source: Path) -> tuple[float, float, float, float]:
    meshes = load_meshes(source)
    place_meshes(meshes, 0.0)
    points = np.concatenate([mesh.positions for mesh in meshes], axis=0)
    right, up, _ = project(points)
    return float(right.min()), float(right.max()), float(up.min()), float(up.max())


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    parser.add_argument("--preview", type=Path, default=None, help="Optional preview composite path")
    args = parser.parse_args(argv)

    box = closed_box(args.source)
    # Match import_d2r_monastery_gate.py's mirrored gate facade.
    frames = [ImageOps.mirror(render_frame(args.source, angle, box)) for angle in FRAME_ANGLES]
    sheet = Image.new("RGBA", (FRAME_WIDTH * FRAME_COUNT, FRAME_HEIGHT), (0, 0, 0, 0))
    for index, frame in enumerate(frames):
        sheet.alpha_composite(frame, (index * FRAME_WIDTH, 0))
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUTPUT, optimize=True)

    assert GATE_DOOR_X == GATE_SPRITE_WIDTH - (170 + FRAME_WIDTH)
    GENERATED.write_text(
        "// Generated by tools/import_d2r_monastery_door.py. Do not edit by hand.\n"
        "// D2R's door_monastery_double_right model: the arched wooden double door\n"
        "// rendered in the mirrored gate's isometric view. The leaves swing inward\n"
        "// from shut to open over four frames. The x/y placement is in gate-sprite pixels.\n\n"
        "export const D2_MONASTERY_DOOR_ART = {\n"
        f'  path: "assets/d2survivors/objects/{OUTPUT.name}",\n'
        f"  frameWidth: {FRAME_WIDTH},\n"
        f"  frameHeight: {FRAME_HEIGHT},\n"
        f"  frames: {FRAME_COUNT},\n"
        f"  x: {GATE_DOOR_X},\n"
        f"  y: {GATE_DOOR_Y},\n"
        f"  width: {FRAME_WIDTH},\n"
        f"  height: {FRAME_HEIGHT},\n"
        "} as const;\n",
        encoding="utf-8",
    )
    print(f"{OUTPUT.relative_to(PROJECT)}: {sheet.width}x{sheet.height} ({FRAME_COUNT} frames)")

    if args.preview is not None:
        gate_path = PROJECT / "src" / "assets" / "d2survivors" / "objects" / "monastery-gate.png"
        gate = Image.open(gate_path).convert("RGBA")
        preview = Image.new("RGBA", (gate.width * FRAME_COUNT, gate.height), (58, 70, 58, 255))
        for index, frame in enumerate(frames):
            panel = Image.new("RGBA", gate.size, (0, 0, 0, 0))
            panel.alpha_composite(frame, (GATE_DOOR_X, GATE_DOOR_Y))
            panel.alpha_composite(gate)
            preview.alpha_composite(panel, (index * gate.width, 0))
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        preview.save(args.preview)
        print(f"preview: {args.preview}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
