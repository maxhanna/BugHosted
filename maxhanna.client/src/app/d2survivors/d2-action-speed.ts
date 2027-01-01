/**
 * Diablo II action speeds.
 *
 * The engine animates at 25 frames per second (one frame is 40 ms), and Faster
 * Cast Rate and Increased Attack Speed only ever remove whole frames. Gear is
 * therefore a step function, not a multiplier: 105% and 199% FCR on a Sorceress
 * produce exactly the same 8-frame cast. Everything below uses integer floor and
 * ceil in the order the game's engine does, because a float approximation drifts
 * off the breakpoints.
 */

export const D2_FRAME_SECONDS = 0.04;
export const D2_FRAMES_PER_SECOND = 25;
export const D2_ANIMATION_SPEED = 256;
export const D2_DRUID_CAST_ANIMATION_SPEED = 208;
export const D2_WEREWOLF_CAST_ANIMATION_SPEED = 229;
export const D2_WEREBEAR_CAST_ANIMATION_SPEED = 228;
export const D2_ASSASSIN_CLAW_ANIMATION_SPEED = 208;
/** Assassin trap laying is the S1 cast animation and scales with IAS, not FCR. */
export const D2_TRAP_S1_EFFECTIVE_FRAMES = 15;

/** Every class and form with a Faster Cast Rate table of its own. */
export type D2CastProfile =
  | "amazon"
  | "assassin"
  | "barbarian"
  | "druid"
  | "druidWerewolf"
  | "druidWerebear"
  | "necromancer"
  | "necromancerVampire"
  | "paladin"
  | "sorceress"
  | "sorceressLightning"
  | "warlock";

export type D2AttackClass = "amazon" | "assassin" | "barbarian" | "druid" | "necromancer" | "paladin" | "sorceress";

export interface D2CastAnimationParams {
  framesPerDirection: number;
  startingFrame: number;
  baseActionFrame: number;
  animationSpeed: number;
}

/** Animation data used by the fixed 25 Hz cast timing rule. */
export const D2_CAST_ANIMATION_PARAMS: Record<D2CastProfile, D2CastAnimationParams> = {
  amazon: { framesPerDirection: 20, startingFrame: 0, baseActionFrame: 10, animationSpeed: D2_ANIMATION_SPEED },
  assassin: { framesPerDirection: 17, startingFrame: 0, baseActionFrame: 8, animationSpeed: D2_ANIMATION_SPEED },
  barbarian: { framesPerDirection: 14, startingFrame: 0, baseActionFrame: 7, animationSpeed: D2_ANIMATION_SPEED },
  druid: { framesPerDirection: 15, startingFrame: 0, baseActionFrame: 7, animationSpeed: D2_DRUID_CAST_ANIMATION_SPEED },
  druidWerewolf: { framesPerDirection: 15, startingFrame: 0, baseActionFrame: 7, animationSpeed: D2_WEREWOLF_CAST_ANIMATION_SPEED },
  druidWerebear: { framesPerDirection: 15, startingFrame: 0, baseActionFrame: 7, animationSpeed: D2_WEREBEAR_CAST_ANIMATION_SPEED },
  necromancer: { framesPerDirection: 17, startingFrame: 0, baseActionFrame: 8, animationSpeed: D2_ANIMATION_SPEED },
  necromancerVampire: { framesPerDirection: 24, startingFrame: 0, baseActionFrame: 11, animationSpeed: D2_ANIMATION_SPEED },
  paladin: { framesPerDirection: 16, startingFrame: 0, baseActionFrame: 8, animationSpeed: D2_ANIMATION_SPEED },
  sorceress: { framesPerDirection: 14, startingFrame: 0, baseActionFrame: 7, animationSpeed: D2_ANIMATION_SPEED },
  sorceressLightning: { framesPerDirection: 20, startingFrame: 0, baseActionFrame: 10, animationSpeed: D2_ANIMATION_SPEED },
  warlock: { framesPerDirection: 16, startingFrame: 0, baseActionFrame: 8, animationSpeed: D2_ANIMATION_SPEED },
};

export interface D2CastTiming {
  effectiveFcr: number;
  animationSpeed: number;
  totalFrames: number;
  actionFrame: number;
}

/** weapons.txt families, grouped by how they swing. */
export type D2WeaponClass = "HTH" | "1HS" | "2HS" | "1HT" | "2HT" | "STF" | "BOW" | "XBW" | "CLAW";

/**
 * Faster Cast Rate breakpoints: animation frames at 25 FPS to the % FCR needed
 * for them. The frame at 0% is the class's unhurried cast.
 */
