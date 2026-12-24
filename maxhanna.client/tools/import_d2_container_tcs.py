"""Import the Act 2 chest-tier treasure classes and item ratio table.

Reads treasureclassex.txt and itemratio.txt from the D2R extract and writes
d2-container-treasure-classes.generated.ts. The generated table holds the
Act 2 Chest A/B/C rows for Normal, Nightmare and Hell, plus every nested pool
they resolve into (Equip, Junk, Good, Gold, Gems, Runes, ...).

Usage:
    python tools/import_d2_container_tcs.py
"""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
APP_ROOT = PROJECT_ROOT / "src" / "app" / "d2survivors"
TARGET = APP_ROOT / "d2-container-treasure-classes.generated.ts"
DEFAULT_SOURCES = (
    Path(r"D:/d2/d2r extract/data"),
    Path(r"D:/d2r extract/data"),
    Path.home() / "Desktop" / "d2" / "d2r extract" / "data",
)

TC_ROOTS = (
    "Act 2 Chest A", "Act 2 Chest B", "Act 2 Chest C",
    "Act 2 (N) Chest A", "Act 2 (N) Chest B", "Act 2 (N) Chest C",
    "Act 2 (H) Chest A", "Act 2 (H) Chest B", "Act 2 (H) Chest C",
)


def find_source() -> Path:
    for source in DEFAULT_SOURCES:
        if (source / "global" / "excel" / "treasureclassex.txt").exists():
            return source
    raise SystemExit("D2R extract not found; set DEFAULT_SOURCES in import_d2_container_tcs.py")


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


def load_treasure_classes(source: Path) -> dict[str, dict[str, str]]:
    table: dict[str, dict[str, str]] = {}
    for row in read_rows(source, "treasureclassex.txt"):
        name = (row.get("Treasure Class") or "").strip()
        if name:
            table[name] = row
    return table


def row_items(row: dict[str, str]) -> list[dict[str, object]]:
    items: list[dict[str, object]] = []
    for slot in range(1, 11):
        code = (row.get(f"Item{slot}") or "").strip()
        if not code:
            break
        prob = integer(row.get(f"Prob{slot}"))
        if prob > 0:
            items.append({"code": code, "prob": prob})
    return items


def collect_closure(table: dict[str, dict[str, str]]) -> dict[str, dict[str, object]]:
    selected: dict[str, dict[str, object]] = {}
    pending = list(TC_ROOTS)
    while pending:
        name = pending.pop()
        if name in selected:
            continue
        source_row = table.get(name)
        if source_row is None:
            continue
        picks = integer(source_row.get("Picks"), 1)
        entries = row_items(source_row)
        selected[name] = {
            "name": name,
            "picks": picks,
            "unique": integer(source_row.get("Unique")),
            "set": integer(source_row.get("Set")),
            "rare": integer(source_row.get("Rare")),
            "magic": integer(source_row.get("Magic")),
            "noDrop": integer(source_row.get("NoDrop")),
            "items": entries,
        }
        for entry in entries:
            code = str(entry["code"])
            if code in table:
                pending.append(code)
    return dict(sorted(selected.items()))


def load_item_ratios(source: Path) -> list[dict[str, int]]:
    rows: list[dict[str, int]] = []
    for row in read_rows(source, "itemratio.txt"):
        rows.append({
            "version": integer(row.get("Version")),
            "uber": integer(row.get("Uber")),
            "classSpecific": integer(row.get("Class Specific")),
            "unique": integer(row.get("Unique")),
            "uniqueDivisor": integer(row.get("UniqueDivisor")),
            "uniqueMin": integer(row.get("UniqueMin")),
            "set": integer(row.get("Set")),
            "setDivisor": integer(row.get("SetDivisor")),
            "setMin": integer(row.get("SetMin")),
            "rare": integer(row.get("Rare")),
            "rareDivisor": integer(row.get("RareDivisor")),
            "rareMin": integer(row.get("RareMin")),
            "magic": integer(row.get("Magic")),
            "magicDivisor": integer(row.get("MagicDivisor")),
            "magicMin": integer(row.get("MagicMin")),
            "hiQuality": integer(row.get("HiQuality")),
            "hiQualityDivisor": integer(row.get("HiQualityDivisor")),
            "normal": integer(row.get("Normal")),
            "normalDivisor": integer(row.get("NormalDivisor")),
        })
    return rows


