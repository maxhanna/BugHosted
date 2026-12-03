"""Import D2R's skill-tree panels for the Warlock.

D2R paints the skill tree from three pieces of HD art:

* `hd/global/ui/spells/skill_trees/panel_skilltreebg.sprite` - the stone panel
  the tree is drawn on (one frame).
* `hd/global/ui/spells/skill_trees/<prefix>skilltree.sprite` - the socket grid
  and prerequisite arrows, one frame per tab. The sheet is a black alpha mask,
  so it only shades the panel beneath it.
* `hd/global/ui/spells/<class>/<prefix>skillicon.sprite` - the skill icons, two
  frames per skill; `skilldesc.txt`'s `IconCel` is the frame index.

This tool rebuilds the project's 343x429 tree art the way the game composites
it: panel, then sockets and arrows, then each skill's icon centred in its
socket. Socket positions come from the mask's square blocks; the tab's
`SkillColumn` picks the column and its `SkillRow` the socket within that
column, top to bottom.

Usage:
    python tools/import_d2r_skill_tree_art.py
    python tools/import_d2r_skill_tree_art.py --list
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import struct
from pathlib import Path

import numpy as np
from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "skilltree"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
SPRITE_HEADER = struct.Struct("<4sHHIIIIIIII")
TARGET = (343, 429)
ICON_SIZE = 92
# The layout sheet carries a flat tint over its whole rectangle on top of the
# sockets and arrows. It is applied to the panel once instead, so the sheet's
# own edges do not show as lines.
LAYOUT_TINT = 8

# Tab names are the project's section names; frames are in skill-page order.
CLASSES = {
    "warlock": {
        "code": "war",
        "layout": "waskilltree.sprite",
        "icons": "warlock/waskillicon.sprite",
        "tabs": {1: "demon-skills", 2: "eldritch-skills", 3: "chaos-skills"},
    },
}

# The panel's stone body, inside its border and below the tab header. The
# layout sheet's own header strip (its top rows) is dropped so the panel's
# header is not drawn twice.
PANEL_BODY = (50, 112, 970, 1240)
LAYOUT_BODY_TOP = 92
# Where the layout sheet's own top-left corner sits on the full panel.
LAYOUT_X, LAYOUT_Y = 63, 14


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


def load_sprite_frames(path: Path) -> list[Image.Image]:
    """Return every frame of an uncompressed 32-bit D2R `SpA1` sprite."""
    data = path.read_bytes()
    (
        magic, pixel_format, _height, width, _frame_height, _reserved0,
        frame_count, _reserved1, _reserved2, byte_count, bytes_per_pixel,
    ) = SPRITE_HEADER.unpack_from(data)
    if magic != b"SpA1" or pixel_format != 31 or bytes_per_pixel != 4:
        raise ValueError(f"{path.name} is not an uncompressed 32-bit SpA1 sprite")
    if not frame_count or width % frame_count:
        raise ValueError(f"{path.name} has inconsistent frame dimensions")
    pixels = data[SPRITE_HEADER.size:]
    if byte_count != len(pixels):
        raise ValueError(f"{path.name} has an inconsistent pixel payload")
    # Several of these sheets pack their real height into the payload rather
    # than the header's height field, so it is read from the pixel count.
    height = byte_count // (width * bytes_per_pixel)
    atlas = Image.frombytes("RGBA", (width, height), pixels, "raw", "RGBA")
    frame_width = width // frame_count
    return [
        atlas.crop((index * frame_width, 0, (index + 1) * frame_width, height))
        for index in range(frame_count)
    ]


def strip_tint(frame: Image.Image) -> Image.Image:
    """Keep the layout's shapes and drop the flat tint behind them."""
    alpha = np.array(frame.getchannel("A"), dtype=np.float32)
    alpha = np.clip((alpha - LAYOUT_TINT) * 255.0 / (255.0 - LAYOUT_TINT), 0, 255)
    shapes = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    shapes.putalpha(Image.fromarray(alpha.astype(np.uint8)))
    return shapes


