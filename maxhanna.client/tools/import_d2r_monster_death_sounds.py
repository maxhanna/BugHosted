"""Copy every monster's recorded death cry out of the D2R extraction.

Diablo II keeps one take per monster under ``data/global/sfx/monster/<family>``
as lossless FLAC. The retail tables name them: ``global/excel/monstats.txt``
gives each monster a ``MonSound`` id, ``monsounds.txt`` gives that id its
``DeathSound`` (for example ``fallen_death_1``) and ``sounds.txt`` resolves the
sound to a ``FileName``. A sound row can redirect to another row (the HD take),
so the chain is followed until a row carries a file that exists on disk.

Every take is decoded and re-encoded to a tiny mono Ogg/Opus file at 16 kbit/s
and 24 kHz: a death cry is one second of noise behind a fight, so size matters
and fidelity does not. Up to three takes are kept per monster so two kills in a
row are not the same recording.

The species names are this game's own: ``ALIASES`` points a species at the
monster row it borrows, and every species that resolves is written to
``d2-monster-death-sounds.generated.ts`` for the game to play on death.

Run with:
    python tools/import_d2r_monster_death_sounds.py
    python tools/import_d2r_monster_death_sounds.py --dry-run
    python tools/import_d2r_monster_death_sounds.py --source "C:/path/to/d2r extract/data"
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

import av
from av.audio.resampler import AudioResampler

PROJECT_ROOT = Path(__file__).resolve().parents[1]
AUDIO_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "audio" / "monsters"
GENERATED = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-monster-death-sounds.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

# Opus is the smallest thing a browser plays without a plugin. 24 kHz mono at
# 16 kbit/s keeps a one-second cry near 2 KB, so the whole bestiary is a few
# hundred kilobytes.
ENCODED_SUFFIX = ".ogg"
ENCODED_SAMPLE_RATE = 24_000
ENCODED_BIT_RATE = 16_000
MAX_TAKES_PER_SPECIES = 3

# This game's species -> the row in monstats.txt that owns its voice. The retail
# rows are numbered per tier (``skeleton1``..``skeleton8``), so the borrowed row
# is written out here rather than guessed.
ALIASES: dict[str, str] = {
    "andariel": "andariel",
    "baal": "baal",
    "baalsMinion": "baalminion1",
    "balrog": "megademon1",
    # The Act II desert families: the bats, the mummies, the vultures, the dune
    # beasts, the scarab beetles and the two cat folk each borrow the row whose
    # ``MonSound`` carries their family's voice. Horror Mage is a skeleton mage
    # row, so its death take is the skeleton family's, as the other mages' are.
    "batDemon": "batdemon1",
    "horrorMage": "skmage_fire4",
    "mummy": "mummy1",
    "huntress": "pantherwoman1",
    "vultureDemon": "vulture1",
    "dungSoldier": "scarab1",
    "duneBeast": "baboon1",
    "ghoulLord": "vampire1",
    "slinger": "slinger1",
    "bloodGolem": "bloodgolem",
    "bloodLord": "bloodlord1",
    "blunderbore": "blunderbore1",
    "boneFetish": "bonefetish1",
    "coldworm": "maggotqueen1",
    "council": "councilmember1",
    # The Act I families: the Corrupt Rogues share one voice, the Skeleton
    # Archers the skeleton family's, the Devilkin the Fallen family's (both are
    # drawn from FA) and the Vampires their own.
    "corruptRogue": "corruptrogue1",
    "devilkin": "fallen1",
    "skeletonArcher": "skeleton1",
    "vampire": "vampire1",
    # The Hell Bovine's own row: the cow's low bellow on its way down. The Cow
    # King is the same monster row, so he borrows the same takes.
    "hellBovine": "hellbovine",
    # The Act III families: the Sucker is the giant mosquito's own row, the
    # Thorned Hulk and the Thrasher are the first and third TH rows, the Bog
    # Creature is the second frog demon, the Tree Lurker the fourth leaper, the
    # Swarmer the first swarm bug, the Soul Killer the fourth fetish and the
    # Fetish Blowpipe the first blowpipe fetish.
    "giantMosquito": "mosquito1",
    "thornHulk": "thornhulk1",
    "thrasher": "thornhulk3",
    "bogCreature": "frogdemon2",
    "treeLurker": "sandleaper4",
    "swarmer": "swarm1",
    "soulKiller": "fetish4",
    "fetishBlowpipe": "fetishblow1",
    # The Dark Stalker is the third Corrupt Rogue row and the Wraith family has
    # one voice; the Specter and the Apparition are its third and fourth rows.
    "darkStalker": "corruptrogue3",
    "wraith": "wraith2",
    "specter": "wraith3",
    "apparition": "wraith4",
    "deathMauler": "deathmauler1",
    "diablo": "diablo",
    "duriel": "duriel",
    "fetish": "fetish1",
    "fetishShaman": "fetishshaman1",
    "fireGolem": "firegolem",
    "fallen": "fallen1",
    "goatman": "goatman1",
    "golem": "irongolem",
    "heartOfWolverine": "oaksage",
    "ironGolem": "irongolem",
    "leaper": "sandleaper1",
    "maggotEgg": "maggotegg1",
    "mephisto": "mephisto",
    "minotaur": "minion1",
    "sandRaider": "sandraider1",
    "skeletalMageCold": "skmage_cold1",
    "skeletalMageFire": "skmage_fire1",
    "skeletalMageLightning": "skmage_ltng1",
    "skeletalMagePoison": "skmage_pois1",
    "spiderDemon": "minispider",
    "nihlathak": "nihlathakboss",
    "oakSage": "oaksage",
    "painWorm": "painworm1",
    "radament": "radament",
    "regurgitator": "regurgitator1",
    "salamander": "clawviper1",
    "sandMaggot": "sandmaggot1",
    "sandMaggotQueen": "maggotqueen1",
    "sandMaggotYoung": "maggotbaby1",
    "scarab": "scarab1",
    "shadowMaster": "shadowmaster",
    "shadowWarrior": "shadowwarrior",
    "siegeBeast": "siegebeast1",
    "skeleton": "skeleton1",
    "skeletonWarrior": "skeleton2",
    "spiritOfBarbs": "oaksage",
    "spikeFiend": "quillbear1",
    "vileChild": "vilechild1",
    "vileMother": "vilemother1",
    "wendigo": "snowyeti1",
    "wolf": "fenris",
    "zombie": "zombie",
    "grizzly": "bear",
}

# Monsters whose table row carries no death sound, or whose death is recorded
# under another name. These are the takes that exist in ``sounds.txt``.
DEATH_OVERRIDES: dict[str, tuple[str, ...]] = {
    "grizzly": ("yeti_death_1", "yeti_death_2", "yeti_death_3"),
    "minotaur": ("minion_death_a_hd1", "minion_death_a_hd2", "minion_death_a_hd3"),
    "nihlathak": ("quest_nihlathakdeath",),
    "skeletalMageCold": ("skeleton_death_1", "skeleton_death_2", "skeleton_death_3"),
    "skeletalMageFire": ("skeleton_death_4", "skeleton_death_5", "skeleton_death_6"),
    "skeletalMageLightning": ("skeleton_death_1", "skeleton_death_2", "skeleton_death_3"),
    "skeletalMagePoison": ("skeleton_death_4", "skeleton_death_5", "skeleton_death_6"),
    "spiderDemon": ("spider_death_1", "spider_death_2", "spider_death_3"),
    "spikeFiend": ("creature_bug_1", "creature_bug_2", "creature_bug_3"),
    "wolf": ("yeti_death_4", "yeti_death_5", "yeti_death_6"),
}


def read_table(path: Path) -> list[dict[str, str]]:
    """Read a tab-separated Diablo II export table into one dict per row."""
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = [line for line in text.splitlines() if line.strip()]
    header = lines[0].split("\t")
    rows: list[dict[str, str]] = []
    for line in lines[1:]:
        cells = line.split("\t")
        rows.append({name: (cells[index] if index < len(cells) else "") for index, name in enumerate(header)})
    return rows


def resolve_sound_file(source: Path, sound_id: str, sounds: dict[str, dict[str, str]]) -> Path | None:
    """Follow a sound row's redirect chain to the first file that exists."""
    seen: set[str] = set()
    current = sound_id
    while current and current not in seen:
        seen.add(current)
        row = sounds.get(current)
        if not row:
            return None
        file_name = row.get("FileName", "").strip().replace("\\", "/")
        if file_name:
            for root in (source / "global" / "sfx", source / "hd" / "global" / "sfx",
                         source / "global", source / "hd" / "global"):
                candidate = root / file_name
                if candidate.is_file():
                    return candidate
        current = row.get("Redirect", "").strip()
    return None


