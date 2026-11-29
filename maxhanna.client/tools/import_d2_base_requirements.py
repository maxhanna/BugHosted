"""Emit the strength, dexterity and level requirements of D2's item bases.

The D2R extract's weapons.txt and armor.txt carry each base's `reqstr`,
`reqdex` and `levelreq` columns. Those are the same numbers the community
tables (d2runewizard.com/bases) list, so the game can check equipment
requirements against the real master data instead of hand-written guesses.

Usage:
    python tools/import_d2_base_requirements.py
"""

from __future__ import annotations

import csv
import io
from pathlib import Path

SOURCE = Path(r"C:\Users\Saint\Desktop\d2\d2r extract\data")
EXCEL_FILES = ("weapons.txt", "armor.txt")
TARGET = Path(__file__).resolve().parent.parent / "src" / "app" / "d2survivors" / "d2-base-requirements.generated.ts"

# The game ships a few base names D2 itself never used. They borrow the
# requirements of the closest real base so no item is left without any.
ALIASES = {
    "chain hauberk": "Chain Mail",
    "kris": "Kriss",
    "staff": "Short Staff",
    "war javelin": "War Javelin",
}


def read_rows(path: Path) -> list[dict[str, str]]:
    text = path.read_text(encoding="cp1252")
    return list(csv.DictReader(io.StringIO(text), delimiter="\t"))


def integer(value: str | None) -> int:
    if not value:
        return 0
    try:
        return int(float(value))
    except ValueError:
        return 0


def collect(source: Path) -> dict[str, dict[str, int]]:
    bases: dict[str, dict[str, int]] = {}
    for filename in EXCEL_FILES:
        for row in read_rows(source / "global" / "excel" / filename):
            name = (row.get("name") or "").strip()
            if not name:
                continue
            strength = integer(row.get("reqstr"))
            dexterity = integer(row.get("reqdex"))
            level = integer(row.get("levelreq"))
            if not (strength or dexterity or level):
                continue
            key = name.lower()
            # The first row that has the name wins: exceptional and elite bases
            # carry their own distinct names, so duplicates are rare.
            bases.setdefault(key, {"strength": strength, "dexterity": dexterity, "level": level})
    for alias, real in ALIASES.items():
        source_row = bases.get(real.lower())
        if source_row:
            bases.setdefault(alias, dict(source_row))
    return bases


def collect_hands(source: Path) -> dict[str, str]:
    """Base name -> how many hands it takes, from weapons.txt's own flags.

    `2handed` fills both hands for everyone. `1or2handed` marks the two-handed
    swords, which a Barbarian alone may swing from one hand (D2 lets them dual
    wield Two-Handed Swords, Claymores and the rest of that family).
    """
    hands: dict[str, str] = {}
    for row in read_rows(source / "global" / "excel" / "weapons.txt"):
        name = (row.get("name") or "").strip()
        if not name:
            continue
        if integer(row.get("1or2handed")):
            hands.setdefault(name.lower(), "barbarian")
        elif integer(row.get("2handed")):
            hands.setdefault(name.lower(), "both")
    return hands


# weapons.txt's `type` column -> the family name printed on the item.
WEAPON_TYPE_LABELS = {
    "swor": "Sword",
    "axe": "Axe",
    "mace": "Mace",
    "hamm": "Hammer",
    "club": "Club",
    "scep": "Scepter",
    "wand": "Wand",
    "staf": "Staff",
    "bow": "Bow",
    "abow": "Bow",
    "xbow": "Crossbow",
    "spea": "Spear",
    "aspe": "Spear",
    "jave": "Javelin",
    "ajav": "Javelin",
    "pole": "Polearm",
    "knif": "Dagger",
    "tkni": "Throwing Knife",
    "taxe": "Throwing Axe",
    "tpot": "Throwing Potion",
    "h2h": "Claw",
    "h2h2": "Claw",
    "orb": "Orb",
}


