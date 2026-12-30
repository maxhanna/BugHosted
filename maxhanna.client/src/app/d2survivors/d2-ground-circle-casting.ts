/**
 * Shared RANGED_TARGET_OR_POINT ground-circle casting pipeline.
 *
 * All in-scope ground-target skills share the same 25 FPS simulation clock,
 * ray-clamped caster-to-cursor resolver, full-circle membership test and
 * center-origin line-of-sight gate. What happens after placement is kept in
 * the GroundEffectPolicy union so caster zones, target debuffs and timed
 * hazards never cross-contaminate overwrite or cooldown rules.
 */

export const D2_SIMULATION_FPS = 25;
export const D2_SIMULATION_FRAME_SECONDS = 1 / D2_SIMULATION_FPS;
export const GROUND_CAST_PX_PER_YARD = 20;
export const DEFAULT_MAX_CAST_DISTANCE_YARDS = 17;

export const APOCALYPSE_CAST_DELAY_FRAMES = 45;
export const METEOR_CAST_DELAY_FRAMES = 30;
export const BLIZZARD_CAST_DELAY_FRAMES = 45;
export const BLIZZARD_DURATION_FRAMES = 100;
export const ABYSS_COLLAPSE_DELAY_FRAMES = 50;

export type GroundEffectPolicy =
  | {
      kind: "CASTER_ZONE_REPLACE";
      maxActivePerCaster: 1;
    }
  | {
      kind: "TARGET_DEBUFF_REPLACE";
      maxActivePerTarget: 1;
      unoverridableBy?: readonly string[];
      unoverridableOnceApplied?: boolean;
      blockRefreshWhileActive?: boolean;
    }
  | {
      kind: "TIMED_GROUND_HAZARD";
      castingDelayFrames: number;
      sharesCooldown: false;
    };

export interface GroundCircleSkillSpec {
  skillId: string;
  castType: "RANGED_TARGET_OR_POINT";
  maxCastDistanceYards: number;
  getRadiusYards: (lvl: number) => number;
  getManaCost: (lvl: number) => number;
  policy: GroundEffectPolicy;
  /** Optional duration callback for timed zones and curses (in simulation frames). */
  getDurationFrames?: (lvl: number) => number;
}

export interface GroundPoint {
  x: number;
  y: number;
}

export function d2FramesToSeconds(frames: number): number {
  return Math.max(0, frames) * D2_SIMULATION_FRAME_SECONDS;
}

export function d2SecondsToFrames(seconds: number): number {
  return Math.max(0, seconds) / D2_SIMULATION_FRAME_SECONDS;
}

/**
 * Resolve a ground target along the caster-to-cursor ray. If the cursor is
 * beyond maxCastDistanceYards, clamp the point to the edge of that range.
 */
export function clampGroundTarget(
  caster: GroundPoint,
  cursor: GroundPoint,
  maxCastDistanceYards = DEFAULT_MAX_CAST_DISTANCE_YARDS,
  pixelsPerYard = GROUND_CAST_PX_PER_YARD,
): GroundPoint {
  const deltaX = cursor.x - caster.x;
  const deltaY = cursor.y - caster.y;
  const distance = Math.hypot(deltaX, deltaY);
  const maxDistance = Math.max(0, maxCastDistanceYards) * pixelsPerYard;
  if (!(distance > maxDistance) || distance <= 0) {
    return { x: cursor.x, y: cursor.y };
  }
  const scale = maxDistance / distance;
  return {
    x: caster.x + deltaX * scale,
    y: caster.y + deltaY * scale,
  };
}

/** Full-circle membership test, never limited to decorative geometry. */
export function isPointInGroundCircle(
  point: GroundPoint,
  center: GroundPoint,
  radiusYards: number,
  pixelsPerYard = GROUND_CAST_PX_PER_YARD,
): boolean {
  const radius = Math.max(0, radiusYards) * pixelsPerYard;
  return Math.hypot(point.x - center.x, point.y - center.y) <= radius;
}

export const pointInGroundCircle = isPointInGroundCircle;
export const groundCircleContains = isPointInGroundCircle;

export interface GroundCircleFilterOptions<T extends GroundPoint> {
  pixelsPerYard?: number;
  /** Center-origin line-of-sight predicate. Omit to keep every in-circle unit. */
  lineOfSight?: (center: GroundPoint, target: T) => boolean;
}

