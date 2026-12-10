"""Bake the blacksmith's trade panel and repair buttons from the D2R extraction.

The vendor window in D2R is drawn from `hd/global/ui/panel/vendors`:
`vendorforge_bg.sprite` is the forged panel behind a blacksmith's stock, and
`repair_button.sprite` / `repairall_button.sprite` carry the anvil's three
states (idle, hover, pressed). This tool writes them as WebP 32-bit RGBA art
the client can put on the existing sheet.

Usage:
    python tools/import_d2r_blacksmith_ui.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

from import_d2r_cursors import decode_sprite

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "ui"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"


def save_sheet(source: Path, destination: Path, name: str) -> tuple[int, int, int]:
    frames, width, height = decode_sprite(source / name)
    sheet = Image.new("RGBA", (width * len(frames), height), (0, 0, 0, 0))
    for index, frame in enumerate(frames):
        sheet.alpha_composite(frame, (index * width, 0))
    destination.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(destination, "WEBP", lossless=True, method=6)
    return len(frames), width, height


def main(argv: list[str]) -> int:
    source = Path(argv[0]) if argv else DEFAULT_SOURCE
    vendors = source / "hd" / "global" / "ui" / "panel" / "vendors"
    if not vendors.is_dir():
        raise SystemExit(f"D2R vendor UI not found: {vendors}")

    targets = (
        ("vendorforge_bg.sprite", "forge-sheet.webp"),
        ("repair_button.sprite", "forge-repair.webp"),
        ("repairall_button.sprite", "forge-repair-all.webp"),
    )
    for source_name, output_name in targets:
        frames, width, height = save_sheet(vendors, ASSET_ROOT / output_name, source_name)
        print(f"{output_name:22s} {frames} frame(s) {width}x{height} ({source_name})")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
