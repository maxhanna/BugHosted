/**
 * Diablo II Open Wounds damage.
 *
 * Open Wounds drains life for 8 seconds (200 frames at 25 FPS). The drain is
 * set by the attacker's level, not by the weapon or the hit's damage, and no
 * resistance reduces it. The first frame deals no damage, so 199 frames drain
 * life. Champions, uniques and bosses take half.
 */
export const D2_OPEN_WOUNDS_DURATION_SECONDS = 8;
export const D2_OPEN_WOUNDS_FRAMES_PER_SECOND = 25;
export const D2_OPEN_WOUNDS_DAMAGING_FRAMES = 199;

const OPEN_WOUNDS_BITS_PER_POINT = 256;

export interface D2OpenWoundsDamage {
  /** Life drained per frame, in 1/256ths of a point. */
  bitsPerFrame: number;
  /** Life drained per frame, in points. */
  perFrame: number;
  /** Life drained per second, in points. */
  perSecond: number;
  /** Total life drained over a full duration, in points. */
  total: number;
  durationSeconds: number;
}

/** Raw life drain per frame in 1/256ths before the target modifier. */
export function openWoundsRawBitsPerFrame(attackerLevel: number): number {
  const level = Math.max(1, Math.floor(Number.isFinite(attackerLevel) ? attackerLevel : 1));
  if (level <= 15) return 9 * level + 31;
  if (level <= 30) return 18 * level - 104;
  if (level <= 45) return 27 * level - 374;
  if (level <= 60) return 36 * level - 779;
  return 45 * level - 1319;
}

/** Life drain per frame in 1/256ths after the target modifier (0.5 for bosses). */
export function openWoundsBitsPerFrame(attackerLevel: number, targetModifier = 1): number {
  const modifier = Math.max(0, Number.isFinite(targetModifier) ? targetModifier : 1);
  return Math.max(0, Math.floor(openWoundsRawBitsPerFrame(attackerLevel) * modifier));
}

/** Open Wounds damage for an attacker level and target modifier. */
export function openWoundsDamage(attackerLevel: number, targetModifier = 1): D2OpenWoundsDamage {
  const bitsPerFrame = openWoundsBitsPerFrame(attackerLevel, targetModifier);
  const perFrame = bitsPerFrame / OPEN_WOUNDS_BITS_PER_POINT;
  return {
    bitsPerFrame,
    perFrame,
    perSecond: perFrame * D2_OPEN_WOUNDS_FRAMES_PER_SECOND,
    total: perFrame * D2_OPEN_WOUNDS_DAMAGING_FRAMES,
    durationSeconds: D2_OPEN_WOUNDS_DURATION_SECONDS,
  };
}
