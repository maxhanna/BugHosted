"""Import Diablo II quality levels, treasure classes and affix levels.

Reads the D2R extract's base item tables (weapons.txt, armor.txt, misc.txt),
unique/set item tables and the magic prefix/suffix tables, then writes the
loot lookup tables and adds qlvl/reqLvl to every generated unique and set item.

Usage:
    python tools/import_d2_loot_tables.py
"""

from __future__ import annotations

import csv
import io
import json
import re
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
APP_ROOT = PROJECT_ROOT / "src" / "app" / "d2survivors"
DEFAULT_SOURCES = (
    Path(r"D:/d2/d2r extract/data"),
    Path(r"D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)
TARGET = APP_ROOT / "d2-loot-tables.generated.ts"
ASSETS = APP_ROOT / "d2-item-assets.generated.ts"
AFFIXES = APP_ROOT / "d2-item-affixes.ts"

EXCEL_FILES = ("weapons.txt", "armor.txt", "misc.txt")

BASE_ALIASES = {
    "chain hauberk": "chain mail",
    "kris": "kriss",
    "staff": "short staff",
    "leather cap": "cap",
    "gold amulet": "amulet",
    "ring of the artisan": "ring",
    "crimson small charm": "small charm",
    "azure small charm": "small charm",
    "barbarian battle axe": "battle axe",
    "barbarian great sword": "great sword",
    "barbarian throwing axe": "throwing axe",
    "soulstone shard": "small charm",
}

# Custom bases without a row in the D2 excel tables. Their qlvl follows the
# level at which this game starts dropping them.
CUSTOM_BASES = {
    "old book": {"qlvl": 3, "reqLvl": 3},
    "tome": {"qlvl": 6, "reqLvl": 6},
    "codex": {"qlvl": 12, "reqLvl": 12},
    "compendium": {"qlvl": 15, "reqLvl": 15},
    "grimoire": {"qlvl": 18, "reqLvl": 18},
    "burnt text": {"qlvl": 24, "reqLvl": 24},
    "dark tome": {"qlvl": 29, "reqLvl": 29},
    "dark codex": {"qlvl": 33, "reqLvl": 33},
    "possessed compendium": {"qlvl": 36, "reqLvl": 36},
    "possessed grimoire": {"qlvl": 40, "reqLvl": 40},
    "forgotten volume": {"qlvl": 44, "reqLvl": 44},
    "occult tome": {"qlvl": 49, "reqLvl": 49},
    "occult codex": {"qlvl": 50, "reqLvl": 50},
    "blasphemous compendium": {"qlvl": 60, "reqLvl": 60},
    "blasphemous grimoire": {"qlvl": 65, "reqLvl": 65},
}


def find_source() -> Path:
    for source in DEFAULT_SOURCES:
        if (source / "global" / "excel" / "weapons.txt").exists():
            return source
    raise SystemExit("D2R extract not found; set DEFAULT_SOURCES in import_d2_loot_tables.py")


def read_rows(source: Path, filename: str) -> list[dict[str, str]]:
    path = source / "global" / "excel" / filename
    text = path.read_text(encoding="cp1252")
    return list(csv.DictReader(io.StringIO(text), delimiter="\t"))


def integer(value: str | None, default: int = 0) -> int:
    if not value:
        return default
    try:
        return int(round(float(value)))
    except ValueError:
        return default


def tc_for(qlvl: int) -> int:
    return max(3, ((max(qlvl, 1) + 2) // 3) * 3)


def load_item_names(source: Path) -> dict[str, str]:
    path = source / "local" / "lng" / "strings" / "item-names.json"
    if not path.exists():
        return {}
    rows = json.loads(path.read_text(encoding="utf-8-sig"))
    return {row["Key"]: row["enUS"] for row in rows if row.get("Key") and row.get("enUS")}


def parse_asset_arrays(text: str) -> tuple[list[dict], list[dict]]:
    def parse(start: str, end: str) -> list[dict]:
        block = text[text.index(start):text.index(end)]
        block = block[block.index("["):block.rindex("]") + 1]
        block = re.sub(r",\s*([\]}])", r"\1", block)
        return json.loads(block)

    return (
        parse("export const D2_UNIQUE_ITEMS", "export const D2_UNIQUE_ITEM_BY_NAME"),
        parse("export const D2_SET_ITEMS", "export const D2_SET_ITEM_BY_NAME"),
    )


def write_asset_array(text: str, start: str, end: str, items: list[dict]) -> str:
    begin = text.index(start)
    finish = text.index(end)
    lines = [start + " [\n"]
    for item in items:
        lines.append(json.dumps(item, indent=2, ensure_ascii=False) + ",\n")
    lines.append("];\n\n")
    return text[:begin] + "".join(lines) + text[finish:]


def build_base_tables(source: Path) -> dict[str, dict[str, int]]:
    bases: dict[str, dict[str, int]] = {}
    codes: dict[str, str] = {}
    for filename in EXCEL_FILES:
        for row in read_rows(source, filename):
            name = (row.get("name") or "").strip()
            if not name:
                continue
            key = name.lower()
            qlvl = max(0, integer(row.get("level")))
            req_lvl = max(0, integer(row.get("levelreq")))
            magic_lvl = max(0, integer(row.get("magic lvl")))
            codes[(row.get("code") or "").strip().lower()] = key
            bases.setdefault(key, {"qlvl": qlvl, "reqLvl": req_lvl, "magicLvl": magic_lvl})
    for alias, real in BASE_ALIASES.items():
        row = bases.get(real.lower())
        if row:
            bases.setdefault(alias, dict(row))
    for name, info in CUSTOM_BASES.items():
        bases.setdefault(name, {**info, "magicLvl": 0})
    base_codes = {key: row for key, row in codes.items()}
    return bases, base_codes


def collect_named_loot(source: Path, uniques: list[dict], sets: list[dict]) -> tuple[list[dict], list[dict], dict[str, dict[str, int]]]:
    item_names = load_item_names(source)
    code_to_base: dict[str, str] = {}
    for filename in EXCEL_FILES:
        for row in read_rows(source, filename):
            code = (row.get("code") or "").strip().lower()
            name = (row.get("name") or "").strip()
            if code and name:
                code_to_base.setdefault(code, name)

    unique_rows = [row for row in read_rows(source, "uniqueitems.txt") if (row.get("index") or "").strip() and not row.get("disabled")]
    set_rows = [row for row in read_rows(source, "setitems.txt") if (row.get("index") or "").strip() and not row.get("disabled")]
    unique_by_display: dict[str, list[dict]] = {}
    for row in unique_rows:
        display = item_names.get(row["index"], row["index"])
        unique_by_display.setdefault(display, []).append(row)
    set_by_index = {row["index"]: row for row in set_rows}

    named_loot: dict[str, dict[str, int]] = {}

    def match_unique(item: dict) -> dict:
        candidates = unique_by_display.get(item["name"], [])
        if candidates:
            exact = [row for row in candidates if code_to_base.get((row.get("code") or "").lower()) == item["baseName"]]
            if exact:
                candidates = exact
            return candidates[0]
        base_rows = [row for row in unique_rows if code_to_base.get((row.get("code") or "").lower()) == item["baseName"]]
        if base_rows:
            by_level = [row for row in base_rows if integer(row.get("lvl req")) == item.get("requiredLevel")]
            return (by_level or base_rows)[0]
        raise SystemExit(f"no unique row for {item['name']}")

    def match_set(item: dict) -> dict:
        row = set_by_index.get(item["name"])
        if row:
            return row
        base_rows = [row for row in set_rows if code_to_base.get((row.get("item") or "").lower()) == item["baseName"]]
        if base_rows:
            return base_rows[0]
        raise SystemExit(f"no set row for {item['name']}")

    for item in uniques:
        row = match_unique(item)
        qlvl = max(0, integer(row.get("lvl")))
        req_lvl = max(1, integer(row.get("lvl req"), item.get("requiredLevel", 1)))
        item["qlvl"] = qlvl
        item["reqLvl"] = req_lvl
        named_loot[item["name"]] = {"qlvl": qlvl, "reqLvl": req_lvl}
    for item in sets:
        row = match_set(item)
        qlvl = max(0, integer(row.get("lvl")))
        req_lvl = max(1, integer(row.get("lvl req"), item.get("requiredLevel", 1)))
        item["qlvl"] = qlvl
        item["reqLvl"] = req_lvl
        named_loot[item["name"]] = {"qlvl": qlvl, "reqLvl": req_lvl}
    return uniques, sets, named_loot


def patch_assets(source: Path) -> dict[str, dict[str, int]]:
    text = ASSETS.read_text(encoding="utf-8")
    uniques, sets = parse_asset_arrays(text)
    uniques, sets, named_loot = collect_named_loot(source, uniques, sets)
    text = write_asset_array(
        text,
        "export const D2_UNIQUE_ITEMS: ReadonlyArray<D2GeneratedItem> =",
        "export const D2_UNIQUE_ITEM_BY_NAME",
        uniques,
    )
    text = write_asset_array(
        text,
        "export const D2_SET_ITEMS: ReadonlyArray<D2GeneratedItem> =",
        "export const D2_SET_ITEM_BY_NAME",
        sets,
    )
    if "  qlvl: number;" not in text:
        text = text.replace(
            "  desc: string;\n  requiredLevel: number;\n  stats: D2GeneratedItemStats;",
            "  desc: string;\n  requiredLevel: number;\n  /** D2 quality level (qlvl); a monster must have mlvl >= qlvl to drop it. */\n  qlvl: number;\n  /** D2 required level (lvl req) shown on the dropped unique/set item. */\n  reqLvl: number;\n  stats: D2GeneratedItemStats;",
            1,
        )
    ASSETS.write_text(text, encoding="utf-8")
    return named_loot


def normalize_affix_name(name: str) -> str:
    value = name.strip().lower().replace("\u2019", "'")
    value = re.sub(r"^of the ", "", value)
    value = re.sub(r"^of ", "", value)
    return re.sub(r"[^a-z0-9]", "", value)


def collect_affix_loot(source: Path) -> dict[str, dict[str, int]]:
    text = AFFIXES.read_text(encoding="utf-8")
    calls: list[tuple[str, str, int]] = []
    for match in re.finditer(r'\b([ps])\("([^"]+)",\s*(\d+),', text):
        calls.append(("prefix" if match.group(1) == "p" else "suffix", match.group(2), int(match.group(3))))
    tables = {
        "prefix": read_rows(source, "magicprefix.txt"),
        "suffix": read_rows(source, "magicsuffix.txt"),
    }
    prepared: dict[str, dict[str, list[dict]]] = {}
    for kind, rows in tables.items():
        by_name: dict[str, list[dict]] = {}
        for row in rows:
            name = (row.get("Name") or "").strip()
            if not name:
                continue
            by_name.setdefault(normalize_affix_name(name), []).append(row)
        prepared[kind] = by_name

    loot: dict[str, dict[str, int]] = {}
    for kind, name, level in calls:
        candidates = prepared[kind].get(normalize_affix_name(name))
        req_lvl: int | None = None
        if candidates:
            best = min(candidates, key=lambda row: abs(integer(row.get("level")) - level))
            req_lvl = integer(best.get("levelreq"))
        if req_lvl is None or req_lvl <= 0:
            req_lvl = max(1, level - 2)
        loot[f"{kind}:{name}:{level}"] = {"affixLevel": level, "reqLvl": req_lvl}
    return loot


def emit() -> None:
    source = find_source()
    bases, _codes = build_base_tables(source)
    named_loot = patch_assets(source)
    affix_loot = collect_affix_loot(source)

    def base_entry(info: dict[str, int]) -> dict[str, int]:
        qlvl = info["qlvl"]
        return {"qlvl": qlvl, "tc": tc_for(qlvl), "reqLvl": info["reqLvl"], "magicLvl": info.get("magicLvl", 0)}

    out = [
        "// Generated by tools/import_d2_loot_tables.py - do not edit by hand.",
        "// Base item qlvl/TC/reqLvl/magicLvl, unique/set qlvl/reqLvl and magic affix level/reqLvl",
        "// come from the D2R extract's excel tables.",
        "",
        "export interface D2BaseLootEntry {",
        "  qlvl: number;",
        "  tc: number;",
        "  reqLvl: number;",
        "  /** D2 magic level bonus for bases such as Circlets, Staves, Wands and Orbs. */",
        "  magicLvl: number;",
        "}",
        "",
        "export const D2_BASE_ITEM_LOOT: Readonly<Record<string, D2BaseLootEntry>> = {",
    ]
    for key in sorted(bases):
        info = base_entry(bases[key])
        out.append(f'  {json.dumps(key)}: {{ qlvl: {info["qlvl"]}, tc: {info["tc"]}, reqLvl: {info["reqLvl"]}, magicLvl: {info["magicLvl"]} }},')
    out.append("};")
    out.append("")
    out.append("export interface D2NamedLootEntry {")
    out.append("  qlvl: number;")
    out.append("  reqLvl: number;")
    out.append("}")
    out.append("")
    out.append("export const D2_NAMED_ITEM_LOOT: Readonly<Record<string, D2NamedLootEntry>> = {")
    for key in sorted(named_loot):
        info = named_loot[key]
        out.append(f'  {json.dumps(key)}: {{ qlvl: {info["qlvl"]}, reqLvl: {info["reqLvl"]} }},')
    out.append("};")
    out.append("")
    out.append("export interface D2AffixLootEntry {")
    out.append("  affixLevel: number;")
    out.append("  reqLvl: number;")
    out.append("}")
    out.append("")
    out.append("export const D2_AFFIX_LOOT: Readonly<Record<string, D2AffixLootEntry>> = {")
    for key in sorted(affix_loot):
        info = affix_loot[key]
        out.append(f'  {json.dumps(key)}: {{ affixLevel: {info["affixLevel"]}, reqLvl: {info["reqLvl"]} }},')
    out.append("};")
    out.append("")
    TARGET.write_text("\n".join(out), encoding="utf-8")
    print(f"wrote {len(bases)} bases, {len(named_loot)} named items, {len(affix_loot)} affixes")


if __name__ == "__main__":
    emit()