/** Filter candidates by full-circle membership and an optional center LoS gate. */
export function filterGroundCircleTargets<T extends GroundPoint>(
  candidates: readonly T[],
  center: GroundPoint,
  radiusYards: number,
  options: GroundCircleFilterOptions<T> = {},
): T[] {
  const pixelsPerYard = options.pixelsPerYard ?? GROUND_CAST_PX_PER_YARD;
  return candidates.filter((candidate) => {
    if (!isPointInGroundCircle(candidate, center, radiusYards, pixelsPerYard)) return false;
    if (options.lineOfSight && !options.lineOfSight(center, candidate)) return false;
    return true;
  });
}

const CURSE_RADIUS_YARDS: Readonly<Record<string, readonly number[]>> = {
  "Amplify Damage": [2, 2.6, 3.3, 4, 4.6, 5.3, 6, 6.6, 7.3, 8, 8.6, 9.3, 10, 10.6, 11.3, 12, 12.6, 13.3, 14, 14.6],
  "Dim Vision": [2.6, 3.3, 4, 4.6, 5.3, 6, 6.6, 7.3, 8, 8.6, 9.3, 10, 10.6, 11.3, 12, 12.6, 13.3, 14, 14.6, 15.3],
  Weaken: [6, 6.6, 7.3, 8, 8.6, 9.3, 10, 10.6, 11.3, 12, 12.6, 13.3, 14, 14.6, 15.3, 16, 16.6, 17.3, 18, 18.6],
  Confuse: [4, 4.6, 5.3, 6, 6.6, 7.3, 8, 8.6, 9.3, 10, 10.6, 11.3, 12, 12.6, 13.3, 14, 14.6, 15.3, 16, 16.6],
  "Life Tap": [2.6, 3.3, 4, 4.6, 5.3, 6, 6.6, 7.3, 8, 8.6, 9.3, 10, 10.6, 11.3, 12, 12.6, 13.3, 14, 14.6, 15.3],
  Decrepify: [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  "Lower Resist": [4.6, 5.3, 6, 6.6, 7.3, 8, 8.6, 9.3, 10, 10.6, 11.3, 12, 12.6, 13.3, 14, 14.6, 15.3, 16, 16.6, 17.3],
};

const CURSE_FIXED_RADIUS_YARDS: Readonly<Record<string, number>> = {
  "Iron Maiden": 4.6,
  Terror: 2.6,
  Attract: 6,
};

const CURSE_DURATION_SECONDS: Readonly<Record<string, readonly number[]>> = {
  "Amplify Damage": [8, 11, 14, 17, 20, 23, 26, 29, 32, 35, 38, 41, 44, 47, 50, 53, 56, 59, 62, 65],
  "Dim Vision": [7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39, 41, 43, 45],
  Weaken: [14, 16.4, 18.8, 21.2, 23.6, 26, 28.4, 30.8, 33.2, 35.6, 38, 40.4, 42.8, 45.2, 47.6, 50, 52.4, 54.8, 57.2, 59.6],
  "Iron Maiden": [12, 14.4, 16.8, 19.2, 21.6, 24, 26.4, 28.8, 31.2, 33.6, 36, 38.4, 40.8, 43.2, 45.6, 48, 50.4, 52.8, 55.2, 57.6],
  Terror: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27],
  Confuse: [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48],
  "Life Tap": [16, 18.4, 20.8, 23.2, 25.6, 28, 30.4, 32.8, 35.2, 37.6, 40, 42.4, 44.8, 47.2, 49.6, 52, 54.4, 56.8, 59.2, 61.6],
  Attract: [12, 15.6, 19.2, 22.8, 26.4, 30, 33.6, 37.2, 40.8, 44.4, 48, 51.6, 55.2, 58.8, 62.4, 66, 69.6, 73.2, 76.8, 80.4],
  Decrepify: [4, 4.6, 5.2, 5.8, 6.4, 7, 7.6, 8.2, 8.8, 9.4, 10, 10.6, 11.2, 11.8, 12.4, 13, 13.6, 14.2, 14.8, 15.4],
  "Lower Resist": [20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58],
};

