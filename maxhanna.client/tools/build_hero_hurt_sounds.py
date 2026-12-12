"""Imports every player class's recorded hurt takes from the D2R extraction.

Diablo II: Resurrected keeps each class's hit grunts under
``data/hd/global/sfx/combat/player/<class>/<class>_gethit_<n>_hd.flac`` as
lossless FLAC. A hurt grunt is one short noise under a fight, so every take is
re-encoded here to mono Ogg/Opus at 16 kbit/s and 24 kHz: about 2 KB a take,
the same small format the monster death cries use.

Up to five takes per class are imported, one file per take, and
``d2-hero-hurt-sounds.generated.ts`` carries the paths so the game can pick one
at random when the hero takes a hit. Five is enough to keep a grunt from
repeating, without carrying every take the extraction ships. A rerun also
deletes the takes it did not import, so no class keeps more than five.

Run with:
    python tools/build_hero_hurt_sounds.py
    python tools/build_hero_hurt_sounds.py --dry-run
    python tools/build_hero_hurt_sounds.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

import av
from av.audio.resampler import AudioResampler

PROJECT_ROOT = Path(__file__).resolve().parents[1]
AUDIO_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "audio" / "hurt"
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-hero-hurt-sounds.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

CLASSES = ["amazon", "assassin", "barbarian", "druid", "necromancer", "paladin", "sorceress", "warlock"]

# Opus is the smallest thing a browser plays without a plugin. 24 kHz mono at
# 16 kbit/s keeps a short grunt near 2 KB.
ENCODED_SUFFIX = ".ogg"
ENCODED_SAMPLE_RATE = 24_000
ENCODED_BIT_RATE = 16_000

# A hero needs only a handful of hurt takes: five at most per class.
MAX_TAKES_PER_CLASS = 5


def encode(source: Path, destination: Path) -> int:
    """Re-encode one FLAC take to a tiny mono Ogg/Opus file."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    output = av.open(str(destination), mode="w", format="ogg")
    try:
        stream = output.add_stream("libopus", rate=ENCODED_SAMPLE_RATE, layout="mono")
        stream.bit_rate = ENCODED_BIT_RATE
        resampler = AudioResampler(format="s16", layout="mono", rate=ENCODED_SAMPLE_RATE)
        with av.open(str(source)) as recording:
            audio = recording.streams.audio[0]
            for frame in recording.decode(audio):
                for resampled in resampler.resample(frame):
                    for packet in stream.encode(resampled):
                        output.mux(packet)
            for packet in stream.encode(None):
                output.mux(packet)
    finally:
        output.close()
    return destination.stat().st_size


def prune(class_name: str, keep: list[str]) -> list[Path]:
    """Delete encoded takes of one class that this run did not import."""
    folder = AUDIO_ROOT / class_name
    if not folder.is_dir():
        return []
    kept = set(keep)
    removed: list[Path] = []
    for file in sorted(folder.iterdir()):
        if file.name in kept or not file.name.endswith(ENCODED_SUFFIX):
            continue
        if re.fullmatch(re.escape(class_name) + r"_gethit_\d+" + re.escape(ENCODED_SUFFIX), file.name):
            file.unlink()
            removed.append(file)
    return removed


def hurt_takes(source: Path, class_name: str) -> list[tuple[int, Path]]:
    """Every hit take of one class, ordered by the take number in its name."""
    folder = source / "hd" / "global" / "sfx" / "combat" / "player" / class_name
    if not folder.is_dir():
        return []
    takes: list[tuple[int, Path]] = []
    for file in folder.iterdir():
        match = re.fullmatch(re.escape(class_name) + r"_gethit_(\d+)_hd\.flac", file.name)
        if not match:
            continue
        takes.append((int(match.group(1)), file))
    takes.sort(key=lambda take: take[0])
    return takes


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--dry-run", action="store_true", help="report the takes and write nothing")
    args = parser.parse_args()
    source: Path = args.source
    if not (source / "hd" / "global" / "sfx" / "combat" / "player").is_dir():
        print(f"no player hurt takes under {source}")
        return 1

    table: dict[str, list[str]] = {}
    total = 0
    for class_name in CLASSES:
        takes = hurt_takes(source, class_name)[:MAX_TAKES_PER_CLASS]
        if not takes:
            print(f"{class_name:12s} NO HURT TAKES")
            continue
        names: list[str] = []
        paths: list[str] = []
        class_total = 0
        for number, file in takes:
            name = f"{class_name}_gethit_{number}{ENCODED_SUFFIX}"
            destination = AUDIO_ROOT / class_name / name
            if args.dry_run:
                size = file.stat().st_size
            elif destination.exists() and destination.stat().st_mtime >= file.stat().st_mtime:
                size = destination.stat().st_size
            else:
                size = encode(file, destination)
            class_total += size
            names.append(name)
            paths.append(f"assets/d2survivors/audio/hurt/{class_name}/{name}")
        pruned = prune(class_name, names)
        if pruned:
            print(f"{class_name:12s} removed {len(pruned)} extra take(s): "
                  + ", ".join(file.name for file in pruned))
        total += class_total
        table[class_name] = paths
        print(f"{class_name:12s} {len(paths):2d} take(s) -> {class_total // 1024} KB")

    if args.dry_run:
        print(f"\n{len(table)} classes, {sum(len(paths) for paths in table.values())} takes, "
              f"source {total // 1024} KB (before encoding)")
        return 0

    lines = [
        "/**",
        " * Every player class's recorded hurt takes, taken from the D2R extraction",
        " * and re-encoded to tiny mono Ogg/Opus files. Regenerate with",
        " * ``python tools/build_hero_hurt_sounds.py``.",
        " */",
        "export const HERO_HURT_SOUNDS: Record<string, readonly string[]> = {",
    ]
    for class_name in CLASSES:
        paths = table.get(class_name, [])
        if not paths:
            continue
        lines.append(f'  "{class_name}": [')
        for path in paths:
            lines.append(f'    "{path}",')
        lines.append("  ],")
    lines.append("};")
    lines.append("")
    GENERATED.write_text("\n".join(lines), encoding="utf-8")

    print(f"\n{len(table)} classes, {sum(len(paths) for paths in table.values())} takes, "
          f"{total // 1024} KB encoded")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
