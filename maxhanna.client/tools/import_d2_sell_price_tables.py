"""Emit the tables Diablo II's vendor sell price is computed from.

The D2R extract's `weapons.txt`, `armor.txt` and `misc.txt` carry each base's
`cost`, durability and stack size; `magicprefix.txt`, `magicsuffix.txt` and
`automagic.txt` carry each affix's own `multiply`/`add` price columns (fixed
point, 1024 per 100%); `itemstatcost.txt` carries the same two columns for a
stat; `setitems.txt` and `uniqueitems.txt` carry `cost mult`/`cost add`; and
`npc.txt` carries the merchant's `sell mult`. Together they are everything
`d2-sell-price.ts` needs to price a sale exactly as the game does.

An affix is stored once per tier, so a name like `of dexterity` fills thirteen
rows. Those rows are merged into one price per name, and the merge is checked:
tiers whose columns agree are collapsed, while the few names whose tiers are
priced apart (the resistance prefixes, by base type) keep the level in the key
and let the plain name read their first tier.

Usage:
    python tools/import_d2_sell_price_tables.py
"""

from __future__ import annotations

import csv
import io
from pathlib import Path

SOURCE = Path(r"C:\Users\Saint\Desktop\d2\d2r extract\data\global\excel")
TARGET = Path(__file__).resolve().parent.parent / "src" / "app" / "d2survivors" / "d2-sell-price-tables.generated.ts"


def read_rows(filename: str) -> list[dict[str, str]]:
    text = (SOURCE / filename).read_text(encoding="cp1252")
    return list(csv.DictReader(io.StringIO(text), delimiter="\t"))


def integer(value: str | None) -> int:
    if not value:
        return 0
    try:
        return int(float(value))
    except ValueError:
        return 0


def name_of(row: dict[str, str], *keys: str) -> str:
    for key in keys:
        value = (row.get(key) or "").strip()
        if value:
            return value
    return ""


def bases() -> dict[str, dict[str, object]]:
    entries: dict[str, dict[str, object]] = {}
    for row in read_rows("weapons.txt"):
        name = name_of(row, "name").lower()
        if not name:
            continue
        entries.setdefault(name, {
            "kind": "weapon",
            "cost": integer(row.get("cost")),
            "durability": integer(row.get("durability")),
            "indestructible": integer(row.get("nodurability")) > 0,
            "maxStack": integer(row.get("stackable")) and integer(row.get("maxstack")) or 0,
        })
    for row in read_rows("armor.txt"):
        name = name_of(row, "name").lower()
        if not name:
            continue
        entries.setdefault(name, {
            "kind": "armor",
            "cost": integer(row.get("cost")),
            "maxAc": integer(row.get("maxac")),
            "durability": integer(row.get("durability")),
            "indestructible": integer(row.get("nodurability")) > 0,
            "maxStack": integer(row.get("stackable")) and integer(row.get("maxstack")) or 0,
        })
    for row in read_rows("misc.txt"):
        name = name_of(row, "name").lower()
        if not name:
            continue
        entries.setdefault(name, {
            "kind": "misc",
            "cost": integer(row.get("cost")),
            "durability": integer(row.get("durability")),
            "indestructible": integer(row.get("nodurability")) > 0,
            "maxStack": integer(row.get("stackable")) and integer(row.get("maxstack")) or 0,
        })
    return entries


def modifiers(filename: str, key: str) -> dict[str, dict[str, int]]:
    entries: dict[str, dict[str, int]] = {}
    for row in read_rows(filename):
        name = name_of(row, key).lower()
        if not name:
            continue
        entries.setdefault(name, {
            "multiply": integer(row.get("multiply")),
            "add": integer(row.get("add")),
        })
    return entries


def affix_bases(row: dict[str, str]) -> str:
    """The base types a row is allowed on, as `shld` or `amul/circ`."""
    labels = [
        (row.get(key) or "").strip().lower()
        for key in ("itype1", "itype2", "etype1", "etype2")
    ]
    return "/".join(label for label in labels if label) or "any"


