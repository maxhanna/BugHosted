"""Import every named Diablo II missile animation from the D2R extraction.

`d2r extract/data/global/missiles` keeps the original DCC names
(`fireball.dcc`, `iceorb.dcc`, `lightningbolt.dcc`, ...) instead of the opaque
`File########.xxx` dumps the older importers had to guess at, so a spell can be
pointed at its real Diablo II projectile art by name.

The runtime turns a missile toward its target and plays a one-direction strip,
so only one direction is exported (direction 0 unless the animation authors a
better-aligned side view): the frames are keyed to transparency, cropped to
their shared bounds so the sprite does not jitter, padded to one canvas and
scaled down to keep the asset bundle small.

Output layout matches the rest of `assets/d2survivors/missiles`:

    missiles/d2-fireball/0000.webp ...
    missiles/manifest.json                 (frame counts, sizes, source)

and a generated `src/app/d2survivors/d2-missile-assets.generated.ts` with the
frame counts the component needs to preload the strips.

Usage:
    python tools/import_d2r_missiles.py                 # every named missile
    python tools/import_d2r_missiles.py --only fireball iceorb
    python tools/import_d2r_missiles.py --list
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "missiles"
GENERATED_TS = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-missile-assets.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

# The renderer draws a projectile at roughly 30 CSS px, so keeping the
# 400-900px source cels would only bloat the bundle.
MAX_FRAME_SIZE = 160
# Diablo II animations tick at 25 fps; most missile cels hold for two ticks.
DEFAULT_FRAME_MS = 60

# Animations that are not projectiles (silence, footsteps, deaths) would still
# be imported harmlessly, but `null.dcc` is genuinely empty.
SKIP_STEMS = {"null"}

# Runtime art id -> alternate source stem. Kept for cases where an extracted
# DCC is unusable; Fire Bolt now uses its own original `firebolt.dcc`.
SOURCE_OVERRIDES: dict[str, str] = {
    # `spikefiendmissle.dcc` is an 11x6 speck that reads as a grey dash. The
    # same extraction also ships `extra/spikefiendmamamissle.dcc`, the 45x19
    # quill the Spike Fiends actually throw in Diablo II, so use that art for
    # the runtime id every Spike Fiend reference already points at.
    "spikefiendmissle": "spikefiendmamamissle",
}

# A few Baal-era skill effects live in `global/overlays` rather than the missile
# tree. Keep this whitelist explicit so the tool never sweeps in unrelated
# UI/status overlays.
# Every necromancer curse paints its mark on the head of each monster it takes:
# the effect overlays live beside each other in `global/overlays`, one stem per
# curse, alongside the Decrepify art this client already shipped.
CURSE_OVERLAY_STEMS = {
    "curseamplifydamageeffect",
    "curseattractharmeffect",
    "curseconfuseeffect",
    "cursedecrepifyeffect",
    "cursedimvisioneffect",
    "curseironmaideneffect",
    "curselowerresisteffect",
    "cursereversevampireeffect",
    "curseterroreffect",
    "curseweakeneffect",
}
# Death Mark's overhead red eye is baked from the HD overlay particles by
# import_d2r_death_mark.py.  Do not import the legacy deathmark.dcc ring here.
OVERLAY_STEMS = CURSE_OVERLAY_STEMS | {"impacting01"}

# Which palette the missile cels use. `units` is the shared creature/missile
# palette; Blizzard stores it BGR, so swap the channels for Pillow.
PALETTE_PATH = ("global", "palette", "units", "pal.dat")

# Missiles whose DCC cels are additive glows painted on a black backdrop rather
# than cut-out sprites. Saving those black pixels opaque leaves a dark starburst
# around the effect, so their luminance becomes the alpha channel.
# Poison Explosion's `poisonexplosioncloud` missile uses the PoisonSparks cel.
# It is additive glow art painted on black, so key its luminance to alpha.
# Bone Spirit is the same kind of cel: its glowing skull sits inside a black
# additive halo that the game never draws as an opaque sprite.
# Fire Ball's blast (`firearrowexplode2`) is also additive fire painted on a
# black backdrop; keying it to luminance removes the dark square around it.
ADDITIVE_STEMS = {"bonespear", "bonespeartrail", "bonespirit", "poisonsparks", "firearrowexplode2"}

# Twister's classic cel is near-black dust. D2R paints it with the pale
# blue-white Brown Dust gradient, so map the source light to that ramp and use
# it for alpha too. A flat colour lift draws a solid grey blob, and raw black
# dust is invisible over the ground.
# (position 0..1, (red, green, blue)) sampled from
# hd/vfx/textures/gradient/T_FX_Brown_Dust_Gradient_03.texture.
TWISTER_DUST_GRADIENT: list[tuple[float, tuple[int, int, int]]] = [
    (0.0, (27, 27, 27)),
    (0.125, (66, 71, 75)),
    (0.25, (97, 105, 113)),
    (0.5, (151, 167, 180)),
    (0.75, (197, 219, 236)),
    (1.0, (255, 255, 255)),
]


def twister_dust_colour(position: float) -> tuple[int, int, int]:
    """Interpolate D2R's dust gradient at a clamped 0..1 position."""
    value = max(0.0, min(1.0, position))
    for index in range(1, len(TWISTER_DUST_GRADIENT)):
        high_position, high_colour = TWISTER_DUST_GRADIENT[index]
        low_position, low_colour = TWISTER_DUST_GRADIENT[index - 1]
        if value <= high_position:
            blend = (value - low_position) / max(0.0001, high_position - low_position)
            return tuple(
                round(low_colour[channel] + (high_colour[channel] - low_colour[channel]) * blend)
                for channel in range(3)
            )
    return TWISTER_DUST_GRADIENT[-1][1]

