/**
 * The damage numbers an item's own tooltip prints.
 *
 * D2R's weapon line counts only what sits on the weapon: its base range, an
 * ethereal roll, the % Enhanced Damage rolled on the weapon, +% Enhanced
 * Maximum Damage, and then flat +Minimum and +Maximum Damage. Off-weapon gear,
 * charms, auras, Strength and Dexterity, elemental damage and the "Damage +X"
 * stat are all left out - they land on the blow, not on the line.
 */
import { D2_SMITE_DAMAGE } from "./d2-smite-damage.generated";

export interface D2LocalDamageInput {
  /** The base's own range, before any roll on this item. */
  baseMin: number;
  baseMax: number;
  /** An ethereal base: half again its damage, each end floored. */
  ethereal?: boolean;
  /** On-weapon % Enhanced Damage, ethereal excluded. */
  enhancedDamagePercent?: number;
  /** On-weapon +% Enhanced Maximum Damage. */
  enhancedMaxDamagePercent?: number;
  /** Flat +Minimum Damage on the weapon and in its sockets. */
  plusMinDamage?: number;
  /** Flat +Maximum Damage on the weapon and in its sockets. */
  plusMaxDamage?: number;
  /** A bow or a crossbow: its line shows one number when min meets max. */
  ranged?: boolean;
}

export interface D2LocalDamage {
  min: number;
  max: number;
  /** A local modifier lifted the numbers, so the line prints in blue. */
  boosted: boolean;
}

/** The weapon's own damage, in the order the engine applies it. */
export function localWeaponDamage(input: D2LocalDamageInput): D2LocalDamage {
  const localED = Math.max(0, input.enhancedDamagePercent ?? 0);
  const localMaxED = Math.max(0, input.enhancedMaxDamagePercent ?? 0);
  const flatMin = Math.max(0, Math.floor(input.plusMinDamage ?? 0));
  const flatMax = Math.max(0, Math.floor(input.plusMaxDamage ?? 0));
  let min = Math.max(0, Math.floor(input.baseMin));
  let max = Math.max(0, Math.floor(input.baseMax));
  // Ethereal: half again the base, each end floored on its own.
  if (input.ethereal) {
    min = Math.floor(min * 1.5);
    max = Math.floor(max * 1.5);
  }
  // On-weapon enhanced damage lifts both ends.
  if (localED > 0) {
    min = Math.floor(min * (1 + localED / 100));
    max = Math.floor(max * (1 + localED / 100));
  }
  // On-weapon enhanced maximum damage lifts the top end alone.
  if (localMaxED > 0) max = Math.floor(max * (1 + localMaxED / 100));
  // Flat damage is added after every percentage.
  min += flatMin;
  max += flatMax;
  // The engine never prints a range that runs backwards: a melee weapon keeps
  // one point of spread, a bow or crossbow shows the single number.
  if (min >= max) max = input.ranged ? min : min + 1;
  return {
    min,
    max,
    boosted: localED > 0 || localMaxED > 0 || flatMin > 0 || flatMax > 0,
  };
}

/**
 * A shield base's Smite range, or null for a base the table does not name.
 *
 * The numbers are armor.txt's own mindam/maxdam - the columns a shield shares
 * with a weapon and a pair of boots. A shield's defence, its ethereal roll and
 * its % Enhanced Damage never touch them. The table comes from
 * tools/import_d2_smite_damage.py, so it cannot drift from the master data.
 */
export function smiteDamageForBase(name: string | null | undefined): readonly [number, number] | null {
  if (!name) return null;
  const base = name.trim().toLowerCase();
  for (const [baseName, min, max] of D2_SMITE_DAMAGE) {
    if (base.includes(baseName)) return [min, max];
  }
  return null;
}