def affix_modifiers() -> tuple[dict[str, dict[str, int]], int, int, int]:
    """Merge every affix tier row into one price per name.

    Returns the price table, the number of rows read, the number of names and the
    number of names that had to keep their tiers apart.  A name's price is the
    pair its tiers agree on, which is nearly always all of them.  The resistance
    prefixes are priced apart by base (`shimmering` on a ring is not `shimmering`
    on a shield), so those keep one key per tier - `<name> (<bases>, level <n>)`
    - and the plain name reads the affix's first tier.  Every key is derived from
    the rows themselves, never from the order the files happened to be read in.
    """
    rows_by_name: dict[str, list[tuple[int, int, int, str]]] = {}
    row_count = 0
    for filename in ("magicprefix.txt", "magicsuffix.txt", "automagic.txt"):
        for row in read_rows(filename):
            name = name_of(row, "Name").lower()
            if not name:
                continue
            row_count += 1
            rows_by_name.setdefault(name, []).append((
                integer(row.get("level")),
                integer(row.get("multiply")),
                integer(row.get("add")),
                affix_bases(row),
            ))
    entries: dict[str, dict[str, int]] = {}
    split_names = 0
    for name, rows in rows_by_name.items():
        prices = {(multiply, add) for _, multiply, add, _ in rows}
        if len(prices) == 1:
            # Every tier of the name prices it the same: one entry, checked.
            multiply, add = prices.pop()
            entries[name] = {"multiply": multiply, "add": add}
            continue
        split_names += 1
        # One level per tier: the earliest level carrying a tier's price stands for it.
        tiers: dict[tuple[int, int, str], int] = {}
        for level, multiply, add, bases in rows:
            tier = (multiply, add, bases)
            tiers[tier] = min(level, tiers.get(tier, level))
        ordered = sorted(tiers.items(), key=lambda item: (item[1], item[0]))
        (multiply, add, _), _ = ordered[0]
        entries[name] = {"multiply": multiply, "add": add}
        for (tier_multiply, tier_add, tier_bases), tier_level in ordered[1:]:
            key = f"{name} ({tier_bases}, level {tier_level})"
            if key in entries:
                raise ValueError(f"two prices for {name} on {tier_bases} at level {tier_level}")
            entries[key] = {"multiply": tier_multiply, "add": tier_add}
    return entries, row_count, len(rows_by_name), split_names


def set_or_unique(filename: str) -> dict[str, dict[str, int]]:
    entries: dict[str, dict[str, int]] = {}
    for row in read_rows(filename):
        name = name_of(row, "index").lower()
        if not name:
            continue
        entries.setdefault(name, {
            "multiply": integer(row.get("cost mult")),
            "add": integer(row.get("cost add")),
        })
    return entries


def npcs() -> dict[str, dict[str, int]]:
    entries: dict[str, dict[str, int]] = {}
    for row in read_rows("npc.txt"):
        name = name_of(row, "npc").lower()
        if not name:
            continue
        entries[name] = {"sellMult": integer(row.get("sell mult"))}
    return entries


def emit(entries: dict[str, object]) -> str:
    return "{" + ",".join(f'"{key}":{value}' for key, value in entries.items()) + "}"


def render(chunks: list[tuple[str, str, str]]) -> str:
    lines = [
        "// Generated by tools/import_d2_sell_price_tables.py - do not edit by hand.",
        "// The columns Diablo II's sell price is computed from, straight out of the",
        "// D2R extract: base costs and armour, the affix and stat price modifiers",
        "// (fixed point, 1024 = 100%), the set and unique cost columns, and each",
        "// merchant's sell multiplier.",
        "",
        'import type { D2SellPriceTables } from "./d2-sell-price";',
        "",
        "export const D2_SELL_PRICE_TABLES: D2SellPriceTables = {",
    ]
    for title, value, comment in chunks:
        lines.append(f"  // {comment}")
        lines.append(f"  {title}: {value},")
    lines.append("};")
    lines.append("")
    return "\n".join(lines)


def main() -> None:
    base_entries = bases()
    base_chunks = []
    for key, value in base_entries.items():
        fields = ",".join(f'"{field}":{json_value(field, field_value)}' for field, field_value in value.items())
        base_chunks.append(f'"{key}":{{{fields}}}')
    affixes, affix_rows, affix_names, split_names = affix_modifiers()
    order = ["bases", "affixes", "itemStats", "setItems", "uniqueItems", "npcs"]
    parts = {
        "bases": "{" + ",".join(base_chunks) + "}",
        "affixes": emit(affixes),
        "itemStats": emit(modifiers("itemstatcost.txt", "Stat")),
        "setItems": emit(set_or_unique("setitems.txt")),
        "uniqueItems": emit(set_or_unique("uniqueitems.txt")),
        "npcs": emit(npcs()),
    }
    comments = {
        "bases": "Weapons.txt, Armor.txt and Misc.txt: the base's cost and what shapes it.",
        "affixes": "MagicPrefix.txt, MagicSuffix.txt and AutoMagic.txt: each affix's price columns.",
        "itemStats": "ItemStatCost.txt: the same two columns, per stat.",
        "setItems": "SetItems.txt: cost mult and cost add.",
        "uniqueItems": "UniqueItems.txt: cost mult and cost add.",
        "npcs": "npc.txt: the merchant's sell mult.",
    }
    TARGET.write_text(render([(name, parts[name], comments[name]) for name in order]), encoding="utf-8")
    # The count is the table's, not the length of the string it was rendered into.
    print(
        f"{TARGET.name}: {len(base_entries)} bases, {affix_names} affixes "
        f"from {affix_rows} rows ({len(affixes)} price keys, {split_names} names split by level)"
    )


def json_value(field: str, value: object) -> str:
    # bool is an int in Python, so it has to be answered before the numbers.
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        return f'"{value}"'
    return str(int(value))


if __name__ == "__main__":
    main()
