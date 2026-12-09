"""Import the Assassin's traps from the original Diablo II files.

Every trap is two parts: the turret the Assassin plants, and the projectile
spell it shoots.  Both are read from the extraction, never from a hand-made
sheet:

    global/monsters/lg       Charged Bolt, Lightning and Death Sentry turret
    global/monsters/e9       Wake of Fire and Wake of Inferno sentry turret
    global/missiles/*.dcc    each trap's shot, burst and ground fire

The turret sheets are written as `assets/d2survivors/traps/<name>.png`: fifteen
cells across and two rows down, the idle (`nu`) loop above the firing (`s1`)
loop, which is the same layout the old sentry sheet used.  The projectile cels
are written beside the rest of the missile art, with their frame counts added to
`d2-missile-assets.generated.ts`.

Usage:
    python tools/import_d2r_trap_art.py
    python tools/import_d2r_trap_art.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

import d2r_dcc as dcc
import import_d2r_missiles as missiles

PROJECT_ROOT = Path(__file__).resolve().parents[1]
TRAP_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "traps"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

PALETTE_PATH = ("global", "palette", "units", "pal.dat")
CELL = 64
COLUMNS = 15

# Turret sheet -> the monster code the game gives that trap.  The three
# lightning sentries share `lg`, and both wake sentries share `e9`.
TURRETS = {
    "sentry": "lg",
    "inferno-sentry": "e9",
}

# The two loops every turret sheet carries: idle, then the attack the game
# plays while the trap shoots.
TURRET_ROWS = (("nu", "idle"), ("s1", "fire"))

# Trap projectile DCCs.  Charged Bolt Sentry shoots `chargedbolt`, the lightning
# sentries shoot `lightningbolt`, Death Sentry's corpse blast is `dethsentry02`,
# and the wake traps burn the ground fire and the spike traps.
PROJECTILES: dict[str, str] = {
    "chargedbolt": "d2-chargedbolt",
    "lightningbolt": "d2-lightningbolt",
    "deathsentrymissile": "d2-deathsentrymissile",
    "dethsentry02": "d2-dethsentry02",
    "firespikes": "d2-firespikes",
    "firespikesground": "d2-firespikesground",
    "firespikeexplode": "d2-firespikeexplode",
    "groundfiresmall": "d2-groundfiresmall",
    "fireball": "d2-fireball",
    "flamethrower": "d2-flamethrower",
    "flamethrower2": "d2-flamethrower2",
    "caltrops": "d2-caltrops",
}

PALETTE: list[tuple[int, int, int]] = []


def find_turret(monster_dir: Path, code: str, sequence: str) -> Path | None:
    """The turret's own cel for one sequence, `tr` first, then any variant."""
    if not monster_dir.is_dir():
        return None
    prefix = f"{code.lower()}trlit"
    candidates: list[tuple[int, str, Path]] = []
    for variant in sorted((path for path in monster_dir.iterdir() if path.is_dir()),
                          key=lambda path: path.name):
        rank = 0 if variant.name == "tr" else 1
        for path in sorted(variant.glob("*.dcc")):
            stem = path.stem.lower()
            if prefix in stem and sequence in stem[stem.index(prefix) + len(prefix):]:
                candidates.append((rank, path.name, path))
    return sorted(candidates)[0][2] if candidates else None


def frame_crop(animation: dict, index: int) -> Image.Image:
    """One cel of the first direction, inside the direction's own box."""
    direction = animation["dirs"][0]
    xmin, ymin, _, _ = direction["box"]
    frame = direction["frames"][index]
    canvas = Image.new("RGBA", (direction["box"][2], direction["box"][3]), (0, 0, 0, 0))
    canvas.alpha_composite(
        dcc.frame_image(direction["bitmaps"][index], frame["width"], frame["height"], PALETTE),
        (frame["xmin"] - xmin, frame["ymin"] - ymin),
    )
    mask = Image.new("L", canvas.size, 0)
    mask.paste(255, (frame["xmin"] - xmin, frame["ymin"] - ymin,
                     frame["xmin"] - xmin + frame["width"], frame["ymin"] - ymin + frame["height"]))
    canvas.putalpha(Image.composite(canvas.getchannel("A"), Image.new("L", canvas.size, 0), mask))
    return canvas


