/**
 * Diablo II's basic attack damage: the two ends of the range, minimum and
 * maximum, are worked out separately, and physical damage is kept apart from
 * the non-physical damage (elemental, magic, poison) all the way to the target.
 *
 * The physical formula is the game's own:
 *
 *   ((weapon base x on-weapon %ED) + flat damage) x (1 + off-weapon %ED)
 *
 * - On-weapon %ED lifts the weapon's own base (after the ethereal roll) and
 *   the on-weapon +% maximum damage. Flat damage is added after it, so it is
 *   never lifted by the weapon's own %ED.
 * - Off-weapon %ED sums everything else that lifts physical damage: Strength
 *   or Dexterity, skills, auras, off-weapon gear and the target's own Demon or
 *   Undead share. It multiplies the physical damage alone.
 * - Non-physical damage is added on top of the blow and is never multiplied by
 *   any physical %ED. Each kind has its own resistance on the target.
 * - Every end is rounded down to a whole number.
 */
import type { D2LocalDamageInput } from "./d2-item-damage";
import { localWeaponDamage } from "./d2-item-damage";

/** The non-physical kinds a weapon blow can carry. */
export type D2AttackElement = "fire" | "cold" | "lightning" | "poison" | "magic";

/** Every non-physical kind, in a fixed order. */
export const D2_ATTACK_ELEMENTS: readonly D2AttackElement[] =
  ["fire", "cold", "lightning", "poison", "magic"];

/** A damage range: its lowest and highest whole number. */
export interface D2DamageRange {
  min: number;
  max: number;
}

export interface D2BasicAttackDamageInput {
  /** Each swinging hand's weapon, with only what sits on the weapon itself. */
  hands: readonly D2LocalDamageInput[];
  /**
   * Flat damage added after on-weapon %ED and before off-weapon %ED: the
   * attack's own damage, flat damage from gear, and "+X damage per level".
   */
  flatMin?: number;
  flatMax?: number;
  /** Off-weapon %ED: gear, Strength or Dexterity, skills and auras. */
  offWeaponEnhancedPercent?: number;
  /** +% Damage to Demons or Undead against the target at hand: physical only. */
  enemyTypePercent?: number;
  /** Non-physical damage from gear; no physical %ED ever touches it. */
  elemental?: Partial<Record<D2AttackElement, number>>;
}

export interface D2BasicAttackDamage {
  physical: D2DamageRange;
  elemental: Record<D2AttackElement, number>;
}

/**
 * One basic attack's damage: the physical range, each end floored on its own,
 * and the non-physical parts that ride on top of it.
 */
export function basicAttackDamage(input: D2BasicAttackDamageInput): D2BasicAttackDamage {
  let min = 0;
  let max = 0;
  for (const hand of input.hands ?? []) {
    const local = localWeaponDamage(hand);
    min += local.min;
    max += local.max;
  }
  min += Math.max(0, input.flatMin ?? 0);
  max += Math.max(0, input.flatMax ?? 0);
  // Off-weapon %ED and the Demon/Undead share both lift the physical range
  // alone, and each end is floored after they are applied.
  const offWeapon = Math.max(0, input.offWeaponEnhancedPercent ?? 0)
    + Math.max(0, input.enemyTypePercent ?? 0);
  const multiplier = 1 + offWeapon / 100;
  const preserveFraction = (input.hands?.length ?? 0) === 0 && multiplier === 1;
  const physical: D2DamageRange = {
    min: preserveFraction ? Math.max(0, min) : Math.floor(min * multiplier),
    max: preserveFraction ? Math.max(0, max) : Math.floor(max * multiplier),
  };
  // The range never runs backwards.
  if (physical.max < physical.min) physical.max = physical.min;
  const elemental = {} as Record<D2AttackElement, number>;
  for (const element of D2_ATTACK_ELEMENTS) {
    elemental[element] = Math.max(0, Math.floor(input.elemental?.[element] ?? 0));
  }
  return { physical, elemental };
}

/**
 * One physical hit rolled between the range's two ends, both whole numbers and
 * both included in the roll. A flat range always lands on its one number.
 */
export function rollDamageRange(range: D2DamageRange, roll: number = Math.random()): number {
  if (range.max === range.min) return Math.max(0, range.min);
  const min = Math.max(0, Math.floor(range.min));
  const max = Math.max(min, Math.floor(range.max));
  if (max === min) return min;
  // The roll runs from 0 up to but not past 1, so the top end needs its own
  // slot: floor(roll x (max - min + 1)) lands on every whole number alike.
  return min + Math.min(max - min, Math.floor(Math.max(0, roll) * (max - min + 1)));
}
