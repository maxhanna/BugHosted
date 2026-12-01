"""Scratch: add a touch action button for portals and waypoints."""
import io
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FAILURES = []


def patch(relative: str, replacements: list[tuple[str, str]]) -> None:
    path = ROOT / relative
    with io.open(path, "r", encoding="utf-8", newline="") as handle:
        text = handle.read()
    nl = "\r\n" if "\r\n" in text else "\n"
    for old, new in replacements:
        old = old.replace("\n", nl)
        new = new.replace("\n", nl)
        count = text.count(old)
        if count != 1:
            FAILURES.append(f"{relative}: expected 1 match, found {count}: {old[:80]!r}")
            continue
        text = text.replace(old, new)
    if FAILURES:
        return
    with io.open(path, "w", encoding="utf-8", newline="") as handle:
        handle.write(text)


patch("src/app/d2survivors/d2survivors.component.ts", [
    (
        '''/** The click a portal takes: the act door moves the act on, the blue one the area. */
  private enterPortal(tone: "act" | "zone"): void {
    if (tone === "act") this.advanceAct();
    else this.crossZonePortal();
  }
''',
        '''/** The click a portal takes: the act door moves the act on, the blue one the area. */
  private enterPortal(tone: "act" | "zone"): void {
    if (tone === "act") this.advanceAct();
    else this.crossZonePortal();
  }
  /**
   * The touch action button: a finger has no cursor to aim a portal frame or a
   * waypoint stone with, so standing on one raises a button that does what the
   * click would. It reports the door the hero is inside, nearest first.
   */
  get mobileInteractAction(): { label: string; aria: string; tone: "act" | "zone" | "waypoint" } | null {
    if (!this.mobileSkillButtonsEnabled || !this.runActive || this.activeTab !== "run") return null;
    if (this.escapeMenuOpen || this.inventoryOpen || this.skillTreeOpen || this.waypointPanelOpen) return null;
    if (this.campaignVictory || !this.currentArea) return null;
    if (this.actPortalOpen && this.portalWithinReach(this.actPortalX, this.actPortalY)) {
      return { label: "ENTER PORTAL", aria: "Enter the red portal to the next act", tone: "act" };
    }
    if (this.zonePortalOpen && this.portalWithinReach(this.zonePortalX, this.zonePortalY)) {
      return { label: "ENTER PORTAL", aria: "Enter the blue portal to the next area", tone: "zone" };
    }
    const stone = this.currentWaypointPoint();
    if (stone && this.currentWaypointLabel
      && Math.hypot(stone.x - this.playerX, stone.y - this.playerY) <= WAYPOINT_INTERACT_REACH) {
      return this.waypointDiscovered()
        ? { label: "WAYPOINT", aria: "Open the waypoint to travel between areas", tone: "waypoint" }
        : { label: "DISCOVER", aria: "Touch the waypoint to light it", tone: "waypoint" };
    }
    return null;
  }
  onMobileInteract(): void {
    const action = this.mobileInteractAction;
    if (!action) return;
    if (action.tone === "waypoint") {
      this.interactWithWaypoint();
      return;
    }
    this.enterPortal(action.tone);
  }
''',
    ),
])

patch("src/app/d2survivors/d2survivors.component.html", [
    (
        '''        <button type="button" class="d2s-mobile-attack secondary-skill"''',
        '''        <button type="button" class="d2s-mobile-interact" *ngIf="mobileInteractAction as action"
          [class.waypoint]="action.tone === 'waypoint'"
          [attr.aria-label]="action.aria"
          [attr.title]="action.aria"
          (click)="onMobileInteract()">{{ action.label }}</button>
        <button type="button" class="d2s-mobile-attack secondary-skill"''',
    ),
])

patch("src/app/d2survivors/d2survivors.component.css", [
    (
        '''.d2s-mobile-attack.unaffordable .d2s-skill-art,
.d2s-mobile-attack.unaffordable .d2s-skill-overlay,
.d2s-mobile-attack.unaffordable .d2s-skill-icon { filter: grayscale(0.55) brightness(0.75); }
''',
        '''.d2s-mobile-attack.unaffordable .d2s-skill-art,
.d2s-mobile-attack.unaffordable .d2s-skill-overlay,
.d2s-mobile-attack.unaffordable .d2s-skill-icon { filter: grayscale(0.55) brightness(0.75); }
/* Appears between the attack buttons only while the hero stands on a door. */
.d2s-mobile-interact {
  align-self: center;
  min-width: 96px;
  max-width: 132px;
  height: 44px;
  padding: 0 12px;
  color: #ffe9b6;
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: 0.08em;
  text-align: center;
  white-space: nowrap;
  border: 3px ridge #b78de0;
  border-radius: 22px;
  background: radial-gradient(circle at 40% 20%, #4a3a78, #191333 62%, #08090b);
  box-shadow: inset 0 0 10px #000, 0 3px 9px #000c, 0 0 16px #8c5cff77;
  cursor: pointer;
  pointer-events: auto;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.d2s-mobile-interact.waypoint {
  border-color: #7fb0d8;
  background: radial-gradient(circle at 40% 20%, #2c5570, #0f1a22 62%, #08090b);
  box-shadow: inset 0 0 10px #000, 0 3px 9px #000c, 0 0 16px #62c6ff66;
}
.d2s-mobile-interact:active,
.d2s-mobile-interact:focus-visible { border-color: #ffe9b6; outline: 1px solid #ffe9b6; }
''',
    ),
    (
        '''  .d2s-mobile-attack .d2s-skill-icon { font-size: 26px; }
}
''',
        '''  .d2s-mobile-attack .d2s-skill-icon { font-size: 26px; }
  .d2s-mobile-interact { min-width: 82px; max-width: 108px; height: 38px; font-size: 10px; }
}
''',
    ),
])

if FAILURES:
    print("\n".join(FAILURES))
    sys.exit(1)
print("mobile interact patched")