export const D2_FCR_BREAKPOINTS: Record<D2CastProfile, Readonly<Record<number, number>>> = {
  amazon: { 19: 0, 18: 7, 17: 14, 16: 22, 15: 32, 14: 48, 13: 68, 12: 99, 11: 152 },
  assassin: { 16: 0, 15: 8, 14: 16, 13: 27, 12: 42, 11: 65, 10: 102, 9: 174 },
  barbarian: { 13: 0, 12: 9, 11: 20, 10: 37, 9: 63, 8: 105, 7: 200 },
  druid: { 18: 0, 17: 4, 16: 10, 15: 19, 14: 30, 13: 46, 12: 68, 11: 99, 10: 163 },
  druidWerewolf: { 16: 0, 15: 6, 14: 14, 13: 26, 12: 40, 11: 60, 10: 95, 9: 157 },
  druidWerebear: { 16: 0, 15: 7, 14: 15, 13: 26, 12: 40, 11: 63, 10: 99, 9: 163 },
  necromancer: { 16: 0, 15: 9, 14: 18, 13: 30, 12: 48, 11: 75, 10: 125 },
  necromancerVampire: { 23: 0, 22: 6, 21: 11, 20: 18, 19: 24, 18: 35, 17: 48, 16: 65, 15: 86, 14: 120, 13: 180 },
  paladin: { 15: 0, 14: 9, 13: 18, 12: 30, 11: 48, 10: 75, 9: 125 },
  sorceress: { 13: 0, 12: 9, 11: 20, 10: 37, 9: 63, 8: 105, 7: 200 },
  sorceressLightning: { 19: 0, 18: 7, 17: 15, 16: 23, 15: 35, 14: 52, 13: 78, 12: 117, 11: 194 },
  warlock: { 15: 0, 14: 9, 13: 18, 12: 30, 11: 48, 10: 75, 9: 125 },
};

/**
 * Base attack frames (FramesPerDirection - 1 - StartingFrame) for a normal A1
 * attack, per class and weapon family, before any IAS is applied.
 */
export const D2_NORMAL_ATTACK_FRAMES: Record<D2AttackClass, Partial<Record<D2WeaponClass, number>>> = {
  amazon: { HTH: 11, "1HS": 13, "2HS": 17, "1HT": 12, "2HT": 15, STF: 17, BOW: 13, XBW: 19 },
  assassin: { HTH: 10, "1HS": 14, "2HS": 22, "1HT": 14, "2HT": 22, STF: 18, BOW: 15, XBW: 20, CLAW: 13 },
  barbarian: { HTH: 11, "1HS": 15, "2HS": 17, "1HT": 15, "2HT": 18, STF: 18, BOW: 14, XBW: 19 },
  druid: { HTH: 15, "1HS": 18, "2HS": 20, "1HT": 18, "2HT": 22, STF: 16, BOW: 15, XBW: 19 },
  necromancer: { HTH: 14, "1HS": 17, "2HS": 21, "1HT": 17, "2HT": 22, STF: 18, BOW: 17, XBW: 19 },
  paladin: { HTH: 13, "1HS": 14, "2HS": 17, "1HT": 16, "2HT": 19, STF: 17, BOW: 15, XBW: 19 },
  sorceress: { HTH: 15, "1HS": 17, "2HS": 21, "1HT": 18, "2HT": 22, STF: 17, BOW: 16, XBW: 19 },
};

/** Weapon Speed Modifiers of the bases the game's loot names outright. */
const D2_BASE_WEAPON_SPEED_MODIFIERS: Readonly<Record<string, number>> = {
  "phase blade": -30,
  "greater talons": -30,
  "runic talons": -30,
  "matriarchal bow": -10,
  "grand matron bow": 10,
  "berserker axe": 0,
  "colossus blade": 5,
  "thresher": -10,
  "cryptic axe": 10,
  "hydra bow": 10,
};

/** WSM a base of this family is assumed to carry when its name is not listed. */
const D2_WEAPON_CLASS_SPEED_MODIFIERS: Readonly<Record<D2WeaponClass, number>> = {
  HTH: 0,
  "1HS": 0,
  "2HS": 5,
  "1HT": -10,
  "2HT": -10,
  STF: 0,
  BOW: -10,
  XBW: 10,
  CLAW: -30,
};

const D2_CAST_PROFILE_FALLBACK: D2CastProfile = "paladin";

function sortedBreakpointFrames(table: Readonly<Record<number, number>>): number[] {
  return Object.keys(table).map(Number).sort((a, b) => a - b);
}

/** `EFCR = floor((FCR * 120) / (FCR + 120))`, hard-capped at 75. */
export function d2EffectiveFasterCastRate(fasterCastPercent: number): number {
  const fcr = Math.max(0, Math.floor(fasterCastPercent));
  return Math.min(75, Math.floor((fcr * 120) / (fcr + 120)));
}

/**
 * The cast animation in whole frames. Looked up from the class table so the
 * numbers are the game's exactly; `d2CastFramesFromBase` derives the same kind
 * of answer from a base frame count when a table is not available.
 */
export function d2CastFrames(profile: D2CastProfile, fasterCastPercent: number): number {
  const table = D2_FCR_BREAKPOINTS[profile] ?? D2_FCR_BREAKPOINTS[D2_CAST_PROFILE_FALLBACK];
  const fcr = Math.max(0, Math.floor(fasterCastPercent));
  const frames = sortedBreakpointFrames(table);
  // The slowest frame in the table is the unhurried cast and needs no FCR; the
  // fastest breakpoint the stat reaches wins over it.
  let resolved = frames[frames.length - 1] ?? 1;
  for (const frame of frames) {
    const required = table[frame];
    // The frames ascend, so the first breakpoint the stat reaches is the
    // fastest animation it has earned.
    if (required > 0 && fcr >= required) {
      resolved = frame;
      break;
    }
  }
  return resolved;
}

/**
 * Fixed 25 Hz cast timing from the engine's formulas: total animation frames
 * and the action frame when the spell actually spends mana and fires.
 */
