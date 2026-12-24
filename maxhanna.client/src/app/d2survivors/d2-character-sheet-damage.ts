/**
 * Diablo II: Resurrected character-sheet damage pipeline.
 *
 * The sheet shows one range for each attack slot. Weapon attacks start from the
 * equipped weapon's tooltip range, while pure spells skip every weapon step.
 * The numbers never include Deadly Strike, Critical Strike, Crushing Blow, Open
 * Wounds or enemy resistances.
 */
export type D2SheetElement = "fire" | "cold" | "lightning" | "poison" | "magic";
export type D2SheetDamageType = "physical" | D2SheetElement;

export interface D2SheetRange {
  min: number;
  max: number;
}

export interface D2SheetPoisonSource {
  /** Total poison damage printed by the source. */
  total: number;
  /** Duration of the source in seconds. Sources without one use 1s. */
  seconds?: number;
}

export interface D2SkillDamageRangeState {
  baseMin?: number;
  baseMax?: number;
  min?: number;
  max?: number;
  base?: D2SheetRange | null;
  synergyBonusPct?: number;
  synergyMultiplier?: number;
  synergyPct?: number;
  masteryBonusPct?: number;
  masteryPercent?: number;
  gearElementalSkillDamagePct?: number;
  gearElementalSkillDamagePercent?: number;
  energySpellDamagePct?: number;
  energyPercent?: number;
  skills?: Record<string, D2SkillDamageRangeState>;
  skillDamage?: Record<string, D2SkillDamageRangeState>;
  [skillId: string]: unknown;
}

export interface D2SkillDamageRangeResult {
  min: number;
  max: number;
  isModified: boolean;
}

export interface D2CharacterSheetDamageInput {
  /** Final tooltip range of the equipped weapon (unarmed is 1-2). */
  weaponBase?: D2SheetRange | null;
  /** Flat +Min / +Max physical damage from charms and non-weapon armor. */
  offWeaponFlatMin?: number;
  offWeaponFlatMax?: number;
  /** D2's "Damage +X" stat (Grief). Added after %ED when the lying screen is off. */
  flatDamageMin?: number;
  flatDamageMax?: number;
  /** Attribute scaling + non-weapon gear %ED + skill %ED + active aura %ED. */
  offWeaponEnhancedPercent?: number;
  /**
   * Percentage of physical damage converted to an element. Each key is applied
   * to the physical range; a total of 100 removes all physical damage.
   */
  conversion?: Partial<Record<D2SheetElement, number>>;
  /** Flat elemental and magic damage before mastery/gear skill damage. */
  elemental?: Partial<Record<Exclude<D2SheetElement, "poison">, D2SheetRange>>;
  /** Passive skill mastery percent for each element. */
  masteryPercent?: Partial<Record<D2SheetElement, number>>;
  /** +% to a school of spell/elemental damage from gear and charms. */
  gearElementalSkillDamagePercent?: Partial<Record<D2SheetElement, number>>;
  /** Poison sources; rates are summed and multiplied by averaged duration. */
  poisonSources?: readonly D2SheetPoisonSource[];
  /** Only used by pure spell slots: base range before synergy/mastery/gear. */
  spellBase?: D2SheetRange | null;
  /** School of the pure spell when its base is given separately. */
  spellElement?: Exclude<D2SheetElement, "poison">;
  /** Synergy multiplier, e.g. 1.16 for +16%. */
  synergyMultiplier?: number;
  /** True when the skill is a pure spell and skips weapon calculations. */
  pureSpell?: boolean;
  /** D2R character screen omits flat +Damage such as Grief while true. */
  authenticLyingCharacterScreen?: boolean;
  /** True while Weaken, Decrepify or another damage-reducing curse is active. */
  damageReducedByCurse?: boolean;
}

export interface D2CharacterSheetDamageResult {
  min: number;
  max: number;
  text: string;
  color: "#B83838" | "#4850B8" | "#FFFFFF";
  damagedByCurse: boolean;
  hasElementalDamage: boolean;
  physical: D2SheetRange;
  fire: D2SheetRange;
  cold: D2SheetRange;
  lightning: D2SheetRange;
  poison: D2SheetRange;
  magic: D2SheetRange;
}

export const D2_SHEET_CURSE_COLOR = "#B83838";
export const D2_SHEET_ELEMENTAL_COLOR = "#4850B8";
export const D2_SHEET_PHYSICAL_COLOR = "#FFFFFF";

const D2_SHEET_FRAMES_PER_SECOND = 25;

function clean(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, value as number) : 0;
}

function firstFinite(...values: unknown[]): number {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return 0;
}

function resolveSkillDamageState(
  state: D2SkillDamageRangeState | null | undefined,
  skillId?: string,
): D2SkillDamageRangeState {
  if (!state || typeof state !== "object") return {};
  if (skillId) {
    const nested = state[skillId];
    if (nested && typeof nested === "object") return nested as D2SkillDamageRangeState;
    const fromSkills = state.skills?.[skillId];
    if (fromSkills && typeof fromSkills === "object") return fromSkills;
    const fromDamage = state.skillDamage?.[skillId];
    if (fromDamage && typeof fromDamage === "object") return fromDamage;
  }
  return state;
}

