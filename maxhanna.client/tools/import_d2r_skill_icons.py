"""Import the original Diablo II: Resurrected skill icons.

D2R keeps one HD icon sheet per class under
`hd/global/ui/spells/<class>/<prefix>skillicon.sprite`. Each sheet is a raw
red-first texture with 60 horizontally tiled 130x130 frames: two frames per
skill.
`skilldesc.txt` supplies the frame index (`IconCel`) and `skills.txt` supplies
the class, while `skills.json` resolves each skill's display name.

The generated icons are written under `assets/d2survivors/skills/<class>/` and
`d2-skill-icons.generated.ts` maps every class skill name to its icon.

Usage:
    python tools/import_d2r_skill_icons.py
    python tools/import_d2r_skill_icons.py --source "C:/path/to/d2r/data"
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import struct
from pathlib import Path

from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "skills"
GENERATED_MAP = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-skill-icons.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
SPRITE_HEADER = struct.Struct("<4sHHIIIIIIII")

CLASS_SHEETS = {
    "ama": ("amazon", "amskillicon.sprite"),
    "ass": ("assassin", "asskillicon.sprite"),
    "bar": ("barbarian", "baskillicon.sprite"),
    "dru": ("druid", "drskillicon.sprite"),
    "nec": ("necromancer", "neskillicon.sprite"),
    "pal": ("paladin", "paskillicon.sprite"),
    "sor": ("sorceress", "soskillicon.sprite"),
    "war": ("warlock", "waskillicon.sprite"),
}

# Skills no class owns live in the shared spell sheet the game draws its
# general icons from, not in a class sheet. Unsummon is the one this project
# hands to every hero who keeps servants; Town Portal is handed to every hero
# with a tome of scrolls. Each pair is the skills.txt row name and the name
# this project uses for it.
GENERAL_SHEET = ("general", "submenu/skillicon.sprite")
GENERAL_SKILLS = (
    ("Unsummon", "Unsummon"),
    ("TownPortal", "Town Portal"),
)

# Skill labels the game writes one way and this project's skill tree names
# another. Keyed by the game's label, valued with the name used here.
PROJECT_SKILL_NAMES = {
    "Raise Skeletal Mage": "Skeletal Mage",
    # The remaster renamed Diablo II's Sword Mastery to Blade Mastery; this
    # project keeps the original name, which also slugs to the shipped icon.
    "Blade Mastery": "Sword Mastery",
}


def read_tsv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="latin-1") as handle:
        return list(csv.DictReader(handle, delimiter="\t"))


def read_strings(path: Path) -> dict[str, str]:
    strings = json.loads(path.read_text(encoding="utf-8-sig"))
    return {
        entry["Key"].lower(): (entry.get("enUS") or "").strip()
        for entry in strings
        if entry.get("Key")
    }


def load_sprite(path: Path) -> tuple[int, int, Image.Image]:
    """Return the frame width, frame height and horizontally tiled atlas."""
    data = path.read_bytes()
    if len(data) < SPRITE_HEADER.size:
        raise ValueError(f"{path.name} is too short for a D2R sprite")
    (
        magic, pixel_format, height, width, frame_height, _reserved0,
        frame_count, _reserved1, _reserved2, byte_count, bytes_per_pixel,
    ) = SPRITE_HEADER.unpack_from(data)
    if magic != b"SpA1":
        raise ValueError(f"{path.name} has unexpected sprite magic {magic!r}")
    if pixel_format != 31 or bytes_per_pixel != 4:
        raise ValueError(f"{path.name} is not an uncompressed 32-bit sprite")
    if height != frame_height or not frame_count or width % frame_count:
        raise ValueError(f"{path.name} has inconsistent frame dimensions")
    frame_width = width // frame_count
    pixels = data[SPRITE_HEADER.size:]
    if byte_count != len(pixels) or byte_count != width * height * bytes_per_pixel:
        raise ValueError(f"{path.name} has an inconsistent pixel payload")
    # The SpA1 textures are stored red-first, like the cursor and portrait
    # sprites. Reading them blue-first swaps red and blue, which turns the
    # game's gold, amber and warm flesh tones into a blue cast.
    atlas = Image.frombytes("RGBA", (width, height), pixels, "raw", "RGBA")
    return frame_width, frame_height, atlas


# Warlock skills are labelled with a tab prefix ("Hex: Bane") in the game's
# strings while the project's skill tables also know the bare form. Both names
# map to the same icon so either spelling resolves.
PROJECT_SKILL_ALIASES = {
    "Levitation Mastery": ("Levitate",),
    "Hex: Bane": ("Hex Bane",),
    "Hex: Siphon": ("Hex Siphon",),
    "Hex: Purge": ("Hex Purge",),
    "Sigil: Lethargy": ("Sigil Lethargy",),
    "Sigil: Rancor": ("Sigil Rancor",),
    "Sigil: Death": ("Sigil Death",),
    "Miasma Chain": ("Miasma Chains",),
}


def slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extracted data directory")
    parser.add_argument("--list", action="store_true", help="list the icons that would be imported")
    args = parser.parse_args()

    excel_root = args.source / "global" / "excel"
    spells_root = args.source / "hd" / "global" / "ui" / "spells"
    skills = read_tsv(excel_root / "skills.txt")
    skill_desc = {row["skilldesc"]: row for row in read_tsv(excel_root / "skilldesc.txt")}
    strings = read_strings(args.source / "local" / "lng" / "strings" / "skills.json")

    icons: list[tuple[str, str, str, Image.Image]] = []
    for class_id, (folder, sprite_name) in CLASS_SHEETS.items():
        class_skills = [row for row in skills if row["charclass"] == class_id]
        if len(class_skills) != 30:
            raise RuntimeError(f"{class_id} has {len(class_skills)} skills rather than 30")
        frame_width, frame_height, atlas = load_sprite(spells_root / folder / sprite_name)
        frames = atlas.width // frame_width
        for skill in class_skills:
            description = skill_desc.get(skill["skilldesc"])
            if not description:
                raise RuntimeError(f"{skill['skill']} has no skilldesc row")
            display_name = strings.get(description["str name"].lower(), skill["skill"])
            output_name = PROJECT_SKILL_NAMES.get(display_name, display_name)
            icon_cel = int(description["IconCel"])
            if not 0 <= icon_cel < frames:
                raise RuntimeError(f"{display_name} points at icon frame {icon_cel}, sheet has {frames}")
            frame = atlas.crop((icon_cel * frame_width, 0, (icon_cel + 1) * frame_width, frame_height))
            icons.append((class_id, output_name, folder, frame))
            for alias in PROJECT_SKILL_ALIASES.get(output_name, ()):
                icons.append((class_id, alias, folder, frame))

    names = [name for _class_id, name, _folder, _frame in icons]
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise RuntimeError(f"duplicate skill icon names: {', '.join(duplicates)}")

    general_folder, general_sprite = GENERAL_SHEET
    frame_width, frame_height, atlas = load_sprite(spells_root / general_sprite)
    frames = atlas.width // frame_width
    for skill_name, output_name in GENERAL_SKILLS:
        skill = next((row for row in skills if row["skill"] == skill_name), None)
        if not skill:
            raise RuntimeError(f"{skill_name} has no skills.txt row")
        description = skill_desc.get(skill["skilldesc"])
        if not description:
            raise RuntimeError(f"{skill_name} has no skilldesc row")
        icon_cel = int(description["IconCel"])
        if not 0 <= icon_cel < frames:
            raise RuntimeError(f"{skill_name} points at icon frame {icon_cel}, sheet has {frames}")
        frame = atlas.crop((icon_cel * frame_width, 0, (icon_cel + 1) * frame_width, frame_height))
        icons.append((general_folder, output_name, general_folder, frame))

    if args.list:
        for class_id, name, folder, _frame in icons:
            print(f"{class_id}\t{folder}\t{name}")
        print(f"{len(icons)} icons")
        return

    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    generated = [
        "// Generated by tools/import_d2r_skill_icons.py. Do not edit by hand.",
        "// Original Diablo II: Resurrected HD skill icons, keyed by skill name.",
        "export const D2_SKILL_ICON_PATHS: Readonly<Record<string, string>> = {",
    ]
    saved: set[Path] = set()
    for _class_id, name, folder, frame in icons:
        relative = Path(folder) / f"{slug(name)}.webp"
        output = ASSET_ROOT / relative
        output.parent.mkdir(parents=True, exist_ok=True)
        if output not in saved:
            frame.save(output, "WEBP", quality=92, method=6)
            saved.add(output)
        generated.append(
            f'  {json.dumps(name)}: "assets/d2survivors/skills/{relative.as_posix()}",'
        )
    generated.extend(["};", ""])
    # The generated map is committed with the repository's CRLF endings.
    GENERATED_MAP.write_bytes("\r\n".join(generated).encode("utf-8"))
    print(f"Imported {len(icons)} skill icons into {ASSET_ROOT.relative_to(PROJECT_ROOT)}")
    print(f"Wrote {GENERATED_MAP.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