export function d2CastTiming(profile: D2CastProfile, fasterCastPercent: number): D2CastTiming {
  const params = D2_CAST_ANIMATION_PARAMS[profile] ?? D2_CAST_ANIMATION_PARAMS[D2_CAST_PROFILE_FALLBACK];
  const effectiveFcr = d2EffectiveFasterCastRate(fasterCastPercent);
  const animationSpeed = Math.max(1, Math.floor(params.animationSpeed * (100 + effectiveFcr) / 100));
  // Lightning and Chain Lightning use their own 19-frame base with no
  // trailing-frame subtraction, which is what produces the 19..11 table.
  const totalFrames = profile === "sorceressLightning"
    ? Math.max(1, Math.ceil((D2_ANIMATION_SPEED * 19) / animationSpeed))
    : Math.max(1, Math.ceil(
      (D2_ANIMATION_SPEED * (params.framesPerDirection - params.startingFrame)) / animationSpeed,
    ) - 1);
  const actionFrame = Math.min(totalFrames, Math.max(1, Math.ceil(
    (D2_ANIMATION_SPEED * params.baseActionFrame) / animationSpeed,
  )));
  return { effectiveFcr, animationSpeed, totalFrames, actionFrame };
}

/**
 * `ceil((256 * base) / floor(animSpeed * (100 + EFCR) / 100)) - 1`.
 * Lightning and Chain Lightning skip the trailing frame.
 */
export function d2CastFramesFromBase(
  baseCastFrames: number,
  fasterCastPercent: number,
  animationSpeed = D2_ANIMATION_SPEED,
  omitTrailingFrame = false,
): number {
  const rate = Math.floor(animationSpeed * (100 + d2EffectiveFasterCastRate(fasterCastPercent)) / 100);
  const frames = Math.ceil((D2_ANIMATION_SPEED * baseCastFrames) / rate);
  return Math.max(1, omitTrailingFrame ? frames : frames - 1);
}

/**
 * Gear IAS runs through the diminishing-returns curve, then skill IAS and the
 * weapon's WSM are added flat. Returns EIAS, where 100 + EIAS is clamped (in
 * `d2AttackFrames`) to the engine's 15..175 animation rate window.
 */
export function d2EffectiveIncreasedAttackSpeed(
  gearIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
): number {
  const gear = Math.max(0, gearIasPercent);
  const eias = Math.floor((120 * gear) / (120 + gear))
    + Math.floor(skillIasPercent)
    - Math.floor(weaponSpeedModifier);
  return Math.max(-85, Math.min(75, eias));
}

/** The Attack_Frames of a normal attack, in whole 40 ms frames. */
export function d2AttackFrames(
  attackClass: D2AttackClass,
  weaponClass: D2WeaponClass,
  gearIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
): number {
  const table = D2_NORMAL_ATTACK_FRAMES[attackClass] ?? D2_NORMAL_ATTACK_FRAMES.paladin;
  const base = table[weaponClass] ?? table.HTH ?? 15;
  const animationSpeed = weaponClass === "CLAW" && attackClass === "assassin"
    ? D2_ASSASSIN_CLAW_ANIMATION_SPEED
    : D2_ANIMATION_SPEED;
  const eias = d2EffectiveIncreasedAttackSpeed(gearIasPercent, skillIasPercent, weaponSpeedModifier);
  const rate = Math.floor(animationSpeed * (100 + eias) / 100);
  return Math.max(1, Math.ceil((D2_ANIMATION_SPEED * base) / rate) - 1);
}

/** Trap laying: S1 animation, IAS and WSM, never FCR. */
export function d2TrapFrames(
  gearIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
): number {
  const eias = d2EffectiveIncreasedAttackSpeed(gearIasPercent, skillIasPercent, weaponSpeedModifier);
  const rate = Math.floor(D2_ANIMATION_SPEED * (100 + eias) / 100);
  return Math.max(1, Math.ceil((D2_ANIMATION_SPEED * D2_TRAP_S1_EFFECTIVE_FRAMES) / rate) - 1);
}

export function d2FramesToSeconds(frames: number): number {
  return Math.max(1, Math.floor(frames)) * D2_FRAME_SECONDS;
}

/** The next Faster Cast Rate breakpoint above `fasterCastPercent`, or null at the cap. */
export function d2NextCastBreakpoint(
  profile: D2CastProfile,
  fasterCastPercent: number,
): { frames: number; fasterCastPercent: number } | null {
  const table = D2_FCR_BREAKPOINTS[profile] ?? D2_FCR_BREAKPOINTS[D2_CAST_PROFILE_FALLBACK];
  const current = d2CastFrames(profile, fasterCastPercent);
  const fcr = Math.max(0, Math.floor(fasterCastPercent));
  // Walk from the slowest frame down: the first one below the current frame is
  // the step the next point of FCR actually buys.
  for (const frames of sortedBreakpointFrames(table).reverse()) {
    if (frames < current && table[frames] > fcr) return { frames, fasterCastPercent: table[frames] };
  }
  return null;
}

/**
 * IAS has no published per-class table in the shape FCR does, so the next
 * breakpoint is found the way the engine's step function is: walk the stat up
 * one point at a time until the frame count actually drops.
 */
