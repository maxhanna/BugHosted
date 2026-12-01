"""Scratch: spec coverage for the touch action button."""
import io
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / "src/app/d2survivors/d2survivors.component.spec.ts"

with io.open(SPEC, "r", encoding="utf-8", newline="") as handle:
    source = handle.read()
nl = "\r\n" if "\r\n" in source else "\n"


def tr(value: str) -> str:
    return value.replace("\n", nl)


anchor = tr('''    expect(component.castMobileAttackSlot("basic")).toBeTrue();
    expect(component.attackProjectiles[0].targetX).toBeGreaterThan(250);
  });
''')

addition = tr('''
  it("raises a touch action button on a portal and takes the hero through it", () => {
    component.activeTab = "run";
    component.runActive = true;
    component.mobileSkillButtonsEnabled = true;
    component.playerX = 250;
    component.playerY = 250;
    component.zonePortalOpen = true;
    (component as any).zonePortalX = 262;
    (component as any).zonePortalY = 250;

    // Standing in the doorway raises the button, labelled with what it does.
    expect(component.mobileInteractAction?.tone).toBe("zone");
    expect(component.mobileInteractAction?.label).toBe("ENTER PORTAL");

    // A portal across the room leaves it hidden: the hero has to walk in.
    (component as any).zonePortalX = 420;
    expect(component.mobileInteractAction).toBeNull();
    (component as any).zonePortalX = 262;

    const cross = spyOn(component as any, "crossZonePortal");
    component.onMobileInteract();
    expect(cross).toHaveBeenCalled();
  });

  it("lights and opens a waypoint from the touch action button", () => {
    component.activeTab = "run";
    component.runActive = true;
    component.mobileSkillButtonsEnabled = true;
    component.currentAct = 1;
    component.currentAreaIndex = 1;
    component.discoveredWaypoints = [];
    component.waypointPanelOpen = false;
    const stone = (component as any).currentWaypointPoint();
    component.playerX = stone.x;
    component.playerY = stone.y;

    expect(component.mobileInteractAction?.tone).toBe("waypoint");
    expect(component.mobileInteractAction?.label).toBe("DISCOVER");

    component.onMobileInteract();
    expect(component.waypointDiscovered()).toBeTrue();
    expect(component.waypointPanelOpen).toBeTrue();

    // The panel owns the screen, so the button steps aside; once it closes the
    // stone is lit and the same button names it.
    expect(component.mobileInteractAction).toBeNull();
    component.closeWaypointPanel();
    expect(component.mobileInteractAction?.label).toBe("WAYPOINT");

    // A step away from the stone hides it again.
    component.playerX = stone.x + 200;
    expect(component.mobileInteractAction).toBeNull();
  });

  it("keeps the touch action button off a pointer device's arena", () => {
    component.activeTab = "run";
    component.runActive = true;
    component.mobileSkillButtonsEnabled = false;
    component.playerX = 250;
    component.playerY = 250;
    component.zonePortalOpen = true;
    (component as any).zonePortalX = 250;
    (component as any).zonePortalY = 250;

    expect(component.mobileInteractAction).toBeNull();
    component.onMobileInteract();
  });
''')

if source.count(anchor) != 1:
    print(f"anchor found {source.count(anchor)} times")
    sys.exit(1)
source = source.replace(anchor, anchor + addition)
with io.open(SPEC, "w", encoding="utf-8", newline="") as handle:
    handle.write(source)
print("spec patched")