def darken(image: Image.Image) -> Image.Image:
    values = np.array(image.convert("RGB"), dtype=np.float32) * (1 - LAYOUT_TINT / 255.0)
    return Image.fromarray(values.clip(0, 255).astype(np.uint8), "RGB").convert("RGBA")


def square_blocks(frame: Image.Image) -> list[tuple[int, int, int, int]]:
    """Return the mask's socket-sized square blocks, as bounding boxes."""
    alpha = frame.getchannel("A").tobytes()
    width, height = frame.size
    mask = bytes(255 if value >= 200 else 0 for value in alpha)
    seen = bytearray(width * height)
    boxes: list[tuple[int, int, int, int]] = []
    for start in range(width * height):
        if seen[start] or not mask[start]:
            continue
        seen[start] = 1
        stack = [start]
        min_x = max_x = start % width
        min_y = max_y = start // width
        while stack:
            index = stack.pop()
            y, x = divmod(index, width)
            if x < min_x:
                min_x = x
            if x > max_x:
                max_x = x
            if y < min_y:
                min_y = y
            if y > max_y:
                max_y = y
            for neighbour, ok in (
                (index + 1, x + 1 < width),
                (index - 1, x > 0),
                (index + width, y + 1 < height),
                (index - width, y > 0),
            ):
                if ok and mask[neighbour] and not seen[neighbour]:
                    seen[neighbour] = 1
                    stack.append(neighbour)
        boxes.append((min_x, min_y, max_x, max_y))
    return boxes


def cluster(values: list[int], tolerance: int = 20) -> list[int]:
    groups: list[list[int]] = []
    for value in sorted(values):
        if groups and value - groups[-1][-1] <= tolerance:
            groups[-1].append(value)
        else:
            groups.append([value])
    return [round(sum(group) / len(group)) for group in groups]


def socket_columns(frames: list[Image.Image]) -> list[int]:
    centres = [
        (left + right) // 2
        for frame in frames
        for left, top, right, bottom in square_blocks(frame)
        if 100 <= right - left <= 135 and 100 <= bottom - top <= 135 and top > 100
    ]
    columns = cluster(centres)
    if len(columns) != 3:
        raise RuntimeError(f"expected three socket columns, found {len(columns)}")
    return columns