export function d2NextAttackBreakpoint(
  attackClass: D2AttackClass,
  weaponClass: D2WeaponClass,
  currentIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
): { frames: number; increasedAttackSpeedPercent: number } | null {
  const start = Math.max(0, Math.floor(currentIasPercent));
  const current = d2AttackFrames(attackClass, weaponClass, start, skillIasPercent, weaponSpeedModifier);
  for (let stat = start + 1; stat <= start + 400; stat += 1) {
    const frames = d2AttackFrames(attackClass, weaponClass, stat, skillIasPercent, weaponSpeedModifier);
    if (frames < current) return { frames, increasedAttackSpeedPercent: stat };
  }
  return null;
}

export interface D2BreakpointOptions {
  mode?: "cast" | "attack";
  weaponClass?: D2WeaponClass;
  skillIasPercent?: number;
  weaponSpeedModifier?: number;
  form?: "human" | "werewolf" | "werebear";
}

/**
 * The next stat point at which an action loses a whole frame. Cast skills walk
 * Faster Cast Rate, weapon attacks walk Increased Attack Speed; `skill` only
 * decides the Sorceress Lightning table, since every other class casts on one
 * table regardless of the spell.
 */
export function getNextBreakpoint(
  currentStat: number,
  classId: D2AttackClass | "warlock",
  skill?: string,
  options: D2BreakpointOptions = {},
): { stat: number; frames: number } | null {
  const attackClass: D2AttackClass = classId === "warlock" ? "necromancer" : classId;
  if (options.mode === "cast") {
    const profile: D2CastProfile = classId === "warlock" ? "warlock"
      : attackClass === "druid"
        ? options.form === "werewolf" ? "druidWerewolf" : options.form === "werebear" ? "druidWerebear" : "druid"
        : attackClass === "sorceress" && (skill === "Lightning" || skill === "Chain Lightning")
          ? "sorceressLightning"
          : attackClass as D2CastProfile;
    const next = d2NextCastBreakpoint(profile, currentStat);
    return next ? { stat: next.fasterCastPercent, frames: next.frames } : null;
  }
  const next = d2NextAttackBreakpoint(attackClass, options.weaponClass ?? "HTH", currentStat,
    options.skillIasPercent ?? 0, options.weaponSpeedModifier ?? 0);
  return next ? { stat: next.increasedAttackSpeedPercent, frames: next.frames } : null;
}

/** weapons.txt family plus whether the base is worn two-handed to an A1 class. */
export function d2WeaponClass(weaponType: string | null | undefined, twoHanded = false): D2WeaponClass {
  switch ((weaponType ?? "").trim()) {
    case "Claw":
      return "CLAW";
    case "Bow":
      return "BOW";
    case "Crossbow":
      return "XBW";
    case "Spear":
    case "Polearm":
      return "2HT";
    case "Staff":
      return "STF";
    case "Dagger":
    case "Javelin":
      return "1HT";
    case "Sword":
      return twoHanded ? "2HS" : "1HS";
    case "Axe":
    case "Mace":
    case "Hammer":
    case "Club":
    case "Scepter":
      return twoHanded ? "STF" : "1HS";
    case "Wand":
    case "Orb":
    case "Throwing Axe":
    case "Throwing Knife":
      return "1HS";
    default:
      return "HTH";
  }
}

/** The rollback skills: a flurry loops one animation instead of restarting it. */
export type D2RollbackSkill = "Zeal" | "Strafe" | "Fend" | "Fury";

export interface D2RollbackParams {
  startingFrame: number;
  actionFrame: number;
  rollbackFrame: number;
  framesPerDirection: number;
}

/** AnimData.d2 parameters for the rollback attacks, per weapon family. */
export const D2_ROLLBACK_PARAMS: Record<"Zeal" | "Strafe" | "Fend", Partial<Record<D2WeaponClass, D2RollbackParams>>> = {
  Zeal: {
    "1HS": { startingFrame: 0, actionFrame: 7, rollbackFrame: 0, framesPerDirection: 15 },
    "1HT": { startingFrame: 0, actionFrame: 7, rollbackFrame: 0, framesPerDirection: 17 },
    "2HS": { startingFrame: 0, actionFrame: 8, rollbackFrame: 0, framesPerDirection: 18 },
    "2HT": { startingFrame: 0, actionFrame: 9, rollbackFrame: 0, framesPerDirection: 20 },
    STF: { startingFrame: 0, actionFrame: 9, rollbackFrame: 0, framesPerDirection: 18 },
  },
  Strafe: {
    BOW: { startingFrame: 0, actionFrame: 6, rollbackFrame: 3, framesPerDirection: 14 },
    XBW: { startingFrame: 0, actionFrame: 9, rollbackFrame: 5, framesPerDirection: 20 },
  },
  Fend: {
    "2HT": { startingFrame: 0, actionFrame: 9, rollbackFrame: 4, framesPerDirection: 16 },
    "1HT": { startingFrame: 0, actionFrame: 8, rollbackFrame: 4, framesPerDirection: 16 },
  },
};

/** Jab stitches one sequence strip together; its frames are the whole flurry. */
export const D2_JAB_SEQUENCE_FRAMES: Partial<Record<D2WeaponClass, number>> = { "1HT": 18, "2HT": 21 };
export const D2_JAB_HITS = 3;
/** Werewolf Fury strikes this early in the wolf's A1 animation, like Zeal. */
export const D2_FURY_WOLF_ACTION_FRAME = 7;