const CURSE_MANA_COST: Readonly<Record<string, number>> = {
  "Amplify Damage": 6,
  "Dim Vision": 9,
  Weaken: 8,
  "Iron Maiden": 14,
  Terror: 11,
  Confuse: 13,
  "Life Tap": 15,
  Attract: 17,
  Decrepify: 19,
  "Lower Resist": 21,
};

const rankIndex = (lvl: number, table: readonly unknown[]): number =>
  Math.min(table.length - 1, Math.max(0, Math.floor(lvl) - 1));

const curseRadius = (skillId: string) => (lvl: number): number => {
  const fixed = CURSE_FIXED_RADIUS_YARDS[skillId];
  if (fixed !== undefined) return fixed;
  const table = CURSE_RADIUS_YARDS[skillId];
  return table ? table[rankIndex(lvl, table)] : 4;
};

const curseDurationFrames = (skillId: string) => (lvl: number): number => {
  const table = CURSE_DURATION_SECONDS[skillId];
  const seconds = table ? table[rankIndex(lvl, table)] : 8;
  return Math.round(seconds * D2_SIMULATION_FPS);
};

const CURSE_UNOVERRIDABLE_BY: readonly string[] = [
  "Terror", "Attract", "Taunt", "Grim Ward", "Hit Blinds Target",
];

const APOCALYPSE_RADIUS_YARDS = (lvl: number): number =>
  lvl >= 20 ? 17 : lvl >= 10 ? 15 : 13;

const SIGIL_RADIUS_YARDS = (lvl: number): number =>
  lvl >= 20 ? 8 : lvl >= 10 ? 6 : 4;

export const getApocalypseResistFireCutPercent = (lvl: number): number =>
  Math.min(40, 4 + Math.max(1, Math.floor(lvl)));

const CASTER_ZONE_POLICY: GroundEffectPolicy = {
  kind: "CASTER_ZONE_REPLACE",
  maxActivePerCaster: 1,
};

const TIMED_HAZARD_POLICY = (castingDelayFrames: number): GroundEffectPolicy => ({
  kind: "TIMED_GROUND_HAZARD",
  castingDelayFrames,
  sharesCooldown: false,
});

const TARGET_DEBUFF_POLICY = (overrides: Partial<Extract<GroundEffectPolicy, { kind: "TARGET_DEBUFF_REPLACE" }>> = {}): GroundEffectPolicy => ({
  kind: "TARGET_DEBUFF_REPLACE",
  maxActivePerTarget: 1,
  ...overrides,
});

const spec = (
  skillId: string,
  options: {
    radius: (lvl: number) => number;
    mana: (lvl: number) => number;
    policy: GroundEffectPolicy;
    durationFrames?: (lvl: number) => number;
    maxCastDistanceYards?: number;
  },
): GroundCircleSkillSpec => ({
  skillId,
  castType: "RANGED_TARGET_OR_POINT",
  maxCastDistanceYards: options.maxCastDistanceYards ?? DEFAULT_MAX_CAST_DISTANCE_YARDS,
  getRadiusYards: options.radius,
  getManaCost: options.mana,
  policy: options.policy,
  ...(options.durationFrames ? { getDurationFrames: options.durationFrames } : {}),
});

const CURSE_SKILL_IDS = [
  "Amplify Damage", "Dim Vision", "Weaken", "Iron Maiden", "Terror",
  "Confuse", "Life Tap", "Attract", "Decrepify", "Lower Resist",
] as const;

const curseSpecs: GroundCircleSkillSpec[] = CURSE_SKILL_IDS.map((skillId) =>
  spec(skillId, {
    radius: curseRadius(skillId),
    mana: () => CURSE_MANA_COST[skillId] ?? 0,
    durationFrames: curseDurationFrames(skillId),
    policy: TARGET_DEBUFF_POLICY(
      skillId === "Attract" ? { unoverridableOnceApplied: true } :
      skillId === "Confuse" ? {
        unoverridableBy: CURSE_UNOVERRIDABLE_BY,
        blockRefreshWhileActive: true,
      } : {},
    ),
  }),
);

const sigilSpec = (skillId: string, mana: (lvl: number) => number): GroundCircleSkillSpec =>
  spec(skillId, {
    radius: SIGIL_RADIUS_YARDS,
    mana,
    durationFrames: (lvl) => (4 + Math.max(1, Math.floor(lvl))) * D2_SIMULATION_FPS,
    policy: CASTER_ZONE_POLICY,
  });