def death_takes(death_id: str, sounds: dict[str, dict[str, str]]) -> list[str]:
    """The death group's own takes: ``x_death_1``, ``x_death_2`` and so on."""
    stem = re.sub(r"_\d+$", "", death_id)
    takes = [sound_id for sound_id in sounds
             if re.fullmatch(re.escape(stem) + r"_\d+", sound_id)]
    if not takes:
        return [death_id] if death_id in sounds else []
    takes.sort(key=lambda sound_id: int(sound_id.rsplit("_", 1)[1]))
    return takes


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


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--dry-run", action="store_true", help="report the mapping and write nothing")
    args = parser.parse_args()
    source: Path = args.source
    excel = source / "global" / "excel"
    if not (excel / "monsounds.txt").is_file():
        print(f"no Diablo II tables under {excel}")
        return 1

    monsters = read_table(excel / "monstats.txt")
    mon_sounds = {row["Id"]: row for row in read_table(excel / "monsounds.txt")}
    sounds = {row["Sound"]: row for row in read_table(excel / "sounds.txt")}

    species = sorted(ALIASES)
    resolved: dict[str, list[Path]] = {}
    missing: list[str] = []
    for name in species:
        row_id = ALIASES[name]
        monster = next((row for row in monsters if row["Id"] == row_id), None)
        sound_id = (monster or {}).get("MonSound", "").strip() or row_id
        death_row = mon_sounds.get(sound_id) or {}
        death_id = death_row.get("DeathSound", "").strip()
        takes = list(DEATH_OVERRIDES.get(name, ()))
        if not takes and death_id:
            takes = death_takes(death_id, sounds)
        files: list[Path] = []
        for take in takes:
            found = resolve_sound_file(source, take, sounds)
            if found is not None and found not in files:
                files.append(found)
            if len(files) >= MAX_TAKES_PER_SPECIES:
                break
        if files:
            resolved[name] = files
        else:
            missing.append(name)

    total = 0
    for name, files in resolved.items():
        sizes = []
        for index, file in enumerate(files, start=1):
            destination = AUDIO_ROOT / name / f"death{index}{ENCODED_SUFFIX}"
            if args.dry_run:
                sizes.append(file.stat().st_size)
            else:
                sizes.append(encode(file, destination))
        total += sum(sizes)
        print(f"{name:22s} {len(files)} take(s) from {files[0].name} -> {sum(sizes) // 1024} KB")
    for name in missing:
        print(f"{name:22s} NO DEATH TAKE")

    if args.dry_run:
        print(f"\n{len(resolved)} species, {sum(len(files) for files in resolved.values())} takes, "
              f"source {total // 1024} KB (before encoding)")
        return 0

    lines = [
        "/**",
        " * Each monster's own recorded death cry, taken from the D2R extraction and",
        " * re-encoded to tiny mono Ogg/Opus takes. Regenerate with",
        " * ``python tools/import_d2r_monster_death_sounds.py``.",
        " */",
        "export const MONSTER_DEATH_SOUNDS: Record<string, readonly string[]> = {",
    ]
    for name in sorted(resolved):
        count = len(resolved[name])
        paths = ", ".join(
            f'"assets/d2survivors/audio/monsters/{name}/death{index}.ogg"'
            for index in range(1, count + 1)
        )
        lines.append(f'  "{name}": [{paths}],')
    lines.append("};")
    lines.append("")
    GENERATED.write_text("\n".join(lines), encoding="utf-8")

    print(f"\n{len(resolved)} species, {sum(len(files) for files in resolved.values())} takes, "
          f"{total // 1024} KB encoded")
    print(f"missing: {', '.join(missing) if missing else 'none'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
