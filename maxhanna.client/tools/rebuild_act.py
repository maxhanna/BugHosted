"""Rebuild one act's worlds and splice their entries into the generated table.

A filtered ``build_d2_worlds.py --act N`` run deliberately leaves the manifest
alone, because it cannot know the other acts' entries.  This script builds the
same worlds and merges the fresh blocks over the existing ones instead, so the
rest of the table survives.

    python tools/rebuild_act.py 1
    python tools/rebuild_act.py 2
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_d2_worlds as worlds

KEYS = ("area", "slug", "columns", "rows", "ground", "walls", "layout",
        "collision", "imageWidth", "imageHeight", "tileWidth", "tileHeight")
ACTS = {1: worlds.ACT1_WORLDS, 2: worlds.ACT2_WORLDS,
        3: worlds.ACT3_WORLDS, 4: worlds.ACT4_WORLDS,
        5: worlds.ACT5_WORLDS, 6: worlds.ACT6_WORLDS}


def block(entry: dict) -> list[str]:
    lines = [f"  {json.dumps(entry['area'])}: {{"]
    for key in KEYS:
        lines.append(f"    {key}: {json.dumps(entry[key])},")
    lines.append("  },")
    return lines


def main(argv: list[str]) -> int:
    act = int(argv[0]) if argv else 1
    entries = [worlds.write_world(spec, worlds.DEFAULT_SOURCE, None)
               for spec in ACTS[act]]
    manifest = worlds.GENERATED_TS
    text = manifest.read_text(encoding="utf-8")
    head, rest = text.split(
        "export const D2_WORLDS_BY_AREA: Readonly<Record<string, D2WorldEntry>> = {", 1)
    body, tail = rest.split("\n};", 1)
    pattern = re.compile(r'^  "([^"]+)": \{\n(?:    .*\n)+  \},$', re.M)
    existing = {match.group(1): match.group(0).split("\n") for match in pattern.finditer(body)}
    built = {entry["area"] for entry in entries}
    order = [name for name in existing if name not in built]
    lines = [head.rstrip("\n"), "",
             "export const D2_WORLDS_BY_AREA: Readonly<Record<string, D2WorldEntry>> = {"]
    for entry in entries:
        lines.extend(block(entry))
    for name in order:
        lines.extend(existing[name])
    lines.append("};")
    manifest.write_text("\n".join(lines) + tail, encoding="utf-8")
    print(f"manifest now holds {len(entries) + len(order)} worlds")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
