import {
  d2AttackFrames,
  d2CastFrames,
  d2CastFramesFromBase,
  d2CastTiming,
  d2EffectiveFasterCastRate,
  d2EffectiveIncreasedAttackSpeed,
  d2FramesToSeconds,
  d2NextAttackBreakpoint,
  d2NextCastBreakpoint,
  d2TrapFrames,
  d2WeaponClass,
  d2WeaponSpeedModifier,
  d2JabHitFrames,
  d2RollbackHitFrames,
  d2RollbackParams,
  d2ShapeshiftAnimRate,
  d2ShapeshiftFrames,
  d2ShapeshiftRollback,
  d2FbrFrames,
  d2FhrFrames,
  d2LegacyWhirlwindFpa,
  d2WhirlwindFpa,
  getNextBreakpoint,
} from "./d2-action-speed";

describe("Diablo 2 action speeds", () => {
  it("matches the Sorceress FCR table, step for step", () => {
    expect(d2CastFrames("sorceress", 0)).toBe(13);
    expect(d2CastFrames("sorceress", 8)).toBe(13);
    expect(d2CastFrames("sorceress", 9)).toBe(12);
    expect(d2CastFrames("sorceress", 36)).toBe(11);
    expect(d2CastFrames("sorceress", 37)).toBe(10);
    expect(d2CastFrames("sorceress", 104)).toBe(9);
    expect(d2CastFrames("sorceress", 105)).toBe(8);
    // 199% is no faster than 105%: gear is a step function, not a multiplier.
    expect(d2CastFrames("sorceress", 199)).toBe(8);
    expect(d2CastFrames("sorceress", 200)).toBe(7);
  });

  it("keeps the class and form tables distinct", () => {
    expect(d2CastFrames("paladin", 0)).toBe(15);
    expect(d2CastFrames("necromancer", 0)).toBe(16);
    expect(d2CastFrames("warlock", 0)).toBe(15);
    expect(d2CastFrames("warlock", 8)).toBe(15);
    expect(d2CastFrames("warlock", 9)).toBe(14);
    expect(d2CastFrames("warlock", 18)).toBe(13);
    expect(d2CastFrames("warlock", 30)).toBe(12);
    expect(d2CastFrames("warlock", 48)).toBe(11);
    expect(d2CastFrames("warlock", 75)).toBe(10);
    expect(d2CastFrames("warlock", 124)).toBe(10);
    expect(d2CastFrames("warlock", 125)).toBe(9);
    expect(d2CastFrames("amazon", 0)).toBe(19);
    expect(d2CastFrames("druid", 0)).toBe(18);
    expect(d2CastFrames("druid", 4)).toBe(17);
    expect(d2CastFrames("druidWerewolf", 0)).toBe(16);
    expect(d2CastFrames("druidWerebear", 0)).toBe(16);
    expect(d2CastFrames("necromancerVampire", 0)).toBe(23);
    expect(d2CastFrames("sorceressLightning", 0)).toBe(19);
    expect(d2CastFrames("sorceressLightning", 194)).toBe(11);
    expect(d2CastFrames("sorceressLightning", 193)).toBe(12);
  });

  it("matches Sorceress Fire Bolt's 25 Hz frame and action frame breakpoints", () => {
    const expected: Array<[number, number, number]> = [
      [0, 13, 7],
      [9, 12, 7],
      [20, 11, 6],
      [37, 10, 6],
      [63, 9, 5],
      [105, 8, 5],
      [200, 7, 4],
    ];
    for (const [fcr, totalFrames, actionFrame] of expected) {
      const timing = d2CastTiming("sorceress", fcr);
      expect(timing.totalFrames).withContext(`${fcr}% FCR total frames`).toBe(totalFrames);
      expect(timing.actionFrame).withContext(`${fcr}% FCR action frame`).toBe(actionFrame);
    }
  });

  it("computes effective FCR with diminishing returns capped at 75", () => {
    expect(d2EffectiveFasterCastRate(0)).toBe(0);
    expect(d2EffectiveFasterCastRate(50)).toBe(35);
    expect(d2EffectiveFasterCastRate(105)).toBe(56);
    expect(d2EffectiveFasterCastRate(200)).toBe(75);
    expect(d2EffectiveFasterCastRate(400)).toBe(75);
  });

  it("derives the same Sorceress frames from the base cast formula", () => {
    expect(d2CastFramesFromBase(14, 0)).toBe(13);
    expect(d2CastFramesFromBase(14, 50)).toBe(10);
    expect(d2CastFramesFromBase(14, 105)).toBe(8);
    expect(d2CastFramesFromBase(14, 200)).toBe(7);
    // Lightning and Chain Lightning omit the trailing frame.
    expect(d2CastFramesFromBase(14, 105, 256, true)).toBe(d2CastFramesFromBase(14, 105) + 1);
  });

  it("applies gear IAS through the curve and skill IAS and WSM flat", () => {
    expect(d2EffectiveIncreasedAttackSpeed(0)).toBe(0);
    expect(d2EffectiveIncreasedAttackSpeed(40)).toBe(30);
    // Skill IAS bypasses diminishing returns, the WSM is subtracted after them,
    // and the total still cannot pass the engine's +75 cap.
    expect(d2EffectiveIncreasedAttackSpeed(20, 20)).toBe(37);
    expect(d2EffectiveIncreasedAttackSpeed(40, 20, -30)).toBe(75);
    // 100 + EIAS is clamped to the engine's 15..175 animation rate window.
    expect(d2EffectiveIncreasedAttackSpeed(1000)).toBe(75);
    expect(d2EffectiveIncreasedAttackSpeed(0, 0, 200)).toBe(-85);
  });

  it("turns IAS into whole attack frames", () => {
    // Paladin, one-handed swinging: 14 base frames, 13 at 0% IAS.
    expect(d2AttackFrames("paladin", "1HS", 0)).toBe(13);
    expect(d2AttackFrames("paladin", "1HS", 40)).toBe(10);
    // Assassin claws animate at 208, not 256.
    expect(d2AttackFrames("assassin", "CLAW", 0)).toBe(15);
    // A Phase Blade's -30 WSM is faster than a plain sword at the same IAS.
    expect(d2AttackFrames("paladin", "1HS", 0, 0, -30))
      .toBeLessThan(d2AttackFrames("paladin", "1HS", 0));
  });

  it("lays assassin traps on IAS time, not FCR time", () => {
    expect(d2TrapFrames(0)).toBe(14);
    expect(d2TrapFrames(40)).toBeLessThan(d2TrapFrames(0));
  });

  it("finds the next breakpoint above a stat", () => {
    expect(d2NextCastBreakpoint("sorceress", 0)).toEqual({ frames: 12, fasterCastPercent: 9 });
    expect(d2NextCastBreakpoint("sorceress", 105)).toEqual({ frames: 7, fasterCastPercent: 200 });
    expect(d2NextCastBreakpoint("sorceress", 200)).toBeNull();
    const nextIas = d2NextAttackBreakpoint("paladin", "1HS", 0);
    expect(nextIas).toBeTruthy();
    expect(d2AttackFrames("paladin", "1HS", nextIas!.increasedAttackSpeedPercent))
      .toBeLessThan(d2AttackFrames("paladin", "1HS", 0));
  });

  it("rolls Zeal back to frame 0 for every blow", () => {
    const frames = d2RollbackHitFrames(d2RollbackParams("Zeal", "1HS"), 5, 0);
    // 7 / 7 / 7 / 7 / 14 for a five-blow Zeal on a one-handed sword.
    expect(frames.startFrames).toBe(7);
    expect(frames.followupFrames).toBe(7);
    expect(frames.endFrames).toBe(14);
    expect(frames.totalFrames).toBe(42);
    expect(frames.hitFrames).toEqual([7, 14, 21, 28, 35]);
    // IAS shortens every sub-step but never below one frame.
    const quick = d2RollbackHitFrames(d2RollbackParams("Zeal", "1HS"), 5, 50);
    expect(quick.startFrames).toBeLessThan(frames.startFrames);
    expect(quick.followupFrames).toBeGreaterThanOrEqual(1);
  });

  it("rolls Strafe back to frame 3 for a bow and 5 for a crossbow", () => {
    const bow = d2RollbackHitFrames(d2RollbackParams("Strafe", "BOW"), 5, 0);
    // 6 / 3 / 3 / 3 / 10, and the follow-up is much faster than the opening shot.
    expect(bow.startFrames).toBe(6);
    expect(bow.followupFrames).toBe(3);
    expect(bow.endFrames).toBe(10);
    expect(bow.totalFrames).toBe(25);
    const crossbow = d2RollbackHitFrames(d2RollbackParams("Strafe", "XBW"), 5, 0);
    expect(crossbow.startFrames).toBe(9);
    expect(crossbow.followupFrames).toBe(4);
    expect(crossbow.endFrames).toBe(14);
  });

  it("stitches Jab's three thrusts into one sequence strip", () => {
    const jab = d2JabHitFrames(3, "1HT", 0);
    expect(jab.totalFrames).toBe(18);
    expect(jab.hitFrames).toEqual([6, 12, 18]);
    const spear = d2JabHitFrames(3, "2HT", 0);
    expect(spear.totalFrames).toBe(21);
    expect(spear.hitFrames).toEqual([7, 14, 21]);
  });

  it("blends D2R shapeshift speed so off-weapon IAS counts", () => {
    const base = {
      form: "werewolf" as const, attackClass: "druid" as const, weaponClass: "1HS" as const,
      weaponIasPercent: 0, offWeaponIasPercent: 0, ruleset: "D2R" as const,
    };
    // The wolf's 13-frame A1 blended against an 18-frame human swing.
    expect(d2ShapeshiftAnimRate(base)).toBe(184);
    expect(d2ShapeshiftFrames(base)).toBe(17);

    const gloves = { ...base, offWeaponIasPercent: 40 };
    expect(d2ShapeshiftFrames(gloves)).toBe(10);

    // Legacy's base speed comes from weapon IAS alone, so the same gloves buy
    // far fewer frames there.
    const legacy = { ...gloves, ruleset: "LEGACY" as const };
    expect(d2ShapeshiftAnimRate(legacy)).toBe(239);
    expect(d2ShapeshiftFrames(legacy)).toBe(13);
  });

  it("keeps the werebear's own A1 frames", () => {
    const bear = {
      form: "werebear" as const, attackClass: "druid" as const, weaponClass: "1HS" as const,
      weaponIasPercent: 0, offWeaponIasPercent: 0, ruleset: "D2R" as const,
    };
    expect(d2ShapeshiftFrames(bear)).toBe(17);
  });

  it("gives Whirlwind D2R's A1-based hit-check schedule", () => {
    const phaseBlade = { weaponClass: "1HS" as const, weaponIasPercent: 30, weaponSpeedModifier: -30 };
    const single = d2WhirlwindFpa([phaseBlade], 0, 0, 0, "D2R");
    expect(single.startupChecks).toEqual([4, 8]);
    expect(single.sustainedFpa).toBe(5);

    const dual = d2WhirlwindFpa([phaseBlade, phaseBlade], 0, 0, 0, "D2R");
    expect(dual.sustainedFpa).toBe(5);
    expect(dual.hitsPerCheck).toBe(2);
    expect(dual.sustainedHitsPerSecond).toBe(10);

    // Colossus Blade with 60 weapon IAS and 65 off-weapon IAS.
    const colossus = d2WhirlwindFpa([{ weaponClass: "2HS", weaponIasPercent: 60, weaponSpeedModifier: 5 }], 65, 0, 0, "D2R");
    expect(colossus.sustainedFpa).toBe(6);
  });

  it("reads Whirlwind's legacy step table and ignores everything else", () => {
    expect(d2LegacyWhirlwindFpa(34, 0, false)).toBe(4);
    expect(d2LegacyWhirlwindFpa(33, 0, false)).toBe(6);
    expect(d2LegacyWhirlwindFpa(26, 0, false)).toBe(8);
    expect(d2LegacyWhirlwindFpa(5, 0, false)).toBe(10);
    expect(d2LegacyWhirlwindFpa(-11, 0, false)).toBe(12);
    expect(d2LegacyWhirlwindFpa(-13, 0, false)).toBe(14);
    expect(d2LegacyWhirlwindFpa(59, 0, true)).toBe(4);
    expect(d2LegacyWhirlwindFpa(58, 0, true)).toBe(6);

    // Off-weapon IAS, skill IAS and slows do nothing in Legacy...
    const legacy = d2WhirlwindFpa([{ weaponClass: "1HS", weaponIasPercent: 34, weaponSpeedModifier: 0 }],
      100, 50, 50, "LEGACY");
    expect(legacy.sustainedFpa).toBe(4);
    // ...while D2R blends every source into the A1 frame.
    const modern = d2WhirlwindFpa([{ weaponClass: "1HS", weaponIasPercent: 0, weaponSpeedModifier: 0 }],
      40, 0, 0, "D2R");
    expect(modern.sustainedFpa).toBe(6);
  });

  it("reads hit recovery off each class's own breakpoint ladder", () => {
    expect(d2FhrFrames("amazon", 0)).toBe(11);
    expect(d2FhrFrames("amazon", 32)).toBe(7);
    expect(d2FhrFrames("amazon", 600)).toBe(3);
    expect(d2FhrFrames("assassin", 0)).toBe(9);
    expect(d2FhrFrames("assassin", 200)).toBe(3);
    expect(d2FhrFrames("barbarian", 0)).toBe(9);
    expect(d2FhrFrames("druidHuman1h", 0)).toBe(13);
    expect(d2FhrFrames("druidHuman1h", 456)).toBe(3);
    expect(d2FhrFrames("druidHuman2h", 0)).toBe(12);
    expect(d2FhrFrames("druidWerewolf", 0)).toBe(8);
    expect(d2FhrFrames("druidWerewolf", 86)).toBe(4);
    expect(d2FhrFrames("druidWerebear", 0)).toBe(12);
    expect(d2FhrFrames("necromancerHuman", 0)).toBe(12);
    expect(d2FhrFrames("necromancerVampire", 0)).toBe(15);
    expect(d2FhrFrames("paladin1hs", 0)).toBe(9);
    expect(d2FhrFrames("paladinOther", 0)).toBe(12);
    expect(d2FhrFrames("sorceress", 0)).toBe(15);
    expect(d2FhrFrames("sorceress", 5)).toBe(14);
    expect(d2FhrFrames("sorceress", 280)).toBe(5);
  });

  it("reads block recovery off the FBR tables, Holy Shield included", () => {
    expect(d2FbrFrames("amazon1h", 0)).toBe(5);
    expect(d2FbrFrames("amazon1h", 86)).toBe(2);
    expect(d2FbrFrames("amazon1h", 600)).toBe(1);
    // A two-handed swing weapon ruins an Amazon's block animation.
    expect(d2FbrFrames("amazon2h", 0)).toBe(13);
    expect(d2FbrFrames("amazon2h", 20)).toBe(12);
    expect(d2FbrFrames("amazon2h", 480)).toBe(5);
    expect(d2FbrFrames("assassin", 0)).toBe(5);
    expect(d2FbrFrames("barbarian", 0)).toBe(7);
    expect(d2FbrFrames("barbarian", 9)).toBe(6);
    expect(d2FbrFrames("druidHuman", 0)).toBe(11);
    expect(d2FbrFrames("druidWerewolf", 0)).toBe(9);
    expect(d2FbrFrames("druidWerebear", 5)).toBe(11);
    expect(d2FbrFrames("necromancerVampire", 15)).toBe(11);
    expect(d2FbrFrames("paladin", 0)).toBe(5);
    // Holy Shield's +50 effective FBR is the classic two-frame block.
    expect(d2FbrFrames("paladin", 0, true)).toBe(2);
    expect(d2FbrFrames("paladin", 86, true)).toBe(1);
    expect(d2FbrFrames("paladin", 50, true)).toBe(2);
    expect(d2FbrFrames("sorceress", 0)).toBe(9);
    expect(d2FbrFrames("sorceress", 200)).toBe(3);
  });

  it("rolls Fury on the shapeshift rate", () => {
    const input = {
      form: "werewolf" as const, attackClass: "druid" as const, weaponClass: "1HS" as const,
      weaponIasPercent: 0, offWeaponIasPercent: 0, ruleset: "D2R" as const,
    };
    const fury = d2ShapeshiftRollback(input, 5);
    // 10 / 10 / 10 / 10 / 17 at the wolf's unhurried 184 rate.
    expect(fury.startFrames).toBe(10);
    expect(fury.followupFrames).toBe(10);
    expect(fury.endFrames).toBe(17);
    expect(fury.hitFrames).toHaveSize(5);
  });

  it("uses the werewolf's A1 frames for Fury's rollback", () => {
    const fury = d2RollbackHitFrames(d2RollbackParams("Fury", "1HS"), 5, 0);
    expect(fury.startFrames).toBe(7);
    expect(fury.followupFrames).toBe(7);
    expect(fury.totalFrames).toBe(fury.startFrames + fury.followupFrames * 3 + fury.endFrames);
    expect(fury.hitFrames).toHaveSize(5);
  });

  it("steps a class and skill to its next breakpoint", () => {
    expect(getNextBreakpoint(105, "sorceress", "Lightning", { mode: "cast" }))
      .toEqual({ stat: 117, frames: 12 });
    expect(getNextBreakpoint(105, "sorceress", "Fire Bolt", { mode: "cast" }))
      .toEqual({ stat: 200, frames: 7 });
    expect(getNextBreakpoint(105, "druid", "Werewolf", { mode: "cast", form: "werewolf" }))
      .toEqual({ stat: 157, frames: 9 });
    const attack = getNextBreakpoint(0, "paladin", "Zeal", { weaponClass: "1HS" });
    expect(attack).toBeTruthy();
    expect(attack!.stat).toBeGreaterThan(0);
  });

  it("groups weapon bases into the animation families", () => {
    expect(d2WeaponClass("Sword")).toBe("1HS");
    expect(d2WeaponClass("Sword", true)).toBe("2HS");
    expect(d2WeaponClass("Mace", true)).toBe("STF");
    expect(d2WeaponClass("Dagger")).toBe("1HT");
    expect(d2WeaponClass("Spear")).toBe("2HT");
    expect(d2WeaponClass("Staff")).toBe("STF");
    expect(d2WeaponClass("Bow")).toBe("BOW");
    expect(d2WeaponClass("Crossbow")).toBe("XBW");
    expect(d2WeaponClass("Claw")).toBe("CLAW");
    expect(d2WeaponClass("Wand")).toBe("1HS");
    expect(d2WeaponClass(undefined)).toBe("HTH");
    expect(d2WeaponSpeedModifier("Phase Blade", "1HS")).toBe(-30);
    expect(d2WeaponSpeedModifier("Plain Sword", "1HS")).toBe(0);
    expect(d2WeaponSpeedModifier("Some Bow", "BOW")).toBe(-10);
  });

  it("converts frames to seconds at 25 FPS", () => {
    expect(d2FramesToSeconds(13)).toBeCloseTo(0.52, 5);
    expect(d2FramesToSeconds(8)).toBeCloseTo(0.32, 5);
  });
});