function skillDamageMultiplier(state: D2SkillDamageRangeState | null | undefined, skillId?: string): number {
  const source = resolveSkillDamageState(state, skillId);
  const synergyBonusPct = Math.max(0, firstFinite(
    source.synergyBonusPct,
    source.synergyPct,
    typeof source.synergyMultiplier === "number" && Number.isFinite(source.synergyMultiplier)
      ? (source.synergyMultiplier - 1) * 100 : undefined,
    0,
  ));
  const masteryBonusPct = Math.max(0, firstFinite(source.masteryBonusPct, source.masteryPercent, 0));
  const gearElementalSkillDamagePct = Math.max(0, firstFinite(
    source.gearElementalSkillDamagePct, source.gearElementalSkillDamagePercent, 0,
  ));
  const energySpellDamagePct = Math.max(0, firstFinite(source.energySpellDamagePct, source.energyPercent, 0));
  const synergyMultiplier = 1 + synergyBonusPct / 100;
  const masteryMultiplier = 1 + (masteryBonusPct + gearElementalSkillDamagePct) / 100;
  const energyMultiplier = 1 + energySpellDamagePct / 100;
  return synergyMultiplier * masteryMultiplier * energyMultiplier;
}

function skillDamageRawRange(
  state: D2SkillDamageRangeState | null | undefined,
  skillId?: string,
): { rawMin: number; rawMax: number; isModified: boolean } {
  const source = resolveSkillDamageState(state, skillId);
  const baseMin = Math.max(0, firstFinite(source.baseMin, source.base?.min, source.min, 0));
  const baseMax = Math.max(baseMin, firstFinite(source.baseMax, source.base?.max, source.max, baseMin));
  const synergyBonusPct = Math.max(0, firstFinite(
    source.synergyBonusPct,
    source.synergyPct,
    typeof source.synergyMultiplier === "number" && Number.isFinite(source.synergyMultiplier)
      ? (source.synergyMultiplier - 1) * 100 : undefined,
    0,
  ));
  const masteryBonusPct = Math.max(0, firstFinite(source.masteryBonusPct, source.masteryPercent, 0));
  const gearElementalSkillDamagePct = Math.max(0, firstFinite(
    source.gearElementalSkillDamagePct, source.gearElementalSkillDamagePercent, 0,
  ));
  const energySpellDamagePct = Math.max(0, firstFinite(source.energySpellDamagePct, source.energyPercent, 0));
  const multiplier = skillDamageMultiplier(state, skillId);
  return {
    rawMin: baseMin * multiplier,
    rawMax: baseMax * multiplier,
    isModified: synergyBonusPct > 0 || masteryBonusPct > 0
      || gearElementalSkillDamagePct > 0 || energySpellDamagePct > 0,
  };
}

/**
 * One shared skill damage range calculation for gameplay hits, the Character
 * Sheet row and the skill tooltip. Every bonus multiplies both endpoints
 * before the final floor.
 */
export function getSkillDamageRange(
  state: D2SkillDamageRangeState | null | undefined,
  skillId?: string,
): D2SkillDamageRangeResult {
  const { rawMin, rawMax, isModified } = skillDamageRawRange(state, skillId);
  const min = Math.max(0, Math.floor(rawMin));
  const max = Math.max(min, Math.floor(rawMax));
  return { min, max, isModified };
}

/** Mean of the unfloored shared skill range, used for one-hit gameplay damage. */
export function getSkillDamageRangeAverage(
  state: D2SkillDamageRangeState | null | undefined,
  skillId?: string,
): number {
  const { rawMin, rawMax } = skillDamageRawRange(state, skillId);
  return (rawMin + rawMax) / 2;
}

function rangeOf(min = 0, max = 0): D2SheetRange {
  const low = clean(min);
  const high = clean(max);
  return { min: Math.floor(low), max: Math.floor(Math.max(low, high)) };
}

function scaleRange(range: D2SheetRange, multiplier: number): D2SheetRange {
  return {
    min: Math.max(0, Math.floor(range.min * multiplier)),
    max: Math.max(0, Math.floor(range.max * multiplier)),
  };
}

function addRange(left: D2SheetRange, right: D2SheetRange): D2SheetRange {
  return { min: left.min + right.min, max: left.max + right.max };
}

/**
 * D2 poison stacking: add every source's damage-per-frame rate, then multiply
 * the sum by the averaged frame duration of the sources present.
 */
export function combineD2PoisonDamage(sources: readonly D2SheetPoisonSource[]): number {
  const usable = (sources ?? [])
    .map((source) => {
      const total = clean(source?.total);
      const seconds = Math.max(0.04, Number.isFinite(source?.seconds)
        ? (source?.seconds as number) : 1);
      const frames = Math.max(1, Math.round(seconds * D2_SHEET_FRAMES_PER_SECOND));
      return { total, frames };
    })
    .filter((source) => source.total > 0);
  if (!usable.length) return 0;
  let ratePerFrame = 0;
  let frames = 0;
  for (const source of usable) {
    ratePerFrame += source.total / source.frames;
    frames += source.frames;
  }
  const averageFrames = frames / usable.length;
  return Math.max(0, Math.floor(ratePerFrame * averageFrames));
}

