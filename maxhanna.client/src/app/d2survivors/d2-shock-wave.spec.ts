import {
  SHOCK_WAVE_MISSILE_COUNT,
  SHOCK_WAVE_NEXT_DELAY_FRAMES,
  SHOCK_WAVE_RANGE_YARDS,
  SHOCK_WAVE_STUN_CAP_FRAMES,
  SHOCK_WAVE_STUN_CAP_SECONDS,
  shockWaveAppliedStunSeconds,
  shockWaveBaseDamageRange,
  shockWaveCastTiming,
  shockWaveDamageRange,
  shockWaveDisplayedStunSeconds,
  shockWaveFanAngles,
  shockWaveFanHalfAngle,
  shockWaveStunChance,
} from "./d2-shock-wave";

describe("Shock Wave rules", () => {
  it("matches the Werebear SC FCR total-frame and action-frame table", () => {
    const fcr = [0, 7, 15, 26, 40, 63, 99, 163];
    const totalFrames = [16, 15, 14, 13, 12, 11, 10, 9];
    const actionFrames = [9, 8, 8, 7, 7, 6, 6, 5];
    fcr.forEach((percent, index) => {
      const timing = shockWaveCastTiming(percent);
      expect(timing.totalFrames).withContext(`total frames at ${percent}% FCR`).toBe(totalFrames[index]);
      expect(timing.actionFrame).withContext(`action frame at ${percent}% FCR`).toBe(actionFrames[index]);
    });
  });

  it("scales base physical damage from 10-20 at slvl 1 to 99-109 at slvl 20", () => {
    expect(shockWaveBaseDamageRange(1)).toEqual([10, 20]);
    const level20 = shockWaveBaseDamageRange(20);
    expect(level20[0]).toBeCloseTo(99, 6);
    expect(level20[1]).toBeCloseTo(109, 6);
  });

  it("adds +10% physical damage per hard Maul point without weapon damage", () => {
    expect(shockWaveDamageRange(20, 0)).toEqual(shockWaveBaseDamageRange(20));
    const withMaul = shockWaveDamageRange(20, 10);
    expect(withMaul[0]).toBeCloseTo(198, 6);
    expect(withMaul[1]).toBeCloseTo(218, 6);
  });

  it("reports 1 + 0.6 seconds per level but clamps applied stun to 10 seconds", () => {
    expect(shockWaveDisplayedStunSeconds(1)).toBeCloseTo(1.6, 6);
    expect(shockWaveDisplayedStunSeconds(20)).toBeCloseTo(13, 6);
    expect(shockWaveAppliedStunSeconds(1)).toBeCloseTo(1.6, 6);
    expect(shockWaveAppliedStunSeconds(15)).toBe(SHOCK_WAVE_STUN_CAP_SECONDS);
    expect(shockWaveAppliedStunSeconds(20)).toBe(10);
    expect(SHOCK_WAVE_STUN_CAP_FRAMES).toBe(250);
  });

  it("uses 100% / 10% / 0% stun chance for normal monsters, elites and Act Bosses", () => {
    expect(shockWaveStunChance(false, false)).toBe(1);
    expect(shockWaveStunChance(false, true)).toBe(0.1);
    expect(shockWaveStunChance(true, true)).toBe(0);
    expect(shockWaveStunChance(true, false)).toBe(0);
  });

  it("fans five missiles wider for close clicks than for max-range clicks", () => {
    expect(SHOCK_WAVE_MISSILE_COUNT).toBe(5);
    expect(SHOCK_WAVE_NEXT_DELAY_FRAMES).toBe(4);
    expect(SHOCK_WAVE_RANGE_YARDS).toBeCloseTo(8 + 2 / 3, 6);
    const close = shockWaveFanAngles(0, 0);
    const far = shockWaveFanAngles(0, 100000);
    expect(close.length).toBe(5);
    expect(far.length).toBe(5);
    const closeSpread = close[4] - close[0];
    const farSpread = far[4] - far[0];
    expect(closeSpread).toBeGreaterThan(farSpread * 4);
    expect(farSpread).toBeGreaterThan(0);
    expect(shockWaveFanHalfAngle(0)).toBeGreaterThan(shockWaveFanHalfAngle(100000));
  });
});