export interface D2MultiHitFrames {
  /** From StartingFrame to the first ActionFrame. */
  startFrames: number;
  /** From RollbackFrame to ActionFrame, for every blow between first and last. */
  followupFrames: number;
  /** From RollbackFrame through FramesPerDirection - 1: the last blow and recovery. */
  endFrames: number;
  totalFrames: number;
  /** Cumulative offsets of each blow from the start of the sequence, in frames. */
  hitFrames: number[];
}

/**
 * The AnimData the flurry rolls back on. Fury has no table of its own in the
 * dump, so it uses the werewolf's A1 length: the druid's attack frames plus the
 * direction's own frame.
 */
export function d2RollbackParams(skill: D2RollbackSkill, weaponClass: D2WeaponClass): D2RollbackParams {
  if (skill === "Fury") {
    const wolfFrames = D2_NORMAL_ATTACK_FRAMES.druid[weaponClass]
      ?? D2_NORMAL_ATTACK_FRAMES.druid["1HS"] ?? 18;
    return { startingFrame: 0, actionFrame: D2_FURY_WOLF_ACTION_FRAME, rollbackFrame: 0, framesPerDirection: wolfFrames + 1 };
  }
  const table = D2_ROLLBACK_PARAMS[skill];
  return table[weaponClass] ?? D2_ROLLBACK_PARAMS.Zeal["1HS"]!;
}

function actionRate(gearIasPercent: number, skillIasPercent: number, weaponSpeedModifier: number): number {
  const eias = d2EffectiveIncreasedAttackSpeed(gearIasPercent, skillIasPercent, weaponSpeedModifier);
  return Math.floor(D2_ANIMATION_SPEED * (100 + eias) / 100);
}

function framesForSpan(span: number, rate: number): number {
  return Math.max(1, Math.ceil((D2_ANIMATION_SPEED * Math.max(0, span)) / rate));
}

/**
 * `Frame_Start`, `Frame_Followup` and `Frame_End` for a rollback flurry, plus
 * every blow's cumulative frame. Hit 1 lands on the first ActionFrame, each
 * middle blow Followup frames later, and the last blow Followup frames after
 * that, leaving `Frame_End - Frame_Followup` frames of recovery.
 */
export function d2RollbackHitFrames(
  params: D2RollbackParams,
  hits: number,
  gearIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
): D2MultiHitFrames {
  return d2RollbackHitFramesAtRate(params, hits, actionRate(gearIasPercent, skillIasPercent, weaponSpeedModifier));
}

/** Rollback frames at an already resolved animation rate (shapeshift forms). */
export function d2RollbackHitFramesAtRate(
  params: D2RollbackParams,
  hits: number,
  animRate: number,
): D2MultiHitFrames {
  const total = Math.max(1, Math.floor(hits));
  const rate = Math.max(1, Math.floor(animRate));
  const startFrames = framesForSpan(params.actionFrame - params.startingFrame, rate);
  const followupFrames = framesForSpan(params.actionFrame - params.rollbackFrame, rate);
  const endFrames = framesForSpan(params.framesPerDirection - 1 - params.rollbackFrame, rate);
  const totalFrames = startFrames + followupFrames * (total - 2) + endFrames;
  const hitFrames: number[] = [];
  for (let hit = 0; hit < total; hit += 1) hitFrames.push(startFrames + followupFrames * hit);
  return { startFrames, followupFrames, endFrames, totalFrames, hitFrames };
}

/**
 * Jab's sequence strip: `ceil((256 * SequenceFrames) / AnimRate)` frames in
 * total, with the three thrusts spaced evenly through it.
 */
export function d2JabHitFrames(
  hits: number,
  weaponClass: D2WeaponClass,
  gearIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
): D2MultiHitFrames {
  const total = Math.max(1, Math.floor(hits));
  const sequenceFrames = D2_JAB_SEQUENCE_FRAMES[weaponClass]
    ?? D2_JAB_SEQUENCE_FRAMES["1HT"] ?? 18;
  const rate = actionRate(gearIasPercent, skillIasPercent, weaponSpeedModifier);
  const totalFrames = framesForSpan(sequenceFrames, rate);
  const hitFrames: number[] = [];
  for (let hit = 1; hit <= total; hit += 1) {
    hitFrames.push(framesForSpan(Math.ceil((hit * sequenceFrames) / total), rate));
  }
  const startFrames = hitFrames[0];
  const followupFrames = total > 1 ? hitFrames[1] - hitFrames[0] : 0;
  const endFrames = totalFrames - hitFrames[total - 1];
  return { startFrames, followupFrames, endFrames, totalFrames, hitFrames };
}

/** The hit sequence of any multi-hit skill, rollback or sequence strip. */
export function d2MultiHitFrames(
  skill: D2RollbackSkill | "Jab",
  weaponClass: D2WeaponClass,
  hits: number,
  gearIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
): D2MultiHitFrames {
  if (skill === "Jab") {
    return d2JabHitFrames(hits, weaponClass, gearIasPercent, skillIasPercent, weaponSpeedModifier);
  }
  return d2RollbackHitFrames(
    d2RollbackParams(skill, weaponClass), hits, gearIasPercent, skillIasPercent, weaponSpeedModifier,
  );
}

/** The WSM of a base: its own value when known, else its weapon family's. */
export function d2WeaponSpeedModifier(
  baseName: string | null | undefined,
  weaponClass: D2WeaponClass,
): number {
  const named = baseName ? D2_BASE_WEAPON_SPEED_MODIFIERS[baseName.trim().toLowerCase()] : undefined;
  return named ?? D2_WEAPON_CLASS_SPEED_MODIFIERS[weaponClass] ?? 0;
}