def column_sockets(
    frame: Image.Image,
    template: np.ndarray,
    columns: list[int],
    expected: dict[int, int],
) -> dict[int, list[int]]:
    """Return each column's socket centres, top to bottom.

    Arrows that touch a socket merge with it in the mask, so a column can come
    up short. The missing ones are then found by correlating the socket
    template down that column.
    """
    centres: list[list[int]] = [[] for _ in columns]
    for left, top, right, bottom in square_blocks(frame):
        if not (100 <= right - left <= 135 and 100 <= bottom - top <= 135) or top <= 100:
            continue
        centre = (left + right) // 2
        column = min(range(len(columns)), key=lambda index: abs(columns[index] - centre))
        if abs(columns[column] - centre) > 12:
            continue
        centres[column].append((top + bottom) // 2)
    for column in centres:
        column.sort()

    alpha = np.array(frame.getchannel("A"), dtype=np.float32) / 255.0
    height, width = alpha.shape
    rows = np.fft.rfft2(alpha - alpha.mean())
    kernel = np.pad(template - template.mean(), ((0, height - template.shape[0]), (0, width - template.shape[1])))
    corr = np.fft.irfft2(rows * np.conj(np.fft.rfft2(kernel)), s=(height, width))
    for index, column in enumerate(centres):
        missing = expected[index + 1] - len(column)
        while missing > 0:
            strip = corr[:, max(0, columns[index] - 2):columns[index] + 3].max(axis=1)
            strip = np.where(
                np.array([any(abs(y - known) < 100 for known in column) for y in range(height)]),
                -np.inf,
                strip,
            )
            best = int(np.argmax(strip))
            if not np.isfinite(strip[best]):
                raise RuntimeError(f"socket column {index + 1} is missing a socket")
            column.append(best)
            column.sort()
            missing -= 1
        if len(column) != expected[index + 1]:
            raise RuntimeError(f"socket column {index + 1} has {len(column)} sockets, expected {expected[index + 1]}")
    return {index + 1: centres[index] for index in range(len(columns))}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extracted data directory")
    parser.add_argument("--list", action="store_true", help="list the icons that would be placed")
    args = parser.parse_args()

    excel_root = args.source / "global" / "excel"
    spells_root = args.source / "hd" / "global" / "ui" / "spells"
    skills = read_tsv(excel_root / "skills.txt")
    skill_desc = {row["skilldesc"]: row for row in read_tsv(excel_root / "skilldesc.txt")}
    strings = read_strings(args.source / "local" / "lng" / "strings" / "skills.json")
    panel = load_sprite_frames(spells_root / "skill_trees" / "panel_skilltreebg.sprite")[0]
    body = darken(panel.crop(PANEL_BODY))

    for class_name, config in CLASSES.items():
        class_skills = [row for row in skills if row["charclass"] == config["code"]]
        if len(class_skills) != 30:
            raise RuntimeError(f"{class_name} has {len(class_skills)} skills rather than 30")
        layout = load_sprite_frames(spells_root / "skill_trees" / config["layout"])
        icons = load_sprite_frames(spells_root / config["icons"])
        columns = socket_columns(layout)
        if len(layout) != len(config["tabs"]):
            raise RuntimeError(f"{config['layout']} holds {len(layout)} tabs, expected {len(config['tabs'])}")
        first = next(
            box
            for box in square_blocks(layout[0])
            if 100 <= box[2] - box[0] <= 135 and 100 <= box[3] - box[1] <= 135 and box[1] > 100
        )
        template = np.array(layout[0].getchannel("A"), dtype=np.float32)[first[1]:first[3] + 1, first[0]:first[2] + 1] / 255.0

        by_page: dict[int, list[tuple[str, int, int, int]]] = {}
        for skill in class_skills:
            description = skill_desc.get(skill["skilldesc"])
            if not description:
                raise RuntimeError(f"{skill['skill']} has no skilldesc row")
            name = strings.get(description["str name"].lower(), skill["skill"])
            entry = (name, int(description["SkillRow"]), int(description["SkillColumn"]), int(description["IconCel"]))
            by_page.setdefault(int(description["SkillPage"]), []).append(entry)

        OUTPUT.mkdir(parents=True, exist_ok=True)
        for page, tab_name in config["tabs"].items():
            entries = by_page.get(page, [])
            if len(entries) != 10:
                raise RuntimeError(f"tab {page} has {len(entries)} skills rather than 10")
            expected = {column: sum(1 for entry in entries if entry[2] == column) for column in (1, 2, 3)}
            sockets = column_sockets(layout[page - 1], template, columns, expected)
            # A socket exists only where a skill sits, so within a column the
            # sockets and the skills ordered by SkillRow pair up top to bottom.
            ordered = {
                column: [entry for entry in sorted(entries, key=lambda e: e[1]) if entry[2] == column]
                for column in (1, 2, 3)
            }

            canvas = body.copy()
            overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
            frame = strip_tint(layout[page - 1])
            overlay.paste(
                frame.crop((0, LAYOUT_BODY_TOP, frame.width, frame.height)),
                (LAYOUT_X - PANEL_BODY[0], LAYOUT_Y + LAYOUT_BODY_TOP - PANEL_BODY[1]),
            )
            canvas.alpha_composite(overlay)

            for column, column_skills in ordered.items():
                for slot, (name, row, _column, cel) in enumerate(column_skills):
                    centre_x = columns[column - 1] + LAYOUT_X - PANEL_BODY[0]
                    centre_y = sockets[column][slot] + LAYOUT_Y - PANEL_BODY[1]
                    icon = icons[cel].resize((ICON_SIZE, ICON_SIZE), Image.LANCZOS)
                    canvas.alpha_composite(icon, (centre_x - ICON_SIZE // 2, centre_y - ICON_SIZE // 2))
                    print(f"{class_name} {tab_name}: r{row} c{column} {name} at ({centre_x}, {centre_y})")

            target = OUTPUT / f"{class_name}-{tab_name}.webp"
            if not args.list:
                canvas.convert("RGB").resize(TARGET, Image.LANCZOS).save(target, "WEBP", quality=90, method=6)
                print(f"wrote {target.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