# D2 authors a diagonal side view in direction 0. The runtime rotates one cel to
# the travel vector, so export a horizontal side view instead of inheriting that
# fixed diagonal tilt.
# Bone Spear's sub-missile must use the same view as the spear, otherwise its
# crescent sits about 65 degrees across the shaft instead of square behind it.
SOURCE_DIRECTIONS = {"bonespear": 5, "bonespeartrail": 5, "teethmissile": 5}

# Manifest sources whose frame counts belong in the runtime's generated table:
# the DCC imports below and the particle bakes beside them.
GENERATED_SOURCES = {
    "d2r extract missile dcc",
    "d2r extract hd particle textures",
    "d2r extract hd apocalypse pentagram particles",
    "d2r extract hd apocalypse pentagram decal and fire particles",
    "d2r extract hd eldritch blast particles",
    "d2r extract hd psychic ward particles",
    "d2r extract hd chaos miasma bolt particles",
    "d2r extract hd chaos miasma bolt cloud particles",
    "d2r extract hd chaos abyss particles",
    "d2r extract hd ring of fire particles",
    "d2r extract hd warlock chain particles",
    "d2r extract hd warlock shadow cast particles",
    "d2r extract hd warlock bind demon chain particles",
    "d2r extract hd hurricane particles",
    "d2r extract hd blizzard icestorm particles",
    "d2r extract hd warlock blade particles",
    "d2r extract hd warlock demon particles",
    "d2r extract hd warlock hex purge particles",
    "d2r extract hd warlock hex debuff particles",
    "d2r extract hd death mark eye particles",
    "d2r extract corpse explosion composite",
}

PALETTE: list[tuple[int, int, int]] = []


def find_sources(source: Path) -> list[Path]:
    """Every named missile DCC, expansion art taking the place of a base namesake."""
    root = source / "global" / "missiles"
    found: dict[str, Path] = {}
    for path in sorted(root.rglob("*.dcc")):
        stem = path.stem.lower()
        if stem in SKIP_STEMS:
            continue
        # `expansion/` and `extra/` hold the later acts; prefer them when a base
        # file shares the name, then keep the first path seen otherwise.
        if stem not in found or path.parent.name in ("expansion", "extra"):
            found[stem] = path
    overlay_root = source / "global" / "overlays"
    for path in sorted(overlay_root.rglob("*.dcc")):
        stem = path.stem.lower()
        if stem in OVERLAY_STEMS:
            found[stem] = path
    return [found[stem] for stem in sorted(found)]