def collect_weapon_types(source: Path) -> dict[str, str]:
    """Base name -> weapon family (Sword, Javelin, Spear, Bow...)."""
    kinds: dict[str, str] = {}
    for row in read_rows(source / "global" / "excel" / "weapons.txt"):
        name = (row.get("name") or "").strip()
        label = WEAPON_TYPE_LABELS.get((row.get("type") or "").strip().lower())
        if name and label:
            kinds.setdefault(name.lower(), label)
    return kinds


def write_weapon_types(kinds: dict[str, str], lines: list[str]) -> None:
    lines.append("")
    lines.append("/** Weapon family of each base, from weapons.txt's type column. */")
    lines.append("export const D2_WEAPON_TYPES: Readonly<Record<string, string>> = {")
    for name in sorted(kinds):
        escaped = name.replace("\\", "\\\\").replace('"', '\\"')
        lines.append(f'  "{escaped}": "{kinds[name]}",')
    lines.append("};")
    lines.append("")
    lines.append("/** The weapon family of a base (Sword, Javelin, Spear, Bow...), or undefined. */")
    lines.append("export function d2WeaponType(name: string | null | undefined): string | undefined {")
    lines.append('  if (!name) return undefined;')
    lines.append("  return D2_WEAPON_TYPES[name.trim().toLowerCase()];")
    lines.append("}")


def write_hands(hands: dict[str, str], lines: list[str]) -> None:
    lines.append("")
    lines.append('/** "both" fills both hands, "barbarian" only fills them for other classes. */')
    lines.append('export type D2WeaponHands = "both" | "barbarian";')
    lines.append("")
    lines.append("export const D2_WEAPON_HANDS: Readonly<Record<string, D2WeaponHands>> = {")
    for name in sorted(hands):
        escaped = name.replace("\\", "\\\\").replace('"', '\\"')
        lines.append(f'  "{escaped}": "{hands[name]}",')
    lines.append("};")
    lines.append("")
    lines.append("/** How many hands a weapon base takes, or undefined for a one-hander. */")
    lines.append("export function d2WeaponHands(name: string | null | undefined): D2WeaponHands | undefined {")
    lines.append('  if (!name) return undefined;')
    lines.append("  return D2_WEAPON_HANDS[name.trim().toLowerCase()];")
    lines.append("}")


def write_table(bases: dict[str, dict[str, int]], hands: dict[str, str], kinds: dict[str, str], target: Path) -> None:
    lines = [
        "// Generated by tools/import_d2_base_requirements.py - do not edit by hand.",
        "// Base item name (lower case) -> the strength, dexterity and level D2 requires",
        "// to wear it. Numbers come from the D2R extract's weapons.txt and armor.txt",
        "// (the same table d2runewizard.com/bases lists).",
        "",
        "export interface D2BaseRequirement {",
        "  strength: number;",
        "  dexterity: number;",
        "  level: number;",
        "}",
        "",
        "export const D2_BASE_REQUIREMENTS: Readonly<Record<string, D2BaseRequirement>> = {",
    ]
    for name in sorted(bases):
        row = bases[name]
        escaped = name.replace("\\", "\\\\").replace('"', '\\"')
        lines.append(
            f'  "{escaped}": {{ strength: {row["strength"]}, dexterity: {row["dexterity"]}, '
            f'level: {row["level"]} }},'
        )
    lines.append("};")
    lines.append("")
    lines.append("/** The requirements of a base by its display name, or undefined when it has none. */")
    lines.append("export function d2BaseRequirements(")
    lines.append("  name: string | null | undefined,")
    lines.append("): D2BaseRequirement | undefined {")
    lines.append('  if (!name) return undefined;')
    lines.append("  return D2_BASE_REQUIREMENTS[name.trim().toLowerCase()];")
    lines.append("}")
    write_hands(hands, lines)
    write_weapon_types(kinds, lines)
    lines.append("")
    target.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    bases = collect(SOURCE)
    hands = collect_hands(SOURCE)
    kinds = collect_weapon_types(SOURCE)
    write_table(bases, hands, kinds, TARGET)
    print(
        f"wrote {len(bases)} base requirement rows, {len(hands)} weapon hand rows and "
        f"{len(kinds)} weapon type rows to {TARGET}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
