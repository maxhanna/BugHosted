/**
 * The damage numbers an item's own tooltip prints.
 *
 * D2R's weapon line counts only what sits on the weapon: its base range, an
 * ethereal roll, the % Enhanced Damage rolled on the weapon, +% Enhanced
 * Maximum Damage, and then flat +Minimum and +Maximum Damage. Off-weapon gear,
 * charms, auras, Strength and Dexterity, elemental damage and the "Damage +X"
 * stat are all left out - they land on the blow, not on the line.
 */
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
 * Smite damage of each shield base, from armor.txt's own mindam/maxdam: the
 * columns a shield shares with a weapon and a pair of boots. A shield's
 * defence, its ethereal roll and its % Enhanced Damage never touch it.
 *
 * Longest name first, so "Sacred Targe" never answers for a plain "Targe".
 */
const SMITE_DAMAGE_BY_SHIELD_BASE: ReadonlyArray<readonly [string, number, number]> = [
  // Auric shields: the Paladin's own.
  ["sacred rondache", 35, 58],
  ["sacred targe", 22, 70],
  ["akaran rondache", 15, 20],
  ["akaran targe", 12, 16],
  ["protector shield", 18, 24],
  ["heraldic shield", 3, 9],
  ["zakarum shield", 46, 46],
  ["vortex shield", 5, 87],
  ["kurast shield", 10, 82],
  ["gilded shield", 20, 28],
  ["crown shield", 4, 12],
  ["aerin shield", 4, 10],
  ["royal shield", 24, 32],
  ["rondache", 2, 8],
  ["targe", 2, 6],
  // Every other shield.
  ["ancient shield", 12, 16],
  ["barbed shield", 18, 35],
  ["blade barrier", 26, 40],
  ["dragon shield", 15, 24],
  ["gothic shield", 2, 6],
  ["grim shield", 14, 20],
  ["large shield", 2, 4],
  ["round shield", 7, 14],
  ["small shield", 2, 3],
  ["spiked shield", 5, 9],
  ["tower shield", 1, 5],
  ["bone shield", 3, 6],
  ["kite shield", 2, 5],
  ["troll nest", 24, 38],
  ["buckler", 1, 3],
  ["defender", 8, 12],
  ["hyperion", 14, 32],
  ["monarch", 12, 34],
  ["pavise", 10, 17],
  ["scutum", 11, 15],
  ["heater", 16, 30],
  ["aegis", 18, 28],
  ["luna", 17, 29],
  ["ward", 11, 35],
];

/** A shield base's Smite range, or null for a base the table does not name. */
export function smiteDamageForBase(name: string | null | undefined): readonly [number, number] | null {
  if (!name) return null;
  const base = name.trim().toLowerCase();
  for (const [baseName, min, max] of SMITE_DAMAGE_BY_SHIELD_BASE) {
    if (base.includes(baseName)) return [min, max];
  }
  return null;
}
