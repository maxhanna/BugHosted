"""Import the Diablo II: Resurrected Scroll of Inifuss panel and HD item art.

D2R draws the Scroll of Inifuss on a framed parchment panel with five rune
symbols, the numbered red labels 1-5, five sparkles that brighten the numbered
positions one after another, and a close button.  It also ships the 196x196 HD
inventory icon for the bark: the Scroll of Inifuss and the Key to the Cairn
Stones use the same scroll art, so the client shares one PNG for both.  This
tool reads the original HD sprites and layout, then writes the web assets and
a generated TypeScript manifest the client uses to lay out the same panel.

Outputs:

* `src/assets/d2survivors/ui/scroll-of-inifuss/panel.webp` (1162x1507)
* `src/assets/d2survivors/ui/scroll-of-inifuss/symbols.png` (five 101x106 symbols)
* `src/assets/d2survivors/ui/scroll-of-inifuss/numbers.png` (five 103x106 labels)
* `src/assets/d2survivors/ui/scroll-of-inifuss/sparkles.webp` (17 frames, 236x466)
* `src/assets/d2survivors/ui/scroll-of-inifuss/close.png` (four 83x84 frames)
* `src/assets/d2survivors/items/scroll-of-inifuss.png` (196x196, scroll and key)
* `src/app/d2survivors/d2-scroll-of-inifuss-assets.generated.ts`

Usage:
    python tools/import_d2r_scroll_of_inifuss.py
"""

from __future__ import annotations

import argparse
import json
import re
import struct
from pathlib import Path

from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors"
UI_OUTPUT = ASSET_ROOT / "ui" / "scroll-of-inifuss"
ITEM_OUTPUT = ASSET_ROOT / "items"
MANIFEST_OUTPUT = PROJECT_ROOT / "src" / "app" / "d2survivors" / "d2-scroll-of-inifuss-assets.generated.ts"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
SPRITE_HEADER = struct.Struct("<4sHHIIIIIIII")

UI_SOURCE = "hd/global/ui/scrollofinifuss"
LAYOUT_SOURCE = "global/ui/layouts/scrollofinifusshd.json"
SYMBOL_SPRITES = (
    ("dropup", "soi_dropup.sprite"),
    ("i", "soi_i.sprite"),
    ("dropdown", "soi_dropdown.sprite"),
    ("ii", "soi_ii.sprite"),
    ("zero", "soi_zero.sprite"),
)
PANEL_SPRITE = "soi_panelbg.sprite"
LABELS_SPRITE = "labels.sprite"
SPARKLE_SPRITE = "scrollanim.sprite"
CLOSE_SPRITE = "hd/global/ui/panel/closebtn_4x.sprite"
SCROLL_ICON_SPRITE = "hd/global/ui/items/misc/quest/bark_scroll.sprite"
KEY_ICON_SPRITE = "hd/global/ui/items/misc/scroll/deciphered_bark_scroll.sprite"
SYMBOL_COUNT = 5
NUMBER_COUNT = 5
SPARKLE_COUNT = 5


def load_strip(path: Path) -> tuple[Image.Image, int, int]:
    """Decode one uncompressed red-first D2R sprite strip into frames."""
    data = path.read_bytes()
    if len(data) < SPRITE_HEADER.size:
        raise ValueError(f"{path.name} is too short for a D2R sprite")
    (
        magic, pixel_format, _cell_height, strip_width, frame_height, _reserved0,
        frame_count, _reserved1, _reserved2, byte_count, bytes_per_pixel,
    ) = SPRITE_HEADER.unpack_from(data)
    if magic != b"SpA1":
        raise ValueError(f"{path.name} has unexpected sprite magic {magic!r}")
    if pixel_format != 31 or bytes_per_pixel != 4:
        raise ValueError(f"{path.name} is not an uncompressed 32-bit sprite")
    pixels = data[SPRITE_HEADER.size:]
    if byte_count != len(pixels) or byte_count != strip_width * frame_height * 4:
        raise ValueError(f"{path.name} has an inconsistent pixel payload")
    if strip_width % frame_count != 0:
        raise ValueError(f"{path.name} strip width {strip_width} does not divide into {frame_count} frames")
    image = Image.frombytes("RGBA", (strip_width, frame_height), pixels, "raw", "RGBA")
    if image.getbbox() is None:
        raise ValueError(f"{path.name} has no visible pixels")
    return image, strip_width // frame_count, frame_count


