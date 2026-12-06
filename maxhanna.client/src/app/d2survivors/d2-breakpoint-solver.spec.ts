import {
  D2_SOCKET_UPGRADE_TOKENS,
  auditAttackBreakpoints,
  auditBlockBreakpoints,
  auditCastBreakpoints,
  auditHitRecoveryBreakpoints,
  auditMultiHitBreakpoints,
  auditStatBreakpoints,
  suggestSocketCharmCombo,
} from "./d2-breakpoint-solver";
import { d2MultiHitFrames } from "./d2-action-speed";

describe("D2 breakpoint solver", () => {
  it("finds the wasted FCR above a sorceress breakpoint", () => {
    const report = auditCastBreakpoints("sorceress", 115);

    expect(report.currentFrames).toBe(8);
    expect(report.currentNotation).toBe("8f");
    // 105% is the first point of the 8-frame tier, so 10% is doing nothing.
    expect(report.activeBreakpoint).toBe(105);
    expect(report.excessStat).toBe(10);

    const next = report.nextBreakpoints[0];
    expect(next.threshold).toBe(200);
    expect(next.additionalNeeded).toBe(85);
    expect(next.frames).toBe(7);
    expect(next.notation).toBe("7f");
    expect(next.actionsPerSecond).toBeCloseTo(3.57, 1);
  });

  it("reports no waste when the stat sits exactly on a breakpoint", () => {
    const report = auditCastBreakpoints("sorceress", 105);

    expect(report.activeBreakpoint).toBe(105);
    expect(report.excessStat).toBe(0);
  });

  it("walks hit recovery back to the exact tier floor", () => {
    const report = auditHitRecoveryBreakpoints("barbarian", 20);

    expect(report.currentFrames).toBe(7);
    expect(report.activeBreakpoint).toBe(15);
    expect(report.excessStat).toBe(5);
    expect(report.nextBreakpoints[0]).toEqual(jasmine.objectContaining({
      threshold: 27, additionalNeeded: 7, frames: 6,
    }));
  });

  it("treats Holy Shield as its own block ladder", () => {
    const shielded = auditBlockBreakpoints("paladin", 95, true);
    expect(shielded.currentFrames).toBe(1);
    expect(shielded.activeBreakpoint).toBe(86);
    expect(shielded.excessStat).toBe(9);
    expect(shielded.nextBreakpoints).toEqual([]);

    const bare = auditBlockBreakpoints("paladin", 0, true);
    expect(bare.currentFrames).toBe(2);
    expect(bare.nextBreakpoints[0]).toEqual(jasmine.objectContaining({
      threshold: 86, frames: 1,
    }));
  });

  it("audits a flurry by total frames and its own notation", () => {
    const report = auditMultiHitBreakpoints("Zeal", "1HS", 5, 45, 35, 0);
    const expected = d2MultiHitFrames("Zeal", "1HS", 5, 45, 35, 0);

    expect(report.currentFrames).toBe(expected.totalFrames);
    expect(report.currentNotation.split("/").length).toBe(5);
    expect(report.currentStat).toBe(45);
    if (report.nextBreakpoints.length) {
      const next = report.nextBreakpoints[0];
      expect(next.frames).toBeLessThan(report.currentFrames);
      expect(next.notation.split("/").length).toBe(5);
      expect(next.additionalNeeded).toBe(next.threshold - 45);
    }
  });

  it("audits plain attacks too, with the weapon's WSM baked in", () => {
    const report = auditAttackBreakpoints("paladin", "1HS", 0, 0, 0);
    expect(report.statName).toBe("Gear IAS");
    expect(report.currentFrames).toBe(13);
    expect(report.nextBreakpoints[0].threshold).toBeGreaterThan(0);
    expect(report.nextBreakpoints[0].frames).toBeLessThan(13);
  });

  it("accepts any function as its own evaluator", () => {
    const report = auditStatBreakpoints("Test", 10, (stat) => ({ frames: stat >= 12 ? 1 : 2 }));
    expect(report.currentFrames).toBe(2);
    expect(report.excessStat).toBe(10);
    expect(report.nextBreakpoints).toEqual([jasmine.objectContaining({ threshold: 12, frames: 1 })]);
  });

  it("solves the fewest tokens for the missing stat", () => {
    expect(suggestSocketCharmCombo(15, "IAS")).toEqual(["15% IAS Jewel"]);
    expect(suggestSocketCharmCombo(0, "IAS")).toEqual([]);
    expect(suggestSocketCharmCombo(15, "Unknown")).toBeNull();

    const fhr = suggestSocketCharmCombo(30, "FHR");
    expect(fhr).not.toBeNull();
    const total = (fhr ?? []).reduce((sum, name) => {
      const token = D2_SOCKET_UPGRADE_TOKENS["FHR"].find(([label]) => label === name);
      return sum + (token?.[1] ?? 0);
    }, 0);
    expect(total).toBeGreaterThanOrEqual(30);
    expect((fhr ?? []).length).toBeLessThanOrEqual(4);
  });

  it("respects the slot budget", () => {
    // 600% FHR cannot be reached with four 20% tokens.
    expect(suggestSocketCharmCombo(600, "FHR", 4)).toBeNull();
    expect(suggestSocketCharmCombo(20, "FBR")).toEqual(["Shael Rune (Shield +20%)"]);
  });
});
