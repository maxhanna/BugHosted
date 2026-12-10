"""Bake Miasma Bolt's lingering cloud from the D2R extract's own particles.

The bolt's cloud is not the old grey `mist` cel. `hd/vfx/particles/missiles/
chaos_miasma/vfx_chaos_miasma_bolt_cloud.particles` builds it from these
textures:

    mask/T_FX_Generic_Smoke_Mask_01.texture     the puffy cloud body
    mask/T_FX_soft_glowcard.texture             its soft inner glow
    noise/T_FX_cloudnoise_generic.texture       the churning cloud noise
    noise/T_FX_smokey_01_noglitter.texture      the smoke that rolls through it
    noise/T_FX_noise_goopy_mono.texture         the thick blobs in the body
    noise/T_FX_ConcentrationCore_01.texture     the brighter core
    noise/T_FX_Noise_Plasma_Ropey_01_thick      the plasma ropes inside it
    gradient/T_FX_gradientMap_ChaosMissile_01   the chaos colour ramp

The cloud is coloured through the same ChaosMissile gradient as the bolt, so
it reads violet-red instead of the grey mist it borrowed before. The frames are
one boil loop: the smoke turns both ways, the blobs drift through it and the
core pulses.

    missiles/d2-miasma-cloud/0000.webp ...    the frame strip
    missiles/manifest.json                    (frame count, size, sources)
    src/app/d2survivors/d2-missile-assets.generated.ts  the shared frame table

Usage:
    python tools/import_d2r_miasma_cloud.py
    python tools/import_d2r_miasma_cloud.py --preview preview.png
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from d2r_vfx_bake import (
    DEFAULT_SOURCE,
    blur,
    load_gray,
    load_ramp,
    publish,
    ramp_lookup,
    rotate,
)

RUNTIME_ID = "d2-miasma-cloud"
FRAME_SIZE = 128
FRAME_COUNT = 12

TEXTURES = {
    "body": ("mask", "T_FX_Generic_Smoke_Mask_01.texture"),
    "glow": ("mask", "T_FX_soft_glowcard.texture"),
    "cloud": ("noise", "T_FX_cloudnoise_generic.texture"),
    "smoke": ("noise", "T_FX_smokey_01_noglitter.texture"),
    "goop": ("noise", "T_FX_noise_goopy_mono.texture"),
    "core": ("noise", "T_FX_ConcentrationCore_01.texture"),
    "plasma": ("noise", "T_FX_Noise_Plasma_Ropey_01_thick.texture"),
    "gradient": ("gradient", "T_FX_gradientMap_ChaosMissile_01.texture"),
}


def bake_frames(source: Path) -> list[Image.Image]:
    size = (FRAME_SIZE, FRAME_SIZE)
    ramp = load_ramp(source, TEXTURES["gradient"])
    body = load_gray(source, TEXTURES["body"], size)
    body = np.clip((body - 0.10) / 0.72, 0, 1) ** 0.78
    glow = load_gray(source, TEXTURES["glow"], size)
    cloud = load_gray(source, TEXTURES["cloud"], size)
    smoke = load_gray(source, TEXTURES["smoke"], size)
    goop = load_gray(source, TEXTURES["goop"], size)
    core = load_gray(source, TEXTURES["core"], size)
    plasma = load_gray(source, TEXTURES["plasma"], size)

    yy, xx = np.mgrid[0:FRAME_SIZE, 0:FRAME_SIZE]
    centre = (FRAME_SIZE - 1) / 2
    distance = np.hypot(xx - centre, yy - centre) / (FRAME_SIZE * 0.52)
    radial = np.clip(1.0 - distance ** 2, 0, 1) ** 0.45
    soft_glow = np.clip(blur(glow, 4) * 1.1, 0, 1)
    core_light = np.clip(blur(core, 3) * 1.4, 0, 1)

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * math.pi * frame / FRAME_COUNT
        # The two smoke layers turn opposite ways; the heavy blobs drift across
        # the body. All three use sines, so the last frame meets the first.
        clouds = rotate(cloud, 16 * math.sin(phase) + 5)
        smokes = rotate(smoke, -22 * math.sin(phase + 0.65))
        blobs = rotate(goop, 12 * math.sin(phase * 2 + 0.4))
        ropes = rotate(plasma, -10 * math.sin(phase * 2 + 1.2))
        churn = np.clip(0.48 * clouds + 0.50 * smokes + 0.34 * blobs - 0.18, 0, 1)
        billow = 0.18 + 0.96 * churn
        pulse = 0.88 + 0.12 * math.sin(phase * 2 + 0.8)

        # The smoke mask gives the round silhouette; the noise inside it tears
        # the body into churning banks instead of a flat disc.
        density = body * billow * radial * pulse
        density = np.clip((density - 0.05) * 1.45, 0, 1)
        # The plasma ropes and the soft glow lift the middle of the cloud.
        light = np.clip(density * 0.58 + soft_glow * 0.16 + core_light * 0.30
                        + ropes * 0.12, 0, 1)
        # The ramp's low end is the cloud's maroon shadow, its middle the violet
        # body; only the brightest core reaches the blue end of the chaos ramp.
        colour = ramp_lookup(ramp, np.clip(0.22 + 0.36 * light, 0, 0.78))
        alpha = np.clip(density * 1.08 + light * 0.12, 0, 1) ** 0.86

        pixels = np.dstack([np.clip(colour, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
        frames.append(Image.fromarray(pixels, "RGBA"))
    return frames


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extract data directory")
    parser.add_argument("--preview", type=Path, default=None, help="also write a contact sheet here")
    args = parser.parse_args(argv)

    frames = bake_frames(args.source)
    publish(
        frames,
        RUNTIME_ID,
        source="d2r extract hd chaos miasma bolt cloud particles",
        texture_set=[f"{folder}/{name}" for folder, name in TEXTURES.values()],
    )
    if args.preview:
        sheet = Image.new("RGBA", (FRAME_SIZE * len(frames), FRAME_SIZE), (14, 10, 18, 255))
        for index, frame in enumerate(frames):
            sheet.alpha_composite(frame, (index * FRAME_SIZE, 0))
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(args.preview)
        print(f"preview: {args.preview}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