/** Which shapeshift speed engine a run uses. */
export type D2Ruleset = "D2R" | "LEGACY";

export interface D2ShapeshiftSpeedInput {
  form: "werewolf" | "werebear";
  attackClass: D2AttackClass;
  weaponClass: D2WeaponClass;
  /** IAS on the weapon itself. */
  weaponIasPercent: number;
  /** IAS anywhere else: gloves, amulets, jewels, auras that are not skill IAS. */
  offWeaponIasPercent: number;
  skillIasPercent?: number;
  weaponSpeedModifier?: number;
  ruleset?: D2Ruleset;
}

const D2_SHAPESHIFT_BASE_FRAMES = { werewolf: 13, werebear: 12 } as const;
const D2_SHAPESHIFT_ACTION_FRAME = { werewolf: 7, werebear: 6 } as const;

function d2GearIasCurve(iasPercent: number): number {
  const gear = Math.max(0, iasPercent);
  return Math.floor((120 * gear) / (120 + gear));
}

function d2ClampRateMultiplier(value: number, high: number): number {
  return Math.max(15, Math.min(high, Math.floor(value)));
}

/**
 * The shapeshift form's animation rate at 25 FPS.
 *
 * D2R 2.4+ blends the hero's human attack frames into the form and then scales
 * the form's speed with every IAS source counted (its own +250 ceiling). Legacy
 * D2 builds the form's base speed from Weapon IAS alone, so off-weapon IAS
 * barely moves a wereform and a slow base weapon soft-locks it.
 */
export function d2ShapeshiftAnimRate(input: D2ShapeshiftSpeedInput): number {
  const ruleset = input.ruleset ?? "D2R";
  const shiftBase = D2_SHAPESHIFT_BASE_FRAMES[input.form];
  const humanBase = D2_NORMAL_ATTACK_FRAMES[input.attackClass][input.weaponClass]
    ?? D2_NORMAL_ATTACK_FRAMES[input.attackClass].HTH ?? 15;
  const weaponIas = Math.max(0, input.weaponIasPercent);
  const offWeaponIas = Math.max(0, input.offWeaponIasPercent);
  const skillIas = input.skillIasPercent ?? 0;
  const wsm = input.weaponSpeedModifier ?? 0;
  const eias = d2GearIasCurve(weaponIas + offWeaponIas) + skillIas - wsm;

  if (ruleset === "LEGACY") {
    const weaponMultiplier = d2ClampRateMultiplier(100 + weaponIas - wsm, 175);
    const delay = Math.max(1, Math.floor((D2_ANIMATION_SPEED * humanBase)
      / Math.floor(D2_ANIMATION_SPEED * weaponMultiplier / 100)));
    const shiftAnimSpeed = Math.max(1, Math.floor((D2_ANIMATION_SPEED * shiftBase) / delay));
    return Math.max(1, Math.floor(shiftAnimSpeed * d2ClampRateMultiplier(100 + eias, 175) / 100));
  }

  const humanMultiplier = d2ClampRateMultiplier(100 + eias, 175);
  const humanFrames = Math.max(1, Math.ceil((D2_ANIMATION_SPEED * humanBase)
    / Math.floor(D2_ANIMATION_SPEED * humanMultiplier / 100)));
  const shiftAnimSpeed = Math.max(1, Math.floor((D2_ANIMATION_SPEED * shiftBase) / humanFrames));
  return Math.max(1, Math.floor(shiftAnimSpeed * d2ClampRateMultiplier(100 + eias, 250) / 100));
}

/** The wereform's normal A1, in whole 40 ms frames. */
export function d2ShapeshiftFrames(input: D2ShapeshiftSpeedInput): number {
  const shiftBase = D2_SHAPESHIFT_BASE_FRAMES[input.form];
  return Math.max(1, Math.ceil((D2_ANIMATION_SPEED * (shiftBase - 1)) / d2ShapeshiftAnimRate(input)));
}

/** The two free hit-checks every Whirlwind opens with, in frames. */
export const D2_WHIRLWIND_STARTUP_CHECKS = [4, 8] as const;

export interface D2WhirlwindWeapon {
  weaponClass: D2WeaponClass;
  weaponIasPercent: number;
  weaponSpeedModifier: number;
}

export interface D2WhirlwindResult {
  startupChecks: readonly number[];
  /** Frames between sustained hit-checks after Frame 8. */
  sustainedFpa: number;
  /** Weapons whose hit-checks land together on each interval. */
  hitsPerCheck: number;
  sustainedHitsPerSecond: number;
  handFpa: number[];
}

/** Barbarian normal attack action frames, the A1 length Whirlwind is built on. */
export const D2_BARBARIAN_A1_ACTION_FRAMES: Partial<Record<D2WeaponClass, number>> = {
  HTH: 6, "1HS": 7, "1HT": 7, "2HS": 8, "2HT": 9, STF: 9,
};

/** Pre-2.4.3 Whirlwind's step table, in FPA for a `WIAS - WSM` difference. */
export function d2LegacyWhirlwindFpa(
  weaponIasPercent: number,
  weaponSpeedModifier: number,
  twoHandedNonSword: boolean,
): number {
  const diff = weaponIasPercent - weaponSpeedModifier;
  if (twoHandedNonSword) {
    if (diff >= 59) return 4;
    if (diff >= 27) return 6;
    if (diff >= 8) return 8;
    if (diff >= -4) return 10;
    if (diff >= -17) return 12;
    return 14;
  }
  if (diff >= 34) return 4;
  if (diff >= 27) return 6;
  if (diff >= 6) return 8;
  if (diff >= -10) return 10;
  if (diff >= -12) return 12;
  return 14;
}