def parse_layout(path: Path) -> dict[str, dict]:
    """Read the D2R HD layout; it carries trailing commas, so relax JSON."""
    text = path.read_text(encoding="utf-8-sig")
    text = re.sub(r",\s*([}\]])", r"\1", text)
    data = json.loads(text)

    def children(node: dict) -> list[dict]:
        return list(node.get("children") or [])

    def find(name: str) -> dict:
        for child in children(data):
            if child.get("name") == name:
                return child
        raise ValueError(f"{LAYOUT_SOURCE} has no {name} widget")

    widgets = {
        "background": find("Background"),
        **{f"symbol{index}": find(f"Symbol{index}") for index in range(1, SYMBOL_COUNT + 1)},
        **{f"number{index}": find(f"Number{index}") for index in range(1, NUMBER_COUNT + 1)},
        **{f"sparkle{index}": find(f"Sparkle{index}") for index in range(1, SPARKLE_COUNT + 1)},
        "close": find("CloseButton"),
    }
    widgets["title"] = find("Title")
    widgets["_root"] = {"secondsBetweenStarts": data.get("fields", {}).get("secondsBetweenStarts", 1)}
    return widgets


def rect_of(widget: dict) -> tuple[int, int]:
    rect = widget["fields"]["rect"]
    return int(rect["x"]), int(rect["y"])


def import_panel_layout(source: Path) -> dict:
    layout = parse_layout(source / LAYOUT_SOURCE)

    panel_sprite = source / UI_SOURCE / "panel" / PANEL_SPRITE
    panel, panel_width, panel_frames = load_strip(panel_sprite)
    if panel_frames != 1:
        raise ValueError(f"{PANEL_SPRITE} is not a single panel image")

    symbols: list[Image.Image] = []
    for name, filename in SYMBOL_SPRITES:
        sprite = source / UI_SOURCE / "panel" / filename
        image, frame_width, frame_count = load_strip(sprite)
        if frame_count != 1:
            raise ValueError(f"{filename} is not a single symbol")
        if symbols and image.size != symbols[0].size:
            raise ValueError(f"{filename} has size {image.size}, expected {symbols[0].size}")
        if image.size != (frame_width, image.height):
            raise ValueError(f"{filename} frame width does not match its image")
        symbols.append(image)
    symbol_width, symbol_height = symbols[0].size
    symbol_strip = Image.new("RGBA", (symbol_width * len(symbols), symbol_height), (0, 0, 0, 0))
    for index, image in enumerate(symbols):
        symbol_strip.paste(image, (index * symbol_width, 0))

    labels, label_width, label_frames = load_strip(source / UI_SOURCE / "panel" / LABELS_SPRITE)
    if label_frames != NUMBER_COUNT:
        raise ValueError(f"{LABELS_SPRITE} has {label_frames} labels, expected {NUMBER_COUNT}")

    sparkles, sparkle_width, sparkle_frames = load_strip(source / UI_SOURCE / "animation" / SPARKLE_SPRITE)
    sparkle_fields = layout["sparkle1"]["fields"]
    sparkle_fps = int(sparkle_fields.get("fps") or 18)
    sparkle_loop = bool(sparkle_fields.get("loop", False))
    seconds_between_starts = layout["_root"]["secondsBetweenStarts"]

    close, close_width, close_frames = load_strip(source / CLOSE_SPRITE)
    close_fields = layout["close"]["fields"]
    hover_frame = int(close_fields.get("hoveredFrame", 3))
    if hover_frame >= close_frames:
        raise ValueError("close button hover frame is outside its strip")
    close_x, close_y = rect_of(layout["close"])

    slots = []
    for index in range(1, SYMBOL_COUNT + 1):
        symbol_x, symbol_y = rect_of(layout[f"symbol{index}"])
        number_x, number_y = rect_of(layout[f"number{index}"])
        sparkle_x, sparkle_y = rect_of(layout[f"sparkle{index}"])
        slots.append({
            "number": index,
            "numberX": number_x,
            "numberY": number_y,
            "symbolX": symbol_x,
            "symbolY": symbol_y,
            "sparkleX": sparkle_x,
            "sparkleY": sparkle_y,
        })

    title_x, title_y = rect_of(layout["title"])
    title_rect = layout["title"]["fields"]["rect"]
    UI_OUTPUT.mkdir(parents=True, exist_ok=True)
    panel.save(UI_OUTPUT / "panel.webp", "WEBP", quality=90, method=6)
    symbol_strip.save(UI_OUTPUT / "symbols.png", "PNG", optimize=True)
    labels.save(UI_OUTPUT / "numbers.png", "PNG", optimize=True)
    sparkles.save(UI_OUTPUT / "sparkles.webp", "WEBP", quality=90, method=6)
    close.save(UI_OUTPUT / "close.png", "PNG", optimize=True)

    return {
        "width": panel.width,
        "height": panel.height,
        "panel": {
            "path": "assets/d2survivors/ui/scroll-of-inifuss/panel.webp",
            "width": panel.width,
            "height": panel.height,
        },
        "symbols": {
            "path": "assets/d2survivors/ui/scroll-of-inifuss/symbols.png",
            "frameWidth": symbol_width,
            "frameHeight": symbol_height,
            "frames": len(symbols),
            "names": [name for name, _ in SYMBOL_SPRITES],
        },
        "numbers": {
            "path": "assets/d2survivors/ui/scroll-of-inifuss/numbers.png",
            "frameWidth": label_width,
            "frameHeight": labels.height,
            "frames": label_frames,
        },
        "sparkles": {
            "path": "assets/d2survivors/ui/scroll-of-inifuss/sparkles.webp",
            "frameWidth": sparkle_width,
            "frameHeight": sparkles.height,
            "frames": sparkle_frames,
            "fps": sparkle_fps,
            "loop": sparkle_loop,
            "secondsBetweenStarts": seconds_between_starts,
        },
        "close": {
            "path": "assets/d2survivors/ui/scroll-of-inifuss/close.png",
            "frameWidth": close_width,
            "frameHeight": close.height,
            "frames": close_frames,
            "hoverFrame": hover_frame,
            "activeFrame": 1,
            "x": close_x,
            "y": close_y,
            "width": close_width,
            "height": close.height,
        },
        "title": {
            "x": title_x,
            "y": title_y,
            "width": int(title_rect["width"]),
            "height": int(title_rect["height"]),
        },
        "slots": slots,
        "icons": {
            "scroll": "assets/d2survivors/items/scroll-of-inifuss.png",
            "key": "assets/d2survivors/items/scroll-of-inifuss.png",
        },
    }