def load_base_codes(source: Path) -> dict[str, str]:
    names: dict[str, str] = {}
    for filename in ("weapons.txt", "armor.txt", "misc.txt"):
        for row in read_rows(source, filename):
            code = (row.get("code") or "").strip().lower()
            name = (row.get("name") or "").strip()
            if code and name:
                names.setdefault(code, name)
    return dict(sorted(names.items()))


def main() -> int:
    source = find_source()
    table = load_treasure_classes(source)
    selected = collect_closure(table)
    ratios = load_item_ratios(source)
    codes = load_base_codes(source)
    lines = [
        "// Generated by tools/import_d2_container_tcs.py - do not edit by hand.",
        "// Act 2 Chest A/B/C treasure classes and their nested pools from",
        "// treasureclassex.txt, plus the itemratio.txt quality ratios.",
        "",
        "export interface D2ContainerTcEntry {",
        "  readonly code: string;",
        "  readonly prob: number;",
        "}",
        "",
        "export interface D2ContainerTcRow {",
        "  readonly name: string;",
        "  readonly picks: number;",
        "  readonly unique: number;",
        "  readonly set: number;",
        "  readonly rare: number;",
        "  readonly magic: number;",
        "  readonly noDrop: number;",
        "  readonly items: readonly D2ContainerTcEntry[];",
        "}",
        "",
        "export const D2_CONTAINER_TC_ROWS: Readonly<Record<string, D2ContainerTcRow>> = {",
    ]
    for name, row in selected.items():
        entries = ", ".join(
            f'{{ code: {json.dumps(entry["code"])}, prob: {entry["prob"]} }}'
            for entry in row["items"]
        )
        lines.append(
            f'  {json.dumps(name)}: {{ name: {json.dumps(name)}, picks: {row["picks"]}, '
            f'unique: {row["unique"]}, set: {row["set"]}, rare: {row["rare"]}, '
            f'magic: {row["magic"]}, noDrop: {row["noDrop"]}, '
            f'items: [{entries}] }},'
        )
    lines.extend([
        "};",
        "",
        "export interface D2ItemRatioRow {",
        "  readonly version: number;",
        "  readonly uber: number;",
        "  readonly classSpecific: number;",
        "  readonly unique: number;",
        "  readonly uniqueDivisor: number;",
        "  readonly uniqueMin: number;",
        "  readonly set: number;",
        "  readonly setDivisor: number;",
        "  readonly setMin: number;",
        "  readonly rare: number;",
        "  readonly rareDivisor: number;",
        "  readonly rareMin: number;",
        "  readonly magic: number;",
        "  readonly magicDivisor: number;",
        "  readonly magicMin: number;",
        "  readonly hiQuality: number;",
        "  readonly hiQualityDivisor: number;",
        "  readonly normal: number;",
        "  readonly normalDivisor: number;",
        "}",
        "",
        "export const D2_ITEM_RATIO_ROWS: readonly D2ItemRatioRow[] = [",
    ])
    for ratio in ratios:
        fields = ", ".join(f"{key}: {value}" for key, value in ratio.items())
        lines.append(f"  {{ {fields} }},")
    lines.extend([
        "];",
        "",
        "export const D2_BASE_CODE_NAMES: Readonly<Record<string, string>> = {",
    ])
    for code, name in codes.items():
        lines.append(f"  {json.dumps(code)}: {json.dumps(name)},")
    lines.extend(["};", ""])
    TARGET.write_text("\r\n".join(lines), encoding="utf-8", newline="")
    print(f"table {TARGET} ({len(selected)} classes, {len(ratios)} ratios, {len(codes)} base codes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