def prepare_frames(images: list[Image.Image]) -> list[Image.Image]:
    """Crop an animation to shared bounds, centre it and scale it down."""
    bounds = [image.getchannel("A").getbbox() for image in images]
    # DCC timing can end with a fully transparent cel. Trim it so the stream
    # does not blink to nothing on its final tick.
    last_visible = max((index for index, box in enumerate(bounds) if box), default=-1)
    if last_visible < 0:
        raise RuntimeError("animation has no visible pixels")
    if last_visible + 1 < len(images):
        images = images[:last_visible + 1]
        bounds = bounds[:last_visible + 1]
    visible = [box for box in bounds if box]
    left = max(0, min(box[0] for box in visible) - 2)
    top = max(0, min(box[1] for box in visible) - 2)
    right = min(images[0].width, max(box[2] for box in visible) + 2)
    bottom = min(images[0].height, max(box[3] for box in visible) + 2)
    cropped = [image.crop((left, top, right, bottom)) for image in images]
    width = max(image.width for image in cropped)
    height = max(image.height for image in cropped)
    centred = []
    for image in cropped:
        canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        canvas.alpha_composite(image, ((width - image.width) // 2, (height - image.height) // 2))
        centred.append(canvas)
    largest = max(width, height)
    if largest > MAX_FRAME_SIZE:
        scale = MAX_FRAME_SIZE / largest
        centred = [
            image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))),
                         Image.LANCZOS)
            for image in centred
        ]
    return centred


def import_missile(path: Path, runtime_stem: str) -> dict:
    animation = dcc.parse(path.read_bytes())
    if not animation["dirs"] or not animation["frames_per_dir"]:
        raise RuntimeError("animation has no frames")
    direction_index = SOURCE_DIRECTIONS.get(path.stem.lower(), 0)
    if direction_index >= len(animation["dirs"]):
        raise RuntimeError(f"animation has no direction {direction_index}")
    direction = animation["dirs"][direction_index]
    xmin, ymin, _, _ = direction["box"]
    additive = path.stem.lower() in ADDITIVE_STEMS
    frames = []
    for index in range(len(direction["frames"])):
        frame = direction["frames"][index]
        canvas = Image.new("RGBA", (direction["box"][2], direction["box"][3]), (0, 0, 0, 0))
        cel = dcc.frame_image(direction["bitmaps"][index], frame["width"], frame["height"], PALETTE)
        if path.stem.lower() == "twister":
            for y in range(cel.height):
                for x in range(cel.width):
                    red, green, blue, alpha = cel.getpixel((x, y))
                    if not alpha:
                        continue
                    luminance = red * 0.299 + green * 0.587 + blue * 0.114
                    density = max(0.0, min(1.0, (luminance - 4.0) / 112.0)) ** 0.8
                    colour = twister_dust_colour(0.10 + 0.90 * density)
                    cel.putpixel((x, y), (
                        colour[0],
                        colour[1],
                        colour[2],
                        round(alpha * (0.05 + 0.95 * density)),
                    ))
        if additive:
            # D2 draws these cels with additive blending. Keep the colour and
            # make the brightest channel the opacity so the black backdrop
            # disappears while the glow keeps its soft falloff.
            for y in range(cel.height):
                for x in range(cel.width):
                    red, green, blue, alpha = cel.getpixel((x, y))
                    if alpha:
                        cel.putpixel((x, y), (red, green, blue, max(red, green, blue)))
        canvas.alpha_composite(cel, (frame["xmin"] - xmin, frame["ymin"] - ymin))
        # Keep only this frame's cel, inside the direction canvas so offsets hold.
        mask = Image.new("L", canvas.size, 0)
        mask.paste(255, (frame["xmin"] - xmin, frame["ymin"] - ymin,
                         frame["xmin"] - xmin + frame["width"], frame["ymin"] - ymin + frame["height"]))
        canvas.putalpha(Image.composite(canvas.getchannel("A"), Image.new("L", canvas.size, 0), mask))
        frames.append(canvas)

    prepared = prepare_frames(frames)
    name = f"d2-{runtime_stem}"
    output = ASSET_ROOT / name
    output.mkdir(parents=True, exist_ok=True)
    for stale in output.glob("*.webp"):
        stale.unlink()
    for index, image in enumerate(prepared):
        image.save(output / f"{index:04d}.webp", "WEBP", lossless=True, method=6)
    return {
        "frames": len(prepared),
        "encodedFrames": len(prepared),
        "width": prepared[0].width,
        "height": prepared[0].height,
        "frameDirectory": name,
        "frameDurationMs": DEFAULT_FRAME_MS,
        "source": "d2r extract missile dcc",
        "dccName": path.stem,
        "direction": direction_index,
    }


