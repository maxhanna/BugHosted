"""Import D2R's own waypoint window art.

The waypoint list is drawn inside the same bead-and-rivet window as every other
in-game panel.  ``waypoints_base`` is that whole window at 1162x1507, so the
component only has to place the title, the act tabs and the rows over the art
instead of faking a frame with borders and shadows.  ``waypointstab_classic`` is
the two-frame act tab (frame 0 active, frame 1 inactive).

Usage:
    python tools/import_d2r_waypoint_panel.py
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

from import_d2r_cursors import decode_sprite

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "ui"
SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

PANELS = {
    # The window: bead-and-rivet frame, riveted inner plate, gold hairline.
    "waypoint-panel": "hd/global/ui/panel/waypoints/waypoints_base.sprite",
    # Act tabs, active frame then inactive.
    "waypoint-tab": "hd/global/ui/controller/panel/waypoints/v2/waypointstab_classic.sprite",
}


def main() -> int:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for output_name, source_name in PANELS.items():
        frames, frame_width, height = decode_sprite(SOURCE / source_name)
        if len(frames) == 1:
            target = OUTPUT / f"{output_name}.webp"
            frames[0].save(target, "WEBP", quality=92, method=6)
            width = frame_width
        else:
            # A horizontal strip: one frame after the next, so the component can
            # slice a frame by index with background-position.
            width = frame_width * len(frames)
            strip = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            for index, frame in enumerate(frames):
                strip.alpha_composite(frame, (index * frame_width, 0))
            target = OUTPUT / f"{output_name}.webp"
            strip.save(target, "WEBP", quality=92, method=6)
        manifest[output_name] = {
            "source": source_name,
            "frames": len(frames),
            "frameWidth": frame_width,
            "height": height,
            "width": width,
        }
        print(f"{output_name}: {len(frames)} frame(s) {frame_width}x{height} -> {target}")

    (OUTPUT / "waypoint-panel.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