/**
 * Whirlwind's schedule: two free checks at frames 4 and 8, then one check every
 * `WW_FPA` frames. D2R builds FPA from the barbarian's A1 action frame and every
 * IAS source (minus slows); Legacy reads only `WIAS - WSM` off a step table and
 * ignores off-weapon IAS, skill IAS and slows entirely. Dual wield averages the
 * hands and rounds up.
 */
export function d2WhirlwindFpa(
  weapons: readonly D2WhirlwindWeapon[],
  offWeaponIasPercent = 0,
  skillIasPercent = 0,
  slowPercent = 0,
  ruleset: D2Ruleset = "D2R",
): D2WhirlwindResult {
  const hands = weapons.length ? weapons : [{ weaponClass: "HTH" as D2WeaponClass, weaponIasPercent: 0, weaponSpeedModifier: 0 }];
  const offWeaponIas = Math.max(0, offWeaponIasPercent);
  const handFpa = hands.map((weapon) => {
    if (ruleset === "LEGACY") {
      const twoHandedNonSword = weapon.weaponClass === "2HT" || weapon.weaponClass === "STF";
      return d2LegacyWhirlwindFpa(weapon.weaponIasPercent, weapon.weaponSpeedModifier, twoHandedNonSword);
    }
    const actionFrame = D2_BARBARIAN_A1_ACTION_FRAMES[weapon.weaponClass] ?? 7;
    const eias = d2GearIasCurve(weapon.weaponIasPercent + offWeaponIas)
      + skillIasPercent - weapon.weaponSpeedModifier - slowPercent;
    const rate = Math.floor(D2_ANIMATION_SPEED * d2ClampRateMultiplier(100 + eias, 175) / 100);
    return Math.max(4, Math.ceil((D2_ANIMATION_SPEED * actionFrame) / Math.max(1, rate)));
  });
  const sustainedFpa = Math.max(4, Math.ceil(handFpa.reduce((sum, value) => sum + value, 0) / handFpa.length));
  return {
    startupChecks: D2_WHIRLWIND_STARTUP_CHECKS,
    sustainedFpa,
    hitsPerCheck: hands.length,
    sustainedHitsPerSecond: Math.round((hands.length * D2_FRAMES_PER_SECOND / sustainedFpa) * 100) / 100,
    handFpa,
  };
}

/** Werewolf Fury's rollback, on the form's own animation rate. */
export function d2ShapeshiftRollback(input: D2ShapeshiftSpeedInput, hits = 5): D2MultiHitFrames {
  return d2RollbackHitFramesAtRate({
    startingFrame: 0,
    actionFrame: D2_SHAPESHIFT_ACTION_FRAME[input.form],
    rollbackFrame: 0,
    framesPerDirection: D2_SHAPESHIFT_BASE_FRAMES[input.form],
  }, hits, d2ShapeshiftAnimRate(input));
}

/**
 * Hit recovery and block recovery run the same diminishing-returns integer
 * formula as casting: `EStat = min(floor(120*g/(120+g)) + skill, 75)`, then
 * `ceil(256*BaseFrames / floor(256*(100+EStat)/100)) - 1`. The published
 * per-class step tables are the authority on what that produces, so the
 * breakpoints below are used directly and the formula stays available as a
 * helper for spot checks.
 */
export function d2RecoveryFramesFromStat(baseFrames: number, gearStatPercent: number, skillEffectiveBonus = 0): number {
  const estate = Math.min(d2GearIasCurve(Math.max(0, gearStatPercent)) + skillEffectiveBonus, 75);
  const rate = Math.floor(D2_ANIMATION_SPEED * (100 + estate) / 100);
  return Math.max(1, Math.ceil((D2_ANIMATION_SPEED * baseFrames) / Math.max(1, rate)) - 1);
}

export function d2SorceressHitRecoveryFrames(gearStatPercent: number): number {
  const estate = Math.min(d2GearIasCurve(Math.max(0, gearStatPercent)), 75);
  const rate = Math.floor(D2_ANIMATION_SPEED * (100 + estate) / 100);
  return Math.max(1, Math.ceil(D2_ANIMATION_SPEED * D2_FHR_BASE_FRAMES.sorceress / Math.max(1, rate)));
}

/** Ascending `[gear percent, frames]` breakpoints; the last reached step wins. */
type D2FramesTable = readonly (readonly [number, number])[];

function d2FramesAt(table: D2FramesTable, gearPercent: number): number {
  const gear = Math.max(0, gearPercent);
  let frames = table[0][1];
  for (const [threshold, value] of table) {
    if (gear >= threshold) frames = value;
    else break;
  }
  return frames;
}

export type D2FhrProfile = "amazon" | "assassin" | "barbarian" | "druidHuman1h" | "druidHuman2h"
  | "druidWerewolf" | "druidWerebear" | "necromancerHuman" | "necromancerVampire" | "paladin1hs"
  | "paladinOther" | "sorceress";