def fit_into(image: Image.Image, width: int, height: int) -> Image.Image:
    scale = min(width / image.width, height / image.height)
    target = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
    return image.resize(target, Image.LANCZOS if scale < 1 else Image.NEAREST)


def build_turret(source: Path, name: str, code: str) -> str:
    """Write one turret sheet: idle above firing, fifteen cells of 64 px."""
    monster_dir = source / "global" / "monsters" / code
    sheet = Image.new("RGBA", (COLUMNS * CELL, len(TURRET_ROWS) * CELL), (0, 0, 0, 0))
    written = []
    for row, (sequence, _) in enumerate(TURRET_ROWS):
        path = find_turret(monster_dir, code, sequence)
        if path is None:
            written.append(0)
            continue
        animation = dcc.parse(path.read_bytes())
        frames = min(animation["frames_per_dir"], COLUMNS)
        for frame in range(frames):
            image = fit_into(frame_crop(animation, frame), CELL, CELL)
            sheet.alpha_composite(image, (frame * CELL + (CELL - image.width) // 2,
                                          row * CELL + (CELL - image.height) // 2))
        written.append(frames)
    TRAP_ROOT.mkdir(parents=True, exist_ok=True)
    sheet.save(TRAP_ROOT / f"{name}.png")
    return (f"{name:16s} {code:3s} {sheet.width}x{sheet.height} "
            f"idle {written[0]:2d}f fire {written[1]:2d}f")


def find_missile(source: Path, stem: str) -> Path | None:
    root = source / "global" / "missiles"
    found = [path for path in root.rglob(f"{stem}.dcc")]
    if not found:
        return None
    # The expansion art replaces a base namesake when both exist.
    found.sort(key=lambda path: (path.parent.name != "expansion", str(path)))
    return found[0]


def import_projectiles(source: Path) -> int:
    """Re-import every trap shot and blast into the missile asset tree."""
    global PALETTE
    PALETTE = [(red, green, blue) for blue, green, red in
               dcc.load_palette(source.joinpath(*PALETTE_PATH))]
    missiles.PALETTE = PALETTE
    manifest_path = missiles.ASSET_ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    failures = 0
    for stem, runtime in PROJECTILES.items():
        path = find_missile(source, stem)
        if path is None:
            failures += 1
            print(f"skip {runtime}: no {stem}.dcc")
            continue
        try:
            entry = missiles.import_missile(path, runtime.removeprefix("d2-"))
        except Exception as error:  # noqa: BLE001 - report and keep importing
            failures += 1
            print(f"skip {runtime}: {error}")
            continue
        manifest[entry["frameDirectory"]] = entry
        print(f"{entry['frameDirectory']:28s} {entry['frames']:3d} frames  "
              f"{entry['width']}x{entry['height']}")
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    missiles.write_generated_ts(manifest)
    return failures


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--turrets", action="store_true", help="import only the turret sheets")
    parser.add_argument("--projectiles", action="store_true", help="import only the projectile cels")
    args = parser.parse_args(argv)

    source: Path = args.source
    if not (source / "global").is_dir():
        print(f"no Diablo II extraction at {source}", file=sys.stderr)
        return 1

    global PALETTE
    PALETTE = [(red, green, blue) for blue, green, red in
               dcc.load_palette(source.joinpath(*PALETTE_PATH))]

    failures = 0
    if not args.projectiles:
        for name, code in TURRETS.items():
            try:
                print(build_turret(source, name, code))
            except Exception as error:  # noqa: BLE001 - report and keep importing
                failures += 1
                print(f"skip {name}: {error}")
    if not args.turrets:
        failures += import_projectiles(source)
    print("done" if not failures else f"{failures} parts skipped")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