def write_generated_ts(manifest: dict) -> None:
    """Frame counts for the runtime, so every imported strip preloads fully.

    The particle-baked bolts (Miasma Bolt) are written beside this tool's DCC
    imports: both live in the same manifest and the same runtime table, and the
    numeric overlay ids stay out of it because their counts come from the
    component's own ``MISSILE_FRAME_COUNTS``.
    """
    entries = sorted(
        (key, value["frames"])
        for key, value in manifest.items()
        if value.get("source") in GENERATED_SOURCES
    )
    lines = [
        "// Generated by tools/import_d2r_missiles.py - do not edit by hand.",
        "/** Runtime missile art id -> exported webp frame count. */",
        "export const D2_MISSILE_FRAME_COUNTS: Record<string, number> = {",
    ]
    for key, frames in entries:
        lines.append(f'  "{key}": {frames},')
    lines.append("};")
    lines.append("")
    GENERATED_TS.write_text("\n".join(lines), encoding="utf-8")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--only", nargs="*", default=None, help="DCC stems, e.g. fireball iceorb")
    parser.add_argument("--list", action="store_true")
    args = parser.parse_args(argv)

    sources = find_sources(args.source)
    sources_by_stem = {path.stem.lower(): path for path in sources}
    # Each entry is (runtime id stem, source DCC), so an override can reuse the
    # original Fireball cels without also replacing the Fireball runtime asset.
    entries = [
        (path.stem.lower(), sources_by_stem.get(SOURCE_OVERRIDES.get(path.stem.lower(), ""), path))
        for path in sources
    ]
    # A DCC used as another id's override source is only art for that id; exporting
    # it under its own name too would duplicate the same cels in the bundle.
    override_sources = set(SOURCE_OVERRIDES.values())
    entries = [(stem, path) for stem, path in entries if stem not in override_sources]
    if args.list:
        print("\n".join(stem for stem, _ in entries))
        return 0
    if args.only:
        wanted = {name.lower() for name in args.only}
        entries = [(stem, path) for stem, path in entries if stem in wanted]
        missing = wanted - {stem for stem, _ in entries}
        if missing:
            print(f"unknown missiles: {', '.join(sorted(missing))}", file=sys.stderr)
            return 1

    global PALETTE
    PALETTE = [(red, green, blue) for blue, green, red in dcc.load_palette(args.source.joinpath(*PALETTE_PATH))]

    manifest_path = ASSET_ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    failures = 0
    for runtime_stem, path in entries:
        try:
            entry = import_missile(path, runtime_stem)
        except Exception as error:  # noqa: BLE001 - report and keep importing
            failures += 1
            print(f"skip {path.stem}: {error}")
            continue
        manifest[entry["frameDirectory"]] = entry
        print(f"{entry['frameDirectory']:32s} {entry['frames']:3d} frames  {entry['width']}x{entry['height']}")

    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    write_generated_ts(manifest)
    print(f"imported {len(entries) - failures}/{len(entries)} missiles")
    print(f"manifest: {manifest_path}")
    print(f"frame counts: {GENERATED_TS}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
