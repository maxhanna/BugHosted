import { D2CastTiming, d2CastTiming } from "./d2-action-speed";

/** Shock Wave rules from skills.txt / missiles.txt and D2R 2.4+. */
export const SHOCK_WAVE_MANA_COST = 7;
export const SHOCK_WAVE_MISSILE_COUNT = 5;
export const SHOCK_WAVE_MISSILE_SIZE = 1;
export const SHOCK_WAVE_RANGE_YARDS = 8 + 2 / 3;
export const SHOCK_WAVE_PIXELS_PER_YARD = 20;
export const SHOCK_WAVE_RANGE = SHOCK_WAVE_RANGE_YARDS * SHOCK_WAVE_PIXELS_PER_YARD;
export const SHOCK_WAVE_NEXT_DELAY_FRAMES = 4;
export const SHOCK_WAVE_NEXT_DELAY_SECONDS = SHOCK_WAVE_NEXT_DELAY_FRAMES / 25;
export const SHOCK_WAVE_STUN_CAP_SECONDS = 10;
export const SHOCK_WAVE_STUN_CAP_FRAMES = SHOCK_WAVE_STUN_CAP_SECONDS * 25;
export const SHOCK_WAVE_MAUL_SYNERGY_PER_HARD_POINT = 0.1;
export const SHOCK_WAVE_STUN_CHANCE_ELITE = 0.1;
export const SHOCK_WAVE_MANA_COST_AT_ALL_RANKS = true;

/** Close clicks fan wide; max-range clicks tighten into a narrow corridor. */
export const SHOCK_WAVE_MAX_HALF_ANGLE_RADIANS = 0.62;
export const SHOCK_WAVE_MIN_HALF_ANGLE_RADIANS = 0.09;

/** Base damage at slvl 1 is 10-20; slvl 20 is 99-109. */
export function shockWaveBaseDamageRange(rank: number): readonly [number, number] {
  const level = Math.max(1, Math.floor(rank));
  if (level <= 20) {
    const min = 10 + (level - 1) * (89 / 19);
    return [min, min + 10];
  }
  const extra = (level - 20) * 5;
  return [99 + extra, 109 + extra];
}

/** Physical damage after the Patch 2.4+ Maul synergy, which uses hard points only. */
export function shockWaveDamageRange(rank: number, hardMaulRank: number): readonly [number, number] {
  const [min, max] = shockWaveBaseDamageRange(rank);
  const multiplier = 1 + Math.max(0, Math.floor(hardMaulRank)) * SHOCK_WAVE_MAUL_SYNERGY_PER_HARD_POINT;
  return [min * multiplier, max * multiplier];
}

/** The number shown in the skill tooltip: 1 + 0.6 seconds per slvl. */
export function shockWaveDisplayedStunSeconds(rank: number): number {
  return 1 + 0.6 * Math.max(1, Math.floor(rank));
}

/** The duration actually applied to monsters, clamped to 250 ticks (10 seconds). */
export function shockWaveAppliedStunSeconds(rank: number): number {
  return Math.min(SHOCK_WAVE_STUN_CAP_SECONDS, shockWaveDisplayedStunSeconds(rank));
}

/** Act bosses are immune; elites have a 10% chance; normal monsters always stun. */
export function shockWaveStunChance(isActBoss: boolean, isElite: boolean): number {
  if (isActBoss) return 0;
  return isElite ? SHOCK_WAVE_STUN_CHANCE_ELITE : 1;
}

export function shockWaveFanHalfAngle(distance: number): number {
  const t = Math.max(0, Math.min(1, distance / SHOCK_WAVE_RANGE));
  return SHOCK_WAVE_MAX_HALF_ANGLE_RADIANS
    + (SHOCK_WAVE_MIN_HALF_ANGLE_RADIANS - SHOCK_WAVE_MAX_HALF_ANGLE_RADIANS) * t;
}

/** Five headings around the cursor heading, from one outer tine to the other. */
export function shockWaveFanAngles(headingRadians: number, cursorDistance: number): number[] {
  const halfAngle = shockWaveFanHalfAngle(cursorDistance);
  const angles: number[] = [];
  for (let index = 0; index < SHOCK_WAVE_MISSILE_COUNT; index += 1) {
    const t = index / (SHOCK_WAVE_MISSILE_COUNT - 1) - 0.5;
    angles.push(headingRadians + t * 2 * halfAngle);
  }
  return angles;
}

/**
 * Werebear SC cast timing on the 25-FPS clock.
 * Total frames use the engine formula; the action frame is floor(total / 2) + 1,
 * which gives 9 at 0% FCR down to 5 at 163% FCR.
 */
export function shockWaveCastTiming(fasterCastPercent: number): D2CastTiming {
  const timing = d2CastTiming("druidWerebear", fasterCastPercent);
  return {
    ...timing,
    actionFrame: Math.min(timing.totalFrames, Math.floor(timing.totalFrames / 2) + 1),
  };
}
