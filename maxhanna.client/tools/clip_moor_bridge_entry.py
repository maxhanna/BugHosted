"""Cut a flat entry edge into the Blood Moor's rim where the Act 1 bridge lands.

Obsolete as a live seam: the walk seams now join flush, with the moor's rim
edge laid on the town's own rim and the deck walking on across it, so there
is no landing depth or entry cut left to bake. The bake this tool wrote stays
in the moor's collision mask as the record of the flat entry it produced, and
the runtime ramp corridor keeps the deck's span open.

Originally: the town's bridge deck ended inside the town's water band, the
moor was placed with its rim corner set back from the deck's end
(CAMPAIGN_BRIDGE_LANDING_DEPTH) and its ground was painted only past a line
across the deck (CAMPAIGN_BRIDGE_ENTRY_CUTBACK), and this tool blocked the
same half-plane so movement, spawns and the gate agreed with the painted
edge. The deck's own span (56px either side) stayed walkable.

The constants below are the ones the original bake used; they no longer
match the runtime seam.
"""

from pathlib import Path

import numpy as np
from PIL import Image

# --- Seam constants (map pixels, must match d2survivors.component.ts) ---
DECK_START = np.array([5736.0, 2920.0])
DECK_END = np.array([6396.0, 3176.0])
LANDING_DEPTH = 200.0  # CAMPAIGN_BRIDGE_LANDING_DEPTH
CUTBACK = 80.0  # CAMPAIGN_BRIDGE_ENTRY_CUTBACK
DECK_HALF_WIDTH = 56.0  # town deck corridor perpendicular allowance
BLOCK_MARGIN_WU = 1.0  # block a hair past the painted line (world units)

WORLD_PER_PX = 60.0 / 160.0
CHUNK_WORLD_W, CHUNK_WORLD_H = 720.0, 480.0


def image_to_world_linear(vx, vy):
    """Shared affine part of the world projection (map pixels -> world units)."""
    s = WORLD_PER_PX
    return ((vx + 2 * vy) * s, (2 * vy - vx) * s)


def image_dir_to_world(dx, dy):
    ax, ay = dx * 2 * WORLD_PER_PX, dy * 4 * WORLD_PER_PX
    wx, wy = (ax + ay) / 2, (ay - ax) / 2
    n = float(np.hypot(wx, wy))
    return (wx / n, wy / n)


def main():
    root = Path(__file__).resolve().parent.parent
    worlds = root / "src" / "assets" / "d2survivors" / "maps" / "worlds"
    mask_path = worlds / "a1-blood-moor-walls-collision.png"
    mask = Image.open(mask_path)
    assert mask.mode == "L", f"unexpected mask mode {mask.mode}"
    assert mask.size == (8640, 4576), f"unexpected mask size {mask.size}"
    before = np.array(mask)

    deck = DECK_END - DECK_START
    deck_len = float(np.linalg.norm(deck))
    d = deck / deck_len

    # Rim corner in the moor's frame (matches the runtime 0.995 corner rule).
    walk_x, walk_y, walk_hw, walk_hh = 4280.0, 2416.0, 4280.0, 2160.0
    corner = np.array([walk_x - walk_hw * 0.995, walk_y])

    # Joining corner in the town's frame, and the clip anchor on the deck.
    seam_town = DECK_END - d * LANDING_DEPTH
    anchor_town = DECK_END - d * CUTBACK

    # A moor pixel q maps to world offset M((q - corner) + K) relative to the
    # anchor, where K is the town-frame corner-to-anchor vector.
    k = seam_town - anchor_town
    dw = image_dir_to_world(float(d[0]), float(d[1]))

    h, w = before.shape
    ys, xs = np.mgrid[0:h, 0:w].astype(float)
    near = (xs < corner[0] + 1200) & (np.abs(ys - corner[1]) < 1200)
    share = np.abs(xs - walk_x) / walk_hw + np.abs(ys - walk_y) / walk_hh

    vx = (xs - corner[0]) + k[0]
    vy = (ys - corner[1]) + k[1]
    wx = (vx + 2 * vy) * WORLD_PER_PX
    wy = (2 * vy - vx) * WORLD_PER_PX
    signed = wx * dw[0] + wy * dw[1]

    tip = corner + d * LANDING_DEPTH
    deck_dist = np.abs((xs - tip[0]) * d[1] - (ys - tip[1]) * d[0])

    cut = near & (share <= 1.0) & (signed < BLOCK_MARGIN_WU) & (deck_dist > DECK_HALF_WIDTH)
    after = before.copy()
    after[cut] = 255

    print(f"mask {mask_path.name} {w}x{h}")
    print(f"corner moor-px ({corner[0]:.1f},{corner[1]:.1f}) "
          f"seam town-px ({seam_town[0]:.1f},{seam_town[1]:.1f})")
    print(f"blocked before: {int((before > 127).sum())} "
          f"newly blocked: {int(cut.sum())} "
          f"deck-strip pixels kept clear inside cut bbox: "
          f"{int((near & (share <= 1.0) & (signed < BLOCK_MARGIN_WU) & (deck_dist <= DECK_HALF_WIDTH)).sum())}")
    Image.fromarray(after).save(mask_path)
    print(f"wrote {mask_path}")


if __name__ == "__main__":
    main()
