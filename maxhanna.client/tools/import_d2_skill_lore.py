"""Import each skill's Lore paragraph from The Arreat Summit skill pages.

The game's skill tree lists 210 skills across seven classes; each of them has a
short flavour paragraph on Blizzard's official Diablo II site, written above the
skill's "Effect" line. This writes those paragraphs into a generated data file
keyed by the name the game itself uses, which is what the skill tooltip in the
skill panel reads.

Run from maxhanna.client:  python tools/import_d2_skill_lore.py
"""

import csv
import html
import io
import json
import re
import sys
import urllib.request
from pathlib import Path

BASE = "https://classic.battle.net/diablo2exp/skills/"
PAGES = [
    "amazon-bow.shtml", "amazon-javelin.shtml", "amazon-passive.shtml",
    "assassin-martialarts.shtml", "assassin-shadow.shtml", "assassin-traps.shtml",
    "barbarian-combatmasteries.shtml", "barbarian-combatskills.shtml", "barbarian-warcries.shtml",
    "druid-elemental.shtml", "druid-shapeshifting.shtml", "druid-summoning.shtml",
    "necromancer-curses.shtml", "necromancer-poison.shtml", "necromancer-summoning.shtml",
    "paladin-combat.shtml", "paladin-defense.shtml", "paladin-offense.shtml",
    "sorceress-cold.shtml", "sorceress-fire.shtml", "sorceress-lightning.shtml",
]

# The site titles a few skills differently from the game's own skill list.
ALIASES = {
    "fireball": "Fire Ball",
    "iceblast": "Ice Blast",
    "raise skeletal mage": "Skeletal Mage",
    "raise skeletal mage".lower(): "Skeletal Mage",
    "thunderstorm": "Thunder Storm",
}

# Some skills open with the site's own label (a charge-up, a form-only note)
# instead of straight lore; the label is not part of the paragraph.
LABEL = re.compile(
    r"^(?:(?:Werewolf|Werebear|Werewolf or Werebear) Only\s+)?"
    r"(?:Effect|Passive Effect|Charge-?\s*[uU]p Skill|Finishing Move|Player vs Player)\s*:\s*",
    re.I,
)

SKILL_TREE = "src/app/d2survivors/d2survivors-skill-tree.data.ts"
OUTPUT = "src/app/d2survivors/d2-skill-lore.generated.ts"
SKILL_PATTERN = re.compile(r'skill(?:WithVisual)?\("([^"]+)"')
ENTRY_PATTERN = re.compile(r'^  (".*?"): (".*"),$')

# Reign of the Warlock postdates the guidebook, so its skills have no page
# there. Their lore is the game's own description from local/lng strings.
D2R_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
D2R_NAMES = {
    "Levitation Mastery": "Levitate",
    "Hex: Bane": "Hex Bane",
    "Hex: Purge": "Hex Purge",
    "Hex: Siphon": "Hex Siphon",
    "Sigil: Lethargy": "Sigil Lethargy",
    "Sigil: Rancor": "Sigil Rancor",
    "Sigil: Death": "Sigil Death",
    "Miasma Chain": "Miasma Chains",
}

EFFECT = re.compile(r"<b>\s*(?:passive\s+)?effect\s*</b>\s*:?\s*", re.I)
STOP = re.compile(r"<b>\s*(?:passive\s+)?effect\s*</b>|<table|</body>", re.I)
LEAD = re.compile(r"(?:\s|<p\s*>|<br\s*/?>)*", re.I)
FIRST_PARAGRAPH = re.compile(r"<p\s*>|<table|</body>", re.I)


def fetch(url: str) -> str:
    with urllib.request.urlopen(url, timeout=30) as response:
        return response.read().decode("latin-1")