def load_icon(source: Path, relative: str) -> Image.Image:
    """Decode one 196x196 single-frame HD inventory icon."""
    data = (source / relative).read_bytes()
    (
        magic, pixel_format, _cell_height, width, height, _reserved0,
        frame_count, _reserved1, _reserved2, byte_count, bytes_per_pixel,
    ) = SPRITE_HEADER.unpack_from(data)
    if magic != b"SpA1" or pixel_format != 31 or bytes_per_pixel != 4 or frame_count != 1:
        raise ValueError(f"{relative} is not a single uncompressed 32-bit sprite")
    pixels = data[SPRITE_HEADER.size:]
    if byte_count != len(pixels) or byte_count != width * height * 4:
        raise ValueError(f"{relative} has an inconsistent pixel payload")
    image = Image.frombytes("RGBA", (width, height), pixels, "raw", "RGBA")
    if image.getbbox() is None:
        raise ValueError(f"{relative} has no visible pixels")
    return image


def import_icons(source: Path) -> None:
    ITEM_OUTPUT.mkdir(parents=True, exist_ok=True)
    scroll = load_icon(source, SCROLL_ICON_SPRITE)
    key = load_icon(source, KEY_ICON_SPRITE)
    if scroll.size != key.size or scroll.tobytes() != key.tobytes():
        raise ValueError("Scroll of Inifuss and Key to the Cairn Stones icons differ; write both")
    scroll.save(ITEM_OUTPUT / "scroll-of-inifuss.png", "PNG", optimize=True)


def write_manifest(art: dict) -> None:
    body = json.dumps(art, indent=2)
    MANIFEST_OUTPUT.write_text(
        "// Generated by tools/import_d2r_scroll_of_inifuss.py. Do not edit by hand.\n"
        "// Original Diablo II: Resurrected Scroll of Inifuss panel and HD item art.\n"
        f"export const D2_SCROLL_OF_INIFUSS_ART = {body} as const;\n",
        encoding="utf-8",
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="D2R extracted data directory")
    args = parser.parse_args()

    art = import_panel_layout(args.source)
    import_icons(args.source)
    write_manifest(art)
    print(f"imported Scroll of Inifuss panel {art['width']}x{art['height']}, "
          f"{len(art['slots'])} numbered slots, {art['sparkles']['frames']} sparkle frames")
    print("wrote the shared HD scroll icon scroll-of-inifuss.png")
    print(f"wrote manifest {MANIFEST_OUTPUT.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
