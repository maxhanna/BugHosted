/**
 * Rabies contagion rules. The Poison state and the Infection/Contagion state
 * are separate: a bite applies both, and each living infected host emits one
 * invisible piercing missile along a random horizontal ray at the cadence below.
 */

/** Base infection and poison length in frames at 25 FPS: 90 + 10 * slvl. */
export const RABIES_DURATION_BASE_FRAMES = 90;
export const RABIES_DURATION_FRAMES_PER_SKILL_LEVEL = 10;
export const RABIES_FRAMES_PER_SECOND = 25;
/** One missile every 4 frames (0.16 seconds). */
export const RABIES_EMISSION_INTERVAL_FRAMES = 4;
export const RABIES_EMISSION_INTERVAL_SECONDS = RABIES_EMISSION_INTERVAL_FRAMES / RABIES_FRAMES_PER_SECOND;

/**
 * Single configurable spread radius in yards.
 * Amazon Basin Wiki: about 3 1/3 yards. Frame-by-frame testing: about 4.3 yards.
 * Change this one constant to select the tested radius.
 */
export const RABIES_SPREAD_RADIUS_YARDS = 10 / 3;
export const RABIES_SPREAD_RADIUS_YARDS_BASIN_WIKI = 10 / 3;
export const RABIES_SPREAD_RADIUS_YARDS_FRAME_TESTED = 4.3;
/** Matches the arena's existing world scale (20 world pixels per yard). */
export const RABIES_WORLD_PIXELS_PER_YARD = 20;
export const RABIES_SPREAD_RADIUS_PIXELS = RABIES_SPREAD_RADIUS_YARDS * RABIES_WORLD_PIXELS_PER_YARD;

/**
 * Explicit lethal-bite decision: a bite that brings the primary target to
 * life <= 0 aborts emission. The dying host does not fire a death-frame pulse.
 */
export const RABIES_EMISSION_ON_LETHAL_BITE = false;

/** Hostile-player damage is scaled to 17% before PvP life rules apply. */
export const RABIES_PVP_DAMAGE_MULTIPLIER = 0.17;

export function rabiesDurationFrames(skillLevel: number): number {
  return RABIES_DURATION_BASE_FRAMES + RABIES_DURATION_FRAMES_PER_SKILL_LEVEL * Math.max(1, skillLevel);
}

export function rabiesBaseDurationSeconds(skillLevel: number): number {
  return rabiesDurationFrames(skillLevel) / RABIES_FRAMES_PER_SECOND;
}

export function rabiesPoisonSkillDamageMultiplier(percent: number): number {
  return 1 + Math.max(0, percent) / 100;
}

/**
 * Poison resistance and PLR scale duration. Negative resistance extends it.
 * Immunity (>= 100) still leaves the infection carrier alive and emitting, so
 * duration falls back to the PLR-only factor.
 */
export function rabiesEffectiveDurationSeconds(
  baseSeconds: number,
  poisonResistPercent = 0,
  poisonLengthReductionPercent = 0,
): number {
  const resist = Math.max(-100, Math.min(100, poisonResistPercent));
  const resistFactor = resist >= 100 ? 1 : 1 - resist / 100;
  const plrFactor = 1 - Math.max(0, Math.min(100, poisonLengthReductionPercent)) / 100;
  return Math.max(0, baseSeconds * resistFactor * plrFactor);
}

export interface RabiesRayTarget {
  x: number;
  y: number;
  r: number;
}

/** True when a ground ray from the emitter intersects a target circle. */
export function rabiesRayHitsCircle(
  originX: number,
  originY: number,
  directionX: number,
  directionY: number,
  length: number,
  target: RabiesRayTarget,
  padding = 0,
): boolean {
  const radius = Math.max(0, target.r) + padding;
  const relativeX = target.x - originX;
  const relativeY = target.y - originY;
  const along = relativeX * directionX + relativeY * directionY;
  if (along < 0 || along > length + radius) return false;
  const clamped = Math.max(0, Math.min(length, along));
  const closestX = originX + directionX * clamped;
  const closestY = originY + directionY * clamped;
  return Math.hypot(target.x - closestX, target.y - closestY) <= radius;
}

export function rabiesSpreadRay(originX: number, originY: number, random = Math.random): {
  originX: number;
  originY: number;
  directionX: number;
  directionY: number;
  length: number;
} {
  const angle = random() * Math.PI * 2;
  return {
    originX,
    originY,
    directionX: Math.cos(angle),
    directionY: Math.sin(angle),
    length: RABIES_SPREAD_RADIUS_PIXELS,
  };
}

export function rabiesPvpPacketDamage(rawDamage: number): number {
  return Math.max(0, rawDamage) * RABIES_PVP_DAMAGE_MULTIPLIER;
}