export const GROUND_CIRCLE_SKILL_SPECS: readonly GroundCircleSkillSpec[] = [
  spec("Apocalypse", {
    radius: APOCALYPSE_RADIUS_YARDS,
    mana: (lvl) => 31 + Math.max(1, Math.floor(lvl)),
    policy: TIMED_HAZARD_POLICY(APOCALYPSE_CAST_DELAY_FRAMES),
  }),
  sigilSpec("Sigil Lethargy", () => 4),
  sigilSpec("Sigil Rancor", () => 12),
  sigilSpec("Sigil Death", (lvl) => 9.5 + Math.max(1, Math.floor(lvl)) * 0.5),
  spec("Abyss", {
    radius: () => 7,
    mana: (lvl) => 22 + Math.max(1, Math.floor(lvl)),
    policy: TIMED_HAZARD_POLICY(ABYSS_COLLAPSE_DELAY_FRAMES),
    durationFrames: () => ABYSS_COLLAPSE_DELAY_FRAMES,
  }),
  ...curseSpecs,
  spec("Meteor", {
    radius: () => 4,
    mana: (lvl) => 17 + Math.floor((Math.max(1, Math.floor(lvl)) - 1) / 2),
    policy: TIMED_HAZARD_POLICY(METEOR_CAST_DELAY_FRAMES),
  }),
  spec("Blizzard", {
    radius: () => 5.5,
    mana: () => 25,
    policy: TIMED_HAZARD_POLICY(BLIZZARD_CAST_DELAY_FRAMES),
    durationFrames: () => BLIZZARD_DURATION_FRAMES,
  }),
];

const SPECS_BY_KEY: ReadonlyMap<string, GroundCircleSkillSpec> = new Map(
  GROUND_CIRCLE_SKILL_SPECS.map((entry) => [entry.skillId.trim().toLowerCase(), entry] as const),
);

export const GROUND_CIRCLE_SKILL_IDS: readonly string[] = GROUND_CIRCLE_SKILL_SPECS.map((entry) => entry.skillId);
export const GROUND_CIRCLE_SKILL_SPECS_BY_ID: Readonly<Record<string, GroundCircleSkillSpec>> = Object.fromEntries(
  GROUND_CIRCLE_SKILL_SPECS.map((entry) => [entry.skillId, entry] as const),
);

/** Look up a shared spec by skill id. Case-insensitive. */
export function getGroundCircleSkillSpec(skillId: string | null | undefined): GroundCircleSkillSpec | undefined {
  if (!skillId) return undefined;
  return SPECS_BY_KEY.get(skillId.trim().toLowerCase());
}

export function isGroundCircleSkill(skillId: string | null | undefined): boolean {
  return getGroundCircleSkillSpec(skillId) !== undefined;
}

export function getGroundCircleDurationFrames(skillId: string, lvl: number): number | undefined {
  return getGroundCircleSkillSpec(skillId)?.getDurationFrames?.(lvl);
}

/**
 * Decide whether an incoming target debuff may replace or refresh the active
 * curse. The rule comes from the active debuff's policy: Attract cannot be
 * overridden once applied, and Confuse cannot be overridden by its listed
 * effects or refreshed while it lasts.
 */
export function canReplaceTargetDebuff(
  incomingSkill: string,
  activeSkill: string | null | undefined,
  activeRemainingFrames: number,
  specs: ReadonlyMap<string, GroundCircleSkillSpec> = SPECS_BY_KEY,
): boolean {
  if (!(activeRemainingFrames > 0) || !activeSkill) return true;
  const activeSpec = specs.get(activeSkill.trim().toLowerCase());
  const policy = activeSpec?.policy;
  if (!policy || policy.kind !== "TARGET_DEBUFF_REPLACE") return true;
  const incoming = incomingSkill.trim().toLowerCase();
  const active = activeSkill.trim().toLowerCase();
  if (policy.blockRefreshWhileActive && incoming === active) return false;
  if (policy.unoverridableBy?.some((name) => name.trim().toLowerCase() === incoming)) return false;
  if (policy.unoverridableOnceApplied && incoming !== active) return false;
  return true;
}

export const canApplyGroundDebuff = canReplaceTargetDebuff;
