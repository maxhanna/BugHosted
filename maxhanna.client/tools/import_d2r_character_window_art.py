"""Import D2R's character window and HUD art.

The character sheet's background is already imported by
``import_d2r_ui_panels.py``; this brings the rest of the window the same
panel is shown with:

- the advanced-stats panel (the sheet beside it) and the two small frames its
  rows are drawn in,
- the arrow on the character panel's border that opens it (a four-frame
  ``SpA1`` strip: idle, hover, pressed, pressed-hover),
- the classic HUD strip (``front_panel``): the angel's life orb, the metal bar
  between them and the demon's mana orb, sliced on its transparent gaps, plus
  the experience and stamina bars that ring the metal bar.

Usage:
    python tools/import_d2r_character_window_art.py
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

from import_d2r_cursors import decode_sprite

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "ui"
SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
PANEL = SOURCE / "hd" / "global" / "ui" / "panel"

SINGLE_FRAMES = {
    "advanced-stats-panel": ("advancedcharactersheet/advancedcharactersheet_bg.sprite", 0),
    "advanced-stats-statistic": ("advancedcharactersheet/advancedcharactersheet_statisticbox.sprite", 0),
    "advanced-stats-value": ("advancedcharactersheet/advancedcharactersheet_valuebox.sprite", 0),
    "hud-experience-bar": ("hud_02/experience_bar.sprite", 0),
    "hud-stamina-bar": ("hud_02/stamina_bar.sprite", 0),
}

# The arrow strip: idle and pressed frames, so the open panel keeps a lit arrow.
ARROW_FRAMES = {
    "advanced-stats-arrow": 0,
    "advanced-stats-arrow-open": 3,
}

# The character sheet's level-up button: the red stone square with the gold
# cross that spends an attribute point. Its four frames are idle, hover,
# pressed and the disabled grey one.
LEVEL_UP_BUTTON_FRAMES = {
    "attribute-plus": 0,
    "attribute-plus-hover": 1,
    "attribute-plus-pressed": 2,
    "attribute-plus-disabled": 3,
}


def slice_hud(frames: list[Image.Image]) -> dict[str, Image.Image]:
    """Split ``front_panel`` into angel-orb, metal bar and demon-orb."""
    image = frames[0].convert("RGBA")
    alpha = image.getchannel("A")
    tops = [
        next((y for y in range(image.height) if alpha.getpixel((x, y)) > 0), image.height)
        for x in range(image.width)
    ]
    # The orbs' statues rise far above the bar, so the bar is the stretch of
    # columns whose topmost opaque pixel sits low in the strip.
    low = image.height * 0.4
    runs: list[tuple[int, int]] = []
    start: int | None = None
    for x, top in enumerate(tops):
        if top >= low and start is None:
            start = x
        elif top < low and start is not None:
            runs.append((start, x))
            start = None
    if start is not None:
        runs.append((start, image.width))
    if not runs:
        raise ValueError("front_panel has no low metal bar to slice")
    # The orbs leave a stray low column at each edge; the bar is the long run.
    left, right = max(runs, key=lambda run: run[1] - run[0])
    cuts = {"hud-left-orb": (0, left), "hud-bar": (left, right), "hud-right-orb": (right, image.width)}
    pieces = {}
    for name, (start, end) in cuts.items():
        if end <= start:
            raise ValueError(f"{name} slice is empty")
        pieces[name] = image.crop((start, 0, end, image.height))
        print(f"{name}: {start}..{end} -> {pieces[name].width}x{pieces[name].height}")
    return pieces


def main() -> int:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, object] = {}
    for name, (source_name, index) in SINGLE_FRAMES.items():
        frames, width, height = decode_sprite(PANEL / source_name)
        target = OUTPUT / f"{name}.webp"
        frames[index].save(target, "WEBP", lossless=True, quality=100)
        manifest[name] = {"source": source_name, "index": index, "width": width, "height": height}
        print(f"{name}: {width}x{height} -> {target}")

    arrow_frames, arrow_width, arrow_height = decode_sprite(
        PANEL / "character_sheet" / "advancedstatsbutton.sprite"
    )
    if len(arrow_frames) < 4:
        raise ValueError("advancedstatsbutton should hold four frames")
    for name, index in ARROW_FRAMES.items():
        target = OUTPUT / f"{name}.webp"
        arrow_frames[index].save(target, "WEBP", lossless=True, quality=100)
        manifest[name] = {
            "source": "character_sheet/advancedstatsbutton.sprite",
            "index": index,
            "width": arrow_width,
            "height": arrow_height,
        }
        print(f"{name}: frame {index} -> {target}")

    level_frames, level_width, level_height = decode_sprite(
        PANEL / "character_sheet" / "levelupbutton.sprite"
    )
    if len(level_frames) < 4:
        raise ValueError("levelupbutton should hold four frames")
    for name, index in LEVEL_UP_BUTTON_FRAMES.items():
        target = OUTPUT / f"{name}.webp"
        level_frames[index].save(target, "WEBP", lossless=True, quality=100)
        manifest[name] = {
            "source": "character_sheet/levelupbutton.sprite",
            "index": index,
            "width": level_width,
            "height": level_height,
        }
        print(f"{name}: frame {index} -> {target}")

    hud_frames, hud_width, hud_height = decode_sprite(PANEL / "hud_02" / "front_panel.sprite")
    for name, piece in slice_hud(hud_frames).items():
        target = OUTPUT / f"{name}.webp"
        piece.save(target, "WEBP", quality=92, method=6)
        manifest[name] = {
            "source": "hud_02/front_panel.sprite",
            "width": piece.width,
            "height": piece.height,
            "of": [hud_width, hud_height],
        }
        print(f"{name} -> {target}")

    (OUTPUT / "character-window.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