/**
 * Run the complete character-sheet damage pipeline for one skill slot.
 */
export function computeD2CharacterSheetDamage(
  input: D2CharacterSheetDamageInput,
): D2CharacterSheetDamageResult {
  const empty = (): Record<D2SheetDamageType, D2SheetRange> => ({
    physical: { min: 0, max: 0 },
    fire: { min: 0, max: 0 },
    cold: { min: 0, max: 0 },
    lightning: { min: 0, max: 0 },
    poison: { min: 0, max: 0 },
    magic: { min: 0, max: 0 },
  });
  const parts = empty();
  const mastery = input.masteryPercent ?? {};
  const gearSchool = input.gearElementalSkillDamagePercent ?? {};
  const elementalMultiplier = (element: D2SheetElement): number =>
    1 + Math.max(0, clean(mastery[element]) + clean(gearSchool[element])) / 100;

  if (input.pureSpell) {
    const synergy = Math.max(0, Number.isFinite(input.synergyMultiplier)
      ? (input.synergyMultiplier as number) : 1);
    for (const element of ["fire", "cold", "lightning", "magic"] as const) {
      const value = input.spellBase && input.spellElement === element
        ? input.spellBase
        : input.elemental?.[element];
      if (!value) continue;
      parts[element] = scaleRange(
        {
          min: clean(value.min) * synergy,
          max: clean(value.max) * synergy,
        },
        elementalMultiplier(element),
      );
    }
    const poison = combineD2PoisonDamage(input.poisonSources ?? []);
    parts.poison = scaleRange(rangeOf(poison, poison), elementalMultiplier("poison"));
  } else {
    const weaponBase = input.weaponBase ?? { min: 1, max: 2 };
    const baseMin = Math.max(0, Math.floor(weaponBase.min));
    const baseMax = Math.max(0, Math.floor(weaponBase.max));
    const flatMin = clean(input.offWeaponFlatMin);
    const flatMax = clean(input.offWeaponFlatMax);
    const enhanced = 1 + clean(input.offWeaponEnhancedPercent) / 100;
    const flatDamageMin = clean(input.flatDamageMin);
    const flatDamageMax = clean(input.flatDamageMax);
    const lying = input.authenticLyingCharacterScreen === true;
    let physical: D2SheetRange = {
      min: Math.max(0, Math.floor((baseMin + flatMin) * enhanced)),
      max: Math.max(0, Math.floor((baseMax + flatMax) * enhanced)),
    };
    if (!lying) {
      physical.min += Math.floor(flatDamageMin);
      physical.max += Math.floor(flatDamageMax);
    }
    const conversion = input.conversion ?? {};
    let converted = 0;
    for (const element of ["fire", "cold", "lightning", "magic"] as const) {
      const percent = Math.min(100, clean(conversion[element]));
      if (percent <= 0) continue;
      const share = percent / 100;
      const convertedMin = Math.floor(physical.min * share);
      const convertedMax = Math.floor(physical.max * share);
      parts[element] = addRange(parts[element], { min: convertedMin, max: convertedMax });
      converted += percent;
    }
    if (converted > 0) {
      const keptShare = Math.max(0, 1 - Math.min(100, converted) / 100);
      physical = {
        min: Math.floor(physical.min * keptShare),
        max: Math.floor(physical.max * keptShare),
      };
    }
    parts.physical = physical;
    const flat = input.elemental ?? {};
    for (const element of ["fire", "cold", "lightning", "magic"] as const) {
      const value = flat[element];
      if (value) parts[element] = addRange(parts[element], rangeOf(value.min, value.max));
      parts[element] = scaleRange(parts[element], elementalMultiplier(element));
    }
    const poison = combineD2PoisonDamage(input.poisonSources ?? []);
    parts.poison = scaleRange(rangeOf(poison, poison), elementalMultiplier("poison"));
  }

  const totalMin = parts.physical.min + parts.fire.min + parts.cold.min
    + parts.lightning.min + parts.poison.min + parts.magic.min;
  let totalMax = parts.physical.max + parts.fire.max + parts.cold.max
    + parts.lightning.max + parts.poison.max + parts.magic.max;
  if (totalMin >= totalMax) totalMax = totalMin + 1;
  const hasElementalDamage = parts.fire.max > 0 || parts.cold.max > 0
    || parts.lightning.max > 0 || parts.poison.max > 0 || parts.magic.max > 0;
  const damagedByCurse = input.damageReducedByCurse === true;
  const color = damagedByCurse
    ? D2_SHEET_CURSE_COLOR
    : hasElementalDamage ? D2_SHEET_ELEMENTAL_COLOR : D2_SHEET_PHYSICAL_COLOR;
  return {
    min: totalMin,
    max: totalMax,
    text: `${totalMin} - ${totalMax}`,
    color,
    damagedByCurse,
    hasElementalDamage,
    ...parts,
  };
}