def strip(text: str) -> str:
    text = re.sub(r"<br\s*/?>", " ", text, flags=re.I)
    text = re.sub(r"<p\s*>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def canonical(name: str, known: dict[str, str]) -> str:
    key = name.strip().lower()
    return ALIASES.get(key) or known.get(key) or name.strip()


def parse_page(body: str, known: dict[str, str]) -> dict[str, str]:
    lore_by_name: dict[str, str] = {}
    for chunk in re.split(r'<a name="[^"]+"></a>', body)[1:]:
        heading = re.search(r"<b>\s*([^<]{2,60}?)\s*</", chunk)
        if not heading:
            continue
        name = canonical(strip(heading.group(1)), known)
        table_end = chunk.lower().find("</table>")
        if table_end < 0:
            continue
        rest = chunk[table_end + len("</table>"):]
        rest = rest[LEAD.match(rest).end():]
        effect = EFFECT.match(rest)
        if effect:
            # The site gives the description after the Effect label for the
            # passive and shape-shifting skills.
            rest = rest[effect.end():]
            stop = FIRST_PARAGRAPH.search(rest)
        else:
            stop = STOP.search(rest)
        lore = LABEL.sub("", strip(rest[: stop.start()] if stop else rest))
        if lore and name not in lore_by_name:
            lore_by_name[name] = lore
    return lore_by_name


def read_generated() -> dict[str, str]:
    """The lore already on disk, so the Warlock pass needs no network."""
    found: dict[str, str] = {}
    for line in io.open(OUTPUT, encoding="utf-8").read().splitlines():
        match = ENTRY_PATTERN.match(line)
        if match:
            found[json.loads(match.group(1))] = json.loads(match.group(2))
    return found


def d2r_warlock_skills(source: Path) -> list[str]:
    """The Warlock's skill names as the project spells them."""
    excel = source / "global" / "excel"
    strings = {
        entry["Key"].lower(): (entry.get("enUS") or "").strip()
        for entry in json.loads((source / "local" / "lng" / "strings" / "skills.json").read_text(encoding="utf-8-sig"))
        if entry.get("Key")
    }
    descriptions = {
        row["skilldesc"]: row
        for row in csv.DictReader(io.open(excel / "skilldesc.txt", encoding="latin-1"), delimiter="	")
    }
    lore: dict[str, str] = {}
    with io.open(excel / "skills.txt", encoding="latin-1") as handle:
        for row in csv.DictReader(handle, delimiter="	"):
            if row.get("charclass") != "war":
                continue
            description = descriptions.get(row["skilldesc"])
            if not description:
                continue
            name = strings.get(description["str name"].lower(), row["skill"])
            text = re.sub(r"\s+", " ", strings.get(description["str long"].lower(), "")).strip()
            if text:
                lore[D2R_NAMES.get(name, name)] = text
    return lore


def main() -> None:
    # --d2r-only refreshes just the Reign of the Warlock entries from the game
    # files, leaving the guidebook's 210 paragraphs as they were written.
    d2r_only = "--d2r-only" in sys.argv[1:]
    source = io.open(SKILL_TREE, encoding="utf-8").read()
    skills = SKILL_PATTERN.findall(source)
    known = {name.lower(): name for name in skills}

    found: dict[str, str] = read_generated() if d2r_only else {}
    if not d2r_only:
        for page in PAGES:
            for name, lore in parse_page(fetch(BASE + page), known).items():
                found.setdefault(name, lore)
    for name, lore in d2r_warlock_skills(D2R_SOURCE).items():
        found.setdefault(name, lore)

    lines = [
        "/* Generated by tools/import_d2_skill_lore.py - do not edit by hand. */",
        "",
        "/**",
        " * Each skill's Lore paragraph from The Arreat Summit, Blizzard's own",
        " * Diablo II site, keyed by the name the game's skill list uses. The skill",
        " * panel prints this under the skill's own description.",
        " * The Warlock's entries come from the game's own description strings:",
        " * Reign of the Warlock postdates the guidebook.",
        " */",
        "export const D2_SKILL_LORE: Readonly<Record<string, string>> = {",
    ]
    for name in sorted(skills):
        lore = found.get(name)
        if not lore:
            continue
        lines.append(f"  {json.dumps(name, ensure_ascii=False)}: {json.dumps(lore, ensure_ascii=False)},")
    lines.append("};")
    lines.append("")

    with io.open(OUTPUT, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(lines))

    missing = [name for name in skills if name not in found]
    print(f"wrote {len(skills) - len(missing)} of {len(skills)} skills' lore to {OUTPUT}")
    if missing:
        print("missing:", ", ".join(sorted(missing)))


if __name__ == "__main__":
    main()
