"""Bake the Warlock Consume state aura from the original D2R HD effect.

`global/excel/states.txt` gives the Consume state the overlay `warlockconsume`.
The HD overlay (`hd/overlays/warlock/warlockconsume.json`) plays one effect:
`hd/vfx/particles/overlays/warlock/consume/vfx_consume.particles`. The classic
`global/overlays/warlock_consume.dcc` is only the gold ring the original files
use as the low-spec fallback; the HD aura is a tall column of dark smoke with
red embers and a red floor glow.

The extraction contains no separate Consume aura per summoned demon: Goatman,
Tainted and Defiler all receive this same original aura while the buff stands.
The runtime still tracks which demon was consumed for its bonuses, but all three
kinds draw this one original sheet.

The bake paints the effect from the particle's own textures:

    gradient/T_FX_gradientMap_ChaosMissile_01   the aura's colour ramp
    mask/T_FX_softFlame_mask_                  the soft smoke body
    pyro/T_FX_fire_plate_06, _med_02          the torn fire plates
    mask/T_FX_Blurry_Smoke_Mask_01             the haze round the feet
    noise/T_FX_cloud_noise_03                  the rolling smoke
    noise/holybolt_T_FX_noise_swirl_02         the curl in the column
    noise/T_FX_Noise_Generic_Magic_Tile_Mono   the hot red veins
    noise/T_FX_Noise_Plasma_Ropey_02           the ember ropes
    noise/T_FX_smokey_01_noglitter             the inner smoke
    noise/T_FX_ConcentrationCore_01            the warm core
    mask/T_FX_Glow_Dot_01                      the rising embers
    mask/T_FX_Hemisphere_Exponential           the floor glow

The sheet is twenty looping frames at the overlay's own 16 fps, with the feet
at the same origin the paladin overlays use.

Usage:
    python tools/import_d2r_consume.py
    python tools/import_d2r_consume.py --source "C:/path/to/d2r extract/data"
    python tools/import_d2r_consume.py --preview preview.png
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from d2r_vfx_bake import DEFAULT_SOURCE, blur, load_gray, load_ramp, ramp_lookup, rotate

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "auras" / "warlock"
METADATA = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-consume-aura.generated.ts"

RUNTIME_ID = "consume"
CELL = 128
FRAMES = 20
FRAME_RATE = 16
# The feet sit here in the 128px cell, matching the source overlay origin
# (80, 100) in its 160px cell scaled by 0.8.
ORIGIN_X = 64
ORIGIN_Y = 80
DRAW_SCALE = 1.25

TEXTURES = {
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
    "softFlame": ("mask", "T_FX_softFlame_mask_.texture"),
    "firePlate": ("pyro", "T_FX_fire_plate_06.texture"),
    "fireMed": ("pyro", "T_FX_fire_plate_med_02.texture"),
    "blurry": ("mask", "T_FX_Blurry_Smoke_Mask_01.texture"),
    "cloud": ("noise", "T_FX_cloud_noise_03.texture"),
    "swirl": ("noise", "holybolt_T_FX_noise_swirl_02.texture"),
    "magic": ("noise", "T_FX_Noise_Generic_Magic_Tile_Mono.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_02.texture"),
    "smokey": ("noise", "T_FX_smokey_01_noglitter.texture"),
    "core": ("noise", "T_FX_ConcentrationCore_01.texture"),
    "glow": ("mask", "T_FX_Glow_Dot_01.texture"),
    "hemi": ("mask", "T_FX_Hemisphere_Exponential.texture"),
}

# The particle colour keys multiply the chaos ramp by this warm key.
WARM_KEY = np.array([1.0, 0.50, 0.25])


def shift(array: np.ndarray, x: int, y: int) -> np.ndarray:
    return np.roll(np.roll(array, y, axis=0), x, axis=1)


def to_image(colour: np.ndarray, alpha: np.ndarray) -> Image.Image:
    pixels = np.dstack([
        np.clip(colour, 0, 255),
        np.clip(alpha * 255.0, 0, 255),
    ]).astype(np.uint8)
    return Image.fromarray(pixels, "RGBA")


def bake_frames(source: Path) -> list[Image.Image]:
    ramp = load_ramp(source, TEXTURES["gradient"])
    size = (CELL, CELL)
    plate = load_gray(source, TEXTURES["firePlate"], size)
    plate_med = load_gray(source, TEXTURES["fireMed"], size)
    soft = load_gray(source, TEXTURES["softFlame"], size)
    blurry = blur(load_gray(source, TEXTURES["blurry"], size), 1.2)
    cloud = load_gray(source, TEXTURES["cloud"], size)
    swirl = load_gray(source, TEXTURES["swirl"], size)
    magic = load_gray(source, TEXTURES["magic"], size)
    plasma = load_gray(source, TEXTURES["plasma"], size)
    smokey = load_gray(source, TEXTURES["smokey"], size)
    core = load_gray(source, TEXTURES["core"], size)
    glow = load_gray(source, TEXTURES["glow"], (24, 24))
    hemi = load_gray(source, TEXTURES["hemi"], size)

    yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float64)
    centre_x = (CELL - 1) / 2
    ground_y = float(ORIGIN_Y)

    # The column rises from just above the feet and thins out at the top.
    height = ground_y - yy
    vertical = np.clip((height + 7.0) / 17.0, 0, 1) ** 0.72
    vertical *= np.clip((64.0 - height) / 26.0, 0, 1) ** 0.85
    width = 13.5 + 4.0 * np.sin(np.pi * np.clip((height + 4.0) / 68.0, 0, 1))
    column = np.exp(-(((xx - centre_x) / width) ** 2) * 1.05)
    outer = np.exp(-(((xx - centre_x) / (width * 1.65)) ** 2) * 1.0)
    plume = column * vertical
    # A smaller pool at the feet feeds the column.
    base = np.exp(-(((xx - centre_x) / 21.0) ** 2 + ((yy - (ground_y - 4.0)) / 11.0) ** 2))
    outer_plume = outer * vertical

    # The floor glow is an oval in ground perspective, below the feet.
    floor_distance = np.hypot(
        (xx - centre_x) / 55.0,
        (yy - (ground_y + 10.0)) / 25.0,
    )
    floor_shape = np.clip(1.0 - floor_distance, 0, 1) ** 1.7

    # The hot zone sits low in the middle of the plume.
    hot_zone = np.exp(-(((xx - centre_x) / 11.0) ** 2 + ((yy - (ground_y - 28.0)) / 22.0) ** 2))

    frames: list[Image.Image] = []
    for frame in range(FRAMES):
        p = frame / FRAMES
        phase = 2.0 * math.pi * p

        # Loop-safe turns: every term is a sine or cosine of the phase.
        plate_frame = rotate(plate, 14.0 * math.sin(phase) + 6.0 * math.cos(phase * 2.0))
        plate_med_frame = rotate(plate_med, -19.0 * math.sin(phase + 0.55))
        cloud_frame = shift(rotate(cloud, 20.0 * math.sin(phase + 0.25)), int(round(3 * math.sin(phase))), 0)
        swirl_frame = rotate(swirl, 28.0 * math.sin(phase + 0.85))
        smokey_frame = rotate(smokey, -15.0 * math.sin(phase + 1.15))
        magic_frame = rotate(magic, -360.0 * p)
        plasma_frame = rotate(plasma, 360.0 * p)
        hemi_frame = rotate(hemi, 10.0 * math.sin(phase))

        # Dark smoke: torn plates and rolling noise inside the tall column.
        churn = 0.46 * plate_frame + 0.36 * cloud_frame + 0.30 * swirl_frame + 0.30 * smokey_frame
        churn = np.clip((churn - 0.47) / 0.36, 0, 1) ** 1.15
        smoke_density = np.clip(
            plume * (0.12 + 1.00 * churn)
            + outer_plume * (0.06 + 0.34 * churn)
            + base * (0.12 + 0.35 * blurry * soft),
            0, 1,
        )
        smoke_density = np.where(smoke_density < 0.03, 0.0, smoke_density)
        # The chaos ramp's dark maroon end, warmed by the particle colour key
        # and mixed with charcoal so the plume reads black over the arena.
        ramp_smoke = ramp_lookup(ramp, 0.02 + 0.08 * churn) * WARM_KEY * 1.8
        smoke_colour = 0.84 * np.array([17.0, 15.0, 17.0]) + 0.16 * ramp_smoke
        smoke_alpha = np.clip(smoke_density * 0.92, 0, 0.84)

        # The red glow inside the smoke: hot veins from the magic tile and
        # plasma ropes, masked to the lower centre.
        veins = 0.55 * magic_frame + 0.52 * plasma_frame
        veins = np.clip((veins - 0.55) / 0.33, 0, 1) ** 1.3
        inner = np.clip(plume * hot_zone * (0.18 + 0.95 * veins) * (0.68 + 0.32 * core), 0, 1)
        inner = np.clip(inner * 0.92, 0, 1)
        inner_colour = np.clip(
            ramp_lookup(ramp, 0.28 + 0.18 * inner) * np.array([1.58, 0.70, 0.40]),
            0, 255,
        )
        inner_alpha = np.clip(inner * 0.60, 0, 0.64)

        # Floor glow uses the original hemisphere and soft smoke shapes.
        floor_pulse = 0.88 + 0.12 * math.sin(phase * 2.0 + 0.7)
        floor_alpha = np.clip(floor_shape * (0.42 + 0.38 * hemi_frame) * floor_pulse * 0.52, 0, 0.40)
        floor_colour = np.clip(
            ramp_lookup(ramp, 0.22 + 0.10 * hemi_frame) * np.array([2.15, 1.72, 1.35]),
            0, 255,
        )

        canvas = Image.new("RGBA", size, (0, 0, 0, 0))
        canvas = Image.alpha_composite(canvas, to_image(floor_colour, floor_alpha))
        canvas = Image.alpha_composite(canvas, to_image(smoke_colour, smoke_alpha))
        canvas = Image.alpha_composite(canvas, to_image(inner_colour, inner_alpha))

        # Rising embers: ten small bright motes drifting up the plume.
        ember_pixels = np.zeros((CELL, CELL, 4), dtype=np.float64)
        for index in range(10):
            seed = (index * 0.6180339887498949 + 0.13) % 1.0
            cycle = (p + seed) % 1.0
            life = math.sin(math.pi * cycle) ** 0.65
            ex = centre_x + math.sin(phase + index * 2.1 + cycle * 3.0) * (10.0 + 11.0 * seed)
            ex += (seed - 0.5) * 20.0
            ey = ground_y - 3.0 - cycle * 62.0
            if life <= 0.02:
                continue
            radius = 0.72 + 0.52 * ((index * 7) % 3) / 2.0
            distance = ((xx - ex) / radius) ** 2 + ((yy - ey) / (radius * 1.15)) ** 2
            spark = np.exp(-distance * 2.1) * life
            hot = np.exp(-distance * 4.6) * life
            ember_pixels[..., 0] += spark * 216.0 + hot * 42.0
            ember_pixels[..., 1] += spark * 24.0 + hot * 36.0
            ember_pixels[..., 2] += spark * 12.0 + hot * 18.0
            ember_pixels[..., 3] += spark * 184.0
        ember_pixels[..., :3] = np.clip(ember_pixels[..., :3], 0, 255)
        ember_pixels[..., 3] = np.clip(ember_pixels[..., 3], 0, 235)
        ember_alpha = ember_pixels[..., 3] / 255.0
        ember_rgb = np.where(
            ember_alpha[..., None] > 0.002,
            ember_pixels[..., :3] / np.maximum(ember_alpha[..., None], 1e-6),
            0,
        )
        canvas = Image.alpha_composite(canvas, to_image(ember_rgb, ember_alpha))
        frames.append(canvas)
    return frames


def build_sheet(frames: list[Image.Image]) -> Image.Image:
    sheet = Image.new("RGBA", (len(frames) * CELL, CELL), (0, 0, 0, 0))
    for index, frame in enumerate(frames):
        sheet.alpha_composite(frame, (index * CELL, 0))
    return sheet


def write_metadata(path: str) -> None:
    lines = [
        "/* Generated by tools/import_d2r_consume.py. Do not edit by hand. */",
        "",
        "export type ConsumeDemonKind = \"goatman\" | \"tainted\" | \"defiler\";",
        "",
        "export interface ConsumeAuraArt {",
        "  path: string;",
        "  columns: number;",
        "  rows: number;",
        "  frameRate: number;",
        "  cell: number;",
        "  originX: number;",
        "  originY: number;",
        "  scale: number;",
        "}",
        "",
        "// The original game files have one Consume aura. Every consumed demon",
        "// kind shares it; the kind only selects the player's stat bonuses.",
        "export const CONSUME_AURA_ART: Record<ConsumeDemonKind, ConsumeAuraArt> = {",
    ]
    for kind in ("goatman", "tainted", "defiler"):
        lines.append(
            "  "
            + json.dumps(kind)
            + ": { path: "
            + json.dumps(path)
            + f", columns: {FRAMES}, rows: 1, frameRate: {FRAME_RATE}"
            + f", cell: {CELL}, originX: {ORIGIN_X}, originY: {ORIGIN_Y}, scale: {DRAW_SCALE:.2f} }},"
        )
    lines.append("};")
    lines.append("")
    METADATA.parent.mkdir(parents=True, exist_ok=True)
    METADATA.write_text("\n".join(lines), encoding="utf-8")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    parser.add_argument("--preview", type=Path, default=None, help="also write a contact sheet here")
    args = parser.parse_args(argv)
    if not args.source.is_dir():
        raise SystemExit(f"D2R extraction not found: {args.source}")

    frames = bake_frames(args.source)
    sheet = build_sheet(frames)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for stale in OUTPUT_DIR.glob("consume-*.png"):
        stale.unlink()
    target = OUTPUT_DIR / f"{RUNTIME_ID}.png"
    sheet.save(target, optimize=True)
    write_metadata(f"assets/d2survivors/auras/warlock/{RUNTIME_ID}.png")
    print(f"consume {sheet.width}x{sheet.height} {len(frames)} frames -> {target}")
    print(f"wrote {METADATA.relative_to(PROJECT_ROOT)}")

    if args.preview:
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        cols = 5
        rows = (len(frames) + cols - 1) // cols
        contact = Image.new("RGBA", (cols * CELL, rows * CELL), (28, 28, 30, 255))
        for index, frame in enumerate(frames):
            contact.alpha_composite(frame, ((index % cols) * CELL, (index // cols) * CELL))
        contact.save(args.preview)
        print(f"preview: {args.preview}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