export const D2_FHR_BASE_FRAMES: Record<D2FhrProfile, number> = {
  amazon: 11,
  assassin: 9,
  barbarian: 9,
  druidHuman1h: 14,
  druidHuman2h: 13,
  druidWerewolf: 7,
  druidWerebear: 13,
  necromancerHuman: 13,
  necromancerVampire: 15,
  paladin1hs: 9,
  paladinOther: 13,
  sorceress: 15,
};

export const D2_FHR_TABLES: Record<D2FhrProfile, D2FramesTable> = {
  amazon: [[0, 11], [6, 10], [13, 9], [20, 8], [32, 7], [52, 6], [86, 5], [174, 4], [600, 3]],
  assassin: [[0, 9], [7, 8], [15, 7], [27, 6], [48, 5], [86, 4], [200, 3]],
  barbarian: [[0, 9], [7, 8], [15, 7], [27, 6], [48, 5], [86, 4], [200, 3]],
  druidHuman1h: [[0, 13], [3, 12], [7, 11], [13, 10], [19, 9], [29, 8], [42, 7], [63, 6], [99, 5], [174, 4], [456, 3]],
  druidHuman2h: [[0, 12], [5, 11], [10, 10], [16, 9], [26, 8], [39, 7], [56, 6], [86, 5], [152, 4], [377, 3]],
  druidWerewolf: [[0, 8], [9, 7], [20, 6], [42, 5], [86, 4]],
  druidWerebear: [[0, 12], [5, 11], [10, 10], [16, 9], [24, 8], [37, 7], [54, 6], [86, 5], [152, 4], [360, 3]],
  necromancerHuman: [[0, 12], [5, 11], [10, 10], [16, 9], [26, 8], [39, 7], [56, 6], [86, 5], [152, 4], [377, 3]],
  necromancerVampire: [[0, 15], [2, 14], [6, 13], [10, 12], [16, 11], [24, 10], [34, 9], [48, 8], [72, 7], [117, 6], [208, 5]],
  paladin1hs: [[0, 9], [7, 8], [15, 7], [27, 6], [48, 5], [86, 4], [200, 3]],
  paladinOther: [[0, 12], [5, 11], [10, 10], [16, 9], [26, 8], [39, 7], [56, 6], [86, 5], [152, 4], [377, 3]],
  sorceress: [[0, 15], [5, 14], [9, 13], [14, 12], [20, 11], [30, 10], [42, 9], [60, 8], [86, 7], [142, 6], [280, 5]],
};

export type D2FbrProfile = "amazon1h" | "amazon2h" | "assassin" | "barbarian" | "druidHuman"
  | "druidWerewolf" | "druidWerebear" | "necromancerHuman" | "necromancerVampire" | "paladin" | "sorceress";

export const D2_FBR_BASE_FRAMES: Record<D2FbrProfile, number> = {
  amazon1h: 5,
  amazon2h: 17,
  assassin: 5,
  barbarian: 7,
  druidHuman: 11,
  druidWerewolf: 9,
  druidWerebear: 12,
  necromancerHuman: 11,
  necromancerVampire: 15,
  paladin: 5,
  sorceress: 9,
};

export const D2_FBR_TABLES: Record<D2FbrProfile, D2FramesTable> = {
  amazon1h: [[0, 5], [13, 4], [32, 3], [86, 2], [600, 1]],
  amazon2h: [[0, 13], [20, 12], [29, 11], [40, 10], [56, 9], [80, 8], [120, 7], [200, 6], [480, 5]],
  assassin: [[0, 5], [13, 4], [32, 3], [86, 2], [600, 1]],
  barbarian: [[0, 7], [9, 6], [20, 5], [42, 4], [86, 3], [280, 2]],
  druidHuman: [[0, 11], [6, 10], [13, 9], [20, 8], [32, 7], [52, 6], [86, 5], [174, 4], [600, 3]],
  druidWerewolf: [[0, 9], [7, 8], [15, 7], [27, 6], [48, 5], [86, 4], [200, 3]],
  druidWerebear: [[0, 12], [5, 11], [10, 10], [16, 9], [27, 8], [40, 7], [65, 6], [109, 5], [223, 4]],
  necromancerHuman: [[0, 11], [6, 10], [13, 9], [20, 8], [32, 7], [52, 6], [86, 5], [174, 4], [600, 3]],
  necromancerVampire: [[0, 15], [15, 11], [23, 10], [35, 9], [52, 8], [78, 7], [117, 6], [194, 5], [420, 4]],
  paladin: [[0, 5], [13, 4], [32, 3], [86, 2], [600, 1]],
  sorceress: [[0, 9], [7, 8], [15, 7], [27, 6], [48, 5], [86, 4], [200, 3]],
};

/** Holy Shield's +50 effective FBR is already folded into this table. */
export const D2_PALADIN_HOLY_SHIELD_FBR: D2FramesTable = [[0, 2], [86, 1]];

export function d2FhrFrames(profile: D2FhrProfile, gearFhrPercent: number): number {
  return d2FramesAt(D2_FHR_TABLES[profile], gearFhrPercent);
}

export function d2FbrFrames(profile: D2FbrProfile, gearFbrPercent: number, holyShield = false): number {
  if (profile === "paladin" && holyShield) return d2FramesAt(D2_PALADIN_HOLY_SHIELD_FBR, gearFbrPercent);
  return d2FramesAt(D2_FBR_TABLES[profile], gearFbrPercent);
}
