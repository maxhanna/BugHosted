"""List every floating text a cast can create, with its enclosing method."""
import re
from pathlib import Path

SOURCE = Path("src/app/d2survivors/d2survivors.component.ts")
lines = SOURCE.read_text(encoding="utf-8").splitlines()


def enclosing(index: int) -> str:
    for back in range(index, max(-1, index - 400), -1):
        match = re.match(r"\s{0,4}(?:private |public )?(?:async )?([A-Za-z0-9_]+)\s*\(", lines[back])
        if match and not lines[back].strip().startswith(("if", "for", "while", "switch", "return")):
            return match.group(1)
    return "?"


for index, line in enumerate(lines):
    if "floatingTexts.push(" not in line:
        continue
    block = []
    depth = 0
    started = False
    for follow in range(index, min(len(lines), index + 12)):
        block.append(lines[follow])
        depth += lines[follow].count("(") - lines[follow].count(")")
        if "(" in lines[follow]:
            started = True
        if started and depth <= 0:
            break
    text = re.search(r"text:\s*(.+?),\s*color", " ".join(part.strip() for part in block))
    print(f"{index + 1}\t{enclosing(index)}\t{text.group(1) if text else '?'}")
