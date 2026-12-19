"""Import D2R's HUD mini-menu, sprint and bar art.

``import_d2r_character_window_art.py`` slices the classic HUD strip
(``front_panel``) into the orbs and the metal bar.  This brings the rest of
the bar's art from the same HD extract:

- the mini-menu buttons (character, skill tree, quest log, game menu) in
  their idle, hover and "status update" (red) frames,
- the frontend cog for the game options screen,
- the sprint runner beside the stamina bar,
- the experience and stamina bars themselves.

Usage:
    python tools/import_d2r_hud_art.py
"""

from __future__ import annotations

import json
from pathlib import Path

from import_d2r_cursors import decode_sprite

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "ui"
SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
UI = SOURCE / "hd" / "global" / "ui"

# Frame order on the D2R mini-menu buttons (from hudpanelhd.json): idle,
# pressed, hovered, then the red status-update frames (normal, pressed,
# hovered) for panels with an unspent point or a new entry.
FRAMES = {
    "hud-tool-character": ("panel/hud_02/character.sprite", 0),
    "hud-tool-character-hover": ("panel/hud_02/character.sprite", 2),
    "hud-tool-character-points": ("panel/hud_02/character.sprite", 3),
    "hud-tool-character-points-hover": ("panel/hud_02/character.sprite", 5),
    "hud-tool-skilltree": ("panel/hud_02/skilltree.sprite", 0),
    "hud-tool-skilltree-hover": ("panel/hud_02/skilltree.sprite", 2),
    "hud-tool-skilltree-points": ("panel/hud_02/skilltree.sprite", 3),
    "hud-tool-skilltree-points-hover": ("panel/hud_02/skilltree.sprite", 5),
    "hud-tool-questlog": ("panel/hud_02/questlog.sprite", 0),
    "hud-tool-questlog-hover": ("panel/hud_02/questlog.sprite", 2),
    "hud-tool-menu": ("panel/hud_02/pausemenu.sprite", 0),
    "hud-tool-menu-hover": ("panel/hud_02/pausemenu.sprite", 2),
    # Frontend cog: idle, pressed, hovered (mainmenupanelhd.json), disabled.
    "hud-tool-options": ("frontend/hd/final/frontend_cog.sprite", 0),
    "hud-tool-options-hover": ("frontend/hd/final/frontend_cog.sprite", 2),
    # Sprint runner: inactive idle, pressed, hovered, active idle, pressed,
    # hovered. The gold active idle frame marks running; frame 0 marks walking.
    "hud-sprint": ("panel/hud_02/sprint.sprite", 0),
    "hud-sprint-run": ("panel/hud_02/sprint.sprite", 3),
    # Bars: a single strip each; the component clips the fill by progress.
    "hud-experience-bar": ("panel/hud_02/experience_bar.sprite", 0),
    "hud-stamina-bar": ("panel/hud_02/stamina_bar.sprite", 0),
}

MIN_FRAMES = {
    "panel/hud_02/character.sprite": 6,
    "panel/hud_02/skilltree.sprite": 6,
    "panel/hud_02/questlog.sprite": 6,
    "panel/hud_02/pausemenu.sprite": 3,
    "frontend/hd/final/frontend_cog.sprite": 4,
    "panel/hud_02/sprint.sprite": 6,
}


def main() -> int:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, object] = {}
    cache: dict[str, tuple[list, int, int]] = {}
    for name, (source_name, index) in FRAMES.items():
        if source_name not in cache:
            frames, width, height = decode_sprite(UI / source_name)
            required = MIN_FRAMES.get(source_name, 1)
            if len(frames) < required:
                raise ValueError(f"{source_name} should hold {required} frames, found {len(frames)}")
            cache[source_name] = (frames, width, height)
        frames, width, height = cache[source_name]
        target = OUTPUT / f"{name}.webp"
        frames[index].save(target, "WEBP", lossless=True, quality=100)
        manifest[name] = {
            "source": f"hd/global/ui/{source_name}",
            "index": index,
            "width": width,
            "height": height,
        }
        print(f"{name}: frame {index} ({width}x{height}) -> {target}")

    (OUTPUT / "hud-art.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
