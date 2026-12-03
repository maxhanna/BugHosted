"""Read the Warlock's per-rank skill numbers out of D2R's skill tables.

``skills.txt`` gives each skill a level-1 value and five per-level bands; the
game grows a skill's elemental damage over levels 2-8, 9-16, 17-22, 23-28 and
29+, then scales the total by ``2^HitShift / 256``.  Durations are frames
(25 a second) from ``auralencalc``/``ELen`` + ``ELevLen*``, radii are grid
sub-tiles (2/3 of a yard) from ``aurarangecalc``.

This script evaluates the same columns for the Warlock's thirty skills at ranks
1-20 and writes the tables the survivor game uses::

    python tools/import_d2_warlock_skill_ranks.py

``skills.txt``/``skilldesc.txt`` are read from the extract, never committed;
only the generated TypeScript table is written.
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
OUTPUT = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-warlock-skill-ranks.generated.ts"
RANKS = 20
FRAMES_PER_SECOND = 25
# aurarangecalc is counted in grid sub-tiles, two thirds of a yard each.
YARDS_PER_SUBTILE = 2 / 3
BANDS = ((2, 8, 1), (9, 16, 2), (17, 22, 3), (23, 28, 4), (29, 99, 5))


def read(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="latin-1") as handle:
        return list(csv.DictReader(handle, delimiter="\t"))


def column(row: dict[str, str], name: str) -> str:
    return (row.get(name) or "").strip()


def bands(column_of, level: int) -> float:
    """A base value plus the band values of every level above the first."""
    total = column_of(0)
    for start, end, band in BANDS:
        steps = max(0, min(level, end) - start + 1)
        total += steps * column_of(band)
    return total


def elemental_damage(row: dict[str, str], level: int) -> tuple[float, float] | None:
    if not column(row, "EMinLev1") and not column(row, "EMin"):
        return None
    shift = column(row, "HitShift")
    scale = (2 ** int(shift) / 256) if shift else 1
    minimum = bands(lambda band: float(column(row, f"EMinLev{band}") or column(row, "EMin") or 0), level) * scale
    maximum = bands(lambda band: float(column(row, f"EMaxLev{band}") or column(row, "EMax") or 0), level) * scale
    if maximum < minimum:
        minimum, maximum = maximum, minimum
    return round(minimum, 1), round(maximum, 1)


def elemental_duration(row: dict[str, str], level: int) -> float | None:
    """`auralencalc` is a frame formula; ELevLen* bands count frames too."""
    calc = column(row, "auralencalc")
    if calc:
        frames = evaluate(calc, row, level)
        return round(frames / FRAMES_PER_SECOND, 1) if frames else None
    if column(row, "ELevLen1") or column(row, "ELen"):
        frames = bands(lambda band: float(column(row, f"ELevLen{band}") or column(row, "ELen") or 0), level)
        return round(frames / FRAMES_PER_SECOND, 1) if frames else None
    return None


def aura_radius(row: dict[str, str], level: int) -> float | None:
    calc = column(row, "aurarangecalc")
    if not calc:
        return None
    tiles = evaluate(calc, row, level)
    return round(tiles * YARDS_PER_SUBTILE, 1) if tiles else None


CALC_TOKEN = re.compile(r"\s*(skill\('[^']*'\.[a-z]+\)|par\d+|ln\d\d|dm\d\d|clc\d|lvl|min|max|\d+\.?\d*|>=|<=|==|!=|[-+*/?:()<>])")


class CalcError(ValueError):
    """A formula the game evaluates but this small reader does not."""


def evaluate(calc: str, row: dict[str, str], level: int) -> float | None:
    """skills.txt's calc syntax at one skill level: arithmetic, parN, lnXY, dmXY and ?:."""
    tokens = [match.group(1) for match in CALC_TOKEN.finditer(calc)]
    if not tokens:
        return None
    state = {"tokens": tokens, "index": 0}

    def take() -> str | None:
        token = state["tokens"][state["index"]] if state["index"] < len(state["tokens"]) else None
        state["index"] += 1
        return token

    def peek() -> str | None:
        return state["tokens"][state["index"]] if state["index"] < len(state["tokens"]) else None

    def parameter(name: str) -> float:
        return float(column(row, name) or 0)

    def value() -> float:
        token = take()
        if token is None:
            raise CalcError(calc)
        if token == "lvl":
            return float(level)
        if re.fullmatch(r"par(\d)", token):
            return parameter(f"Param{token[3:]}")
        if re.fullmatch(r"ln\d\d", token):
            return parameter(f"Param{token[2]}") + (level - 1) * parameter(f"Param{token[3]}")
        if re.fullmatch(r"dm\d\d", token):
            start, limit = parameter(f"Param{token[2]}"), parameter(f"Param{token[3]}")
            return start * limit / (start + (level - 1) * limit) if start else 0.0
        if re.fullmatch(r"clc\d", token):
            return 1.0 if level else 0.0
        if token.startswith("skill("):
            return 0.0
        if token in ("min", "max", "("):
            forward = token == "("
            items = [term() if forward else term() for _ in range(1)]
            while peek() == ",":
                take()
                items.append(term())
            if forward:
                if take() != ")":
                    raise CalcError(calc)
                return items[0]
            return min(items) if token == "min" else max(items)
        if token == "-":
            return -value()
        return float(token)

    def primary() -> float:
        token = peek()
        if token in ("min", "max"):
            take()
            if take() != "(":
                raise CalcError(calc)
            items = [term()]
            while peek() == ",":
                take()
                items.append(term())
            if take() != ")":
                raise CalcError(calc)
            return min(items) if token == "min" else max(items)
        if token == "(":
            take()
            result = term()
            if take() != ")":
                raise CalcError(calc)
            return result
        if token == "-":
            take()
            return -primary()
        return value()

    def product() -> float:
        result = primary()
        while peek() in ("*", "/"):
            operator = take()
            right = primary()
            result = result * right if operator == "*" else (result / right if right else 0.0)
        return result

    def total() -> float:
        result = product()
        while peek() in ("+", "-"):
            operator = take()
            right = product()
            result = result + right if operator == "+" else result - right
        return result

    def compare() -> float:
        result = total()
        if peek() in (">", "<", ">=", "<=", "==", "!="):
            operator = take()
            right = total()
            outcome = {
                ">": result > right, "<": result < right, ">=": result >= right,
                "<=": result <= right, "==": result == right, "!=": result != right,
            }[operator or "=="]
            return 1.0 if outcome else 0.0
        return result

    def term() -> float:
        condition = compare()
        if peek() == "?":
            take()
            when_true = term()
            if take() != ":":
                raise CalcError(calc)
            when_false = term()
            return when_true if condition else when_false
        return condition

    try:
        return term()
    except (CalcError, ZeroDivisionError, IndexError):
        return None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    excel = args.source / "global" / "excel"
    skills = {row["skill"].strip(): row for row in read(excel / "skills.txt") if row.get("skill", "").strip()}
    desctexts = {row["skilldesc"].strip(): row for row in read(excel / "skilldesc.txt")}

    def page_order(row: dict[str, str]) -> tuple[int, int, int]:
        # skilldesc.txt places the tree: page, row and column, as the game shows it.
        desc = desctexts.get(column(row, "skilldesc"))
        if not desc:
            return (99, 0, 0)
        return tuple(int(desc.get(key) or 0) for key in ("SkillPage", "SkillRow", "SkillColumn"))

    names = [row["skill"] for row in sorted(skills.values(), key=page_order)]
    damage: dict[str, list[list[float]]] = {}
    duration: dict[str, list[float | None]] = {}
    radius: dict[str, list[float | None]] = {}
    for name in names:
        if not name:
            continue
        row = skills[name]
        if column(row, "charclass") != "war":
            continue
        pairs = [elemental_damage(row, level) for level in range(1, RANKS + 1)]
        if any(pair for pair in pairs):
            damage[name] = [list(pair or (0, 0)) for pair in pairs]
        seconds = [elemental_duration(row, level) for level in range(1, RANKS + 1)]
        if any(value is not None for value in seconds):
            duration[name] = seconds
        yards = [aura_radius(row, level) for level in range(1, RANKS + 1)]
        if any(value is not None for value in yards):
            radius[name] = yards

    lines = [
        "// Generated by tools/import_d2_warlock_skill_ranks.py from D2R's",
        "// data/global/excel/skills.txt and skilldesc.txt. Do not edit by hand.",
        "// Damages are the game's elemental minimum/maximum (HitShift applied),",
        "// durations are seconds (25 frames), radii are yards (2/3 per sub-tile).",
        "",
    ]
    lines.append("export type WarlockSkillRanks = Record<string, readonly [number, number][]>;\n")
    lines.append("export const WARLOCK_SKILL_DAMAGE_BY_RANK: WarlockSkillRanks = {")
    for name, pairs in damage.items():
        lines.append(f"  {name!r}: [".replace("'", '"'))
        for index, (minimum, maximum) in enumerate(pairs):
            lines.append(f"    [{minimum}, {maximum}],")
        lines.append("  ],")
    lines.append("};\n")
    lines.append("export const WARLOCK_SKILL_SECONDS_BY_RANK: Record<string, readonly number[]> = {")
    for name, seconds in duration.items():
        lines.append(f"  {name!r}: [".replace("'", '"'))
        for value in seconds:
            lines.append(f"    {value},")
        lines.append("  ],")
    lines.append("};\n")
    lines.append("export const WARLOCK_SKILL_RADIUS_YARDS_BY_RANK: Record<string, readonly number[]> = {")
    for name, yards in radius.items():
        lines.append(f"  {name!r}: [".replace("'", '"'))
        for value in yards:
            lines.append(f"    {value},")
        lines.append("  ],")
    lines.append("};")
    args.output.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(f"{args.output.relative_to(PROJECT_ROOT)}: {len(damage)} damage, {len(duration)} duration, {len(radius)} radius")
    missing = [name for name in names
               if column(skills[name], "charclass") == "war"
               and name not in damage and name not in duration and name not in radius]
    if missing:
        print("no numbers:", ", ".join(missing))
    return 0


if __name__ == "__main__":
    sys.exit(main())
