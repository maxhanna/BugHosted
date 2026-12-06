import {
  d2AttackFrames,
  d2CastFrames,
  d2FbrFrames,
  d2FhrFrames,
  d2MultiHitFrames,
  type D2AttackClass,
  type D2CastProfile,
  type D2FbrProfile,
  type D2FhrProfile,
  type D2MultiHitFrames,
  type D2RollbackSkill,
  type D2WeaponClass,
} from "./d2-action-speed";

/**
 * Stats only matter once they cross an integer frame threshold, so the solver
 * works backwards to the exact floor of the current tier (the stat that is
 * being wasted) and forwards to the next tiers (what a jewel or charm buys).
 */
export interface D2BreakpointStep {
  /** Total stat required to hit this breakpoint. */
  threshold: number;
  /** Extra stat needed from the current gear. */
  additionalNeeded: number;
  frames: number;
  /** e.g. "8f" or "9/5/5/5/9". */
  notation: string;
  actionsPerSecond: number;
}

export interface D2BuildAuditReport {
  statName: string;
  currentStat: number;
  currentFrames: number;
  currentNotation: string;
  /** Exact minimum stat that already reaches the current frame tier. */
  activeBreakpoint: number;
  /** Stat points above the active breakpoint, safe to drop. */
  excessStat: number;
  nextBreakpoints: D2BreakpointStep[];
}

export interface D2FrameEvaluation {
  frames: number;
  notation?: string;
  /** Hits per cycle, so multi-hit skills report their real actions a second. */
  hits?: number;
}

export type D2FrameEvaluator = (stat: number) => D2FrameEvaluation;

export function auditStatBreakpoints(
  statName: string,
  currentStat: number,
  evalFn: D2FrameEvaluator,
  maxSearch = 300,
  lookaheadTiers = 3,
): D2BuildAuditReport {
  const cache = new Map<number, { frames: number; notation: string; hits: number }>();
  const evaluate = (stat: number) => {
    const key = Math.max(0, Math.floor(stat));
    const cached = cache.get(key);
    if (cached) return cached;
    const raw = evalFn(key);
    const frames = Math.max(1, raw.frames);
    const resolved = {
      frames,
      notation: raw.notation ?? `${frames}f`,
      hits: raw.hits && raw.hits > 0 ? raw.hits : 1,
    };
    cache.set(key, resolved);
    return resolved;
  };

  const stat = Math.max(0, Math.floor(currentStat));
  const current = evaluate(stat);

  // Walk back while the previous point still lands in the same tier.
  let activeBreakpoint = stat;
  while (activeBreakpoint > 0 && evaluate(activeBreakpoint - 1).frames <= current.frames) {
    activeBreakpoint -= 1;
  }

  const upcoming: D2BreakpointStep[] = [];
  let lastFrames = current.frames;
  for (let test = stat + 1; test <= maxSearch && upcoming.length < lookaheadTiers; test += 1) {
    const tested = evaluate(test);
    if (tested.frames < lastFrames) {
      upcoming.push({
        threshold: test,
        additionalNeeded: test - stat,
        frames: tested.frames,
        notation: tested.notation,
        actionsPerSecond: Math.round((tested.hits * 25 / tested.frames) * 100) / 100,
      });
      lastFrames = tested.frames;
    }
  }

  return {
    statName,
    currentStat: stat,
    currentFrames: current.frames,
    currentNotation: current.notation,
    activeBreakpoint,
    excessStat: stat - activeBreakpoint,
    nextBreakpoints: upcoming,
  };
}

export function auditCastBreakpoints(
  profile: D2CastProfile,
  currentFasterCastPercent: number,
  maxSearch = 300,
  lookaheadTiers = 3,
): D2BuildAuditReport {
  return auditStatBreakpoints("FCR", currentFasterCastPercent,
    (fcr) => ({ frames: d2CastFrames(profile, fcr) }), maxSearch, lookaheadTiers);
}

export function auditAttackBreakpoints(
  attackClass: D2AttackClass,
  weaponClass: D2WeaponClass,
  currentGearIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
  maxSearch = 300,
  lookaheadTiers = 3,
): D2BuildAuditReport {
  return auditStatBreakpoints("Gear IAS", currentGearIasPercent,
    (ias) => ({ frames: d2AttackFrames(attackClass, weaponClass, ias, skillIasPercent, weaponSpeedModifier) }),
    maxSearch, lookaheadTiers);
}

export function auditHitRecoveryBreakpoints(
  profile: D2FhrProfile,
  currentFhrPercent: number,
  maxSearch = 600,
  lookaheadTiers = 3,
): D2BuildAuditReport {
  return auditStatBreakpoints("FHR", currentFhrPercent,
    (fhr) => ({ frames: d2FhrFrames(profile, fhr) }), maxSearch, lookaheadTiers);
}

export function auditBlockBreakpoints(
  profile: D2FbrProfile,
  currentFbrPercent: number,
  holyShield = false,
  maxSearch = 600,
  lookaheadTiers = 3,
): D2BuildAuditReport {
  return auditStatBreakpoints("FBR", currentFbrPercent,
    (fbr) => ({ frames: d2FbrFrames(profile, fbr, holyShield) }), maxSearch, lookaheadTiers);
}

/** The `start/followup.../end` notation a flurry is usually quoted with. */
export function d2MultiHitNotation(frames: D2MultiHitFrames, hits: number): string {
  const total = Math.max(1, Math.floor(hits));
  const parts = [frames.startFrames];
  for (let blow = 0; blow < total - 2; blow += 1) parts.push(frames.followupFrames);
  if (total > 1) parts.push(frames.endFrames);
  return parts.join("/");
}

export function auditMultiHitBreakpoints(
  skill: D2RollbackSkill | "Jab",
  weaponClass: D2WeaponClass,
  hits: number,
  currentGearIasPercent: number,
  skillIasPercent = 0,
  weaponSpeedModifier = 0,
  maxSearch = 300,
  lookaheadTiers = 3,
): D2BuildAuditReport {
  return auditStatBreakpoints(`${skill} IAS`, currentGearIasPercent, (ias) => {
    const frames = d2MultiHitFrames(skill, weaponClass, hits, ias, skillIasPercent, weaponSpeedModifier);
    return { frames: frames.totalFrames, notation: d2MultiHitNotation(frames, hits), hits };
  }, maxSearch, lookaheadTiers);
}

/** Standard upgrades a build can slot, as `[label, stat]` pairs. */
export const D2_SOCKET_UPGRADE_TOKENS: Record<string, readonly (readonly [string, number])[]> = {
  IAS: [
    ["15% IAS Jewel", 15],
    ["Shael Rune (Weapon +20%)", 20],
    ["10% IAS Gloves/Belt", 10],
    ["20% IAS Gloves/Amulet", 20],
  ],
  FCR: [
    ["10% FCR Ring/Amulet", 10],
    ["15% FCR Crafted Amulet", 15],
    ["20% FCR Circlet/Gloves/Belt/Amulet", 20],
    ["25%-35% Spirit Shield Roll (+5% step)", 5],
  ],
  FHR: [
    ["5% FHR Small Charm", 5],
    ["12% FHR Grand Charm", 12],
    ["Shael Rune (Armor/Helm/Shield +20%)", 20],
  ],
  FBR: [
    ["Shael Rune (Shield +20%)", 20],
    ["15% FBR Jewel", 15],
  ],
};

/**
 * Fewest slots first, then least waste, of the standard tokens that meet
 * `targetAdditional`. `null` when no combination fits the slot budget.
 */
export function suggestSocketCharmCombo(
  targetAdditional: number,
  statType: string,
  maxSlots = 4,
): string[] | null {
  if (targetAdditional <= 0) return [];
  const tokens = D2_SOCKET_UPGRADE_TOKENS[statType] ?? [];
  if (!tokens.length) return null;

  let bestCombo: string[] | null = null;
  let bestSlots = Number.POSITIVE_INFINITY;
  let bestWaste = Number.POSITIVE_INFINITY;
  const chosen: string[] = [];

  const search = (index: number, total: number): void => {
    if (total >= targetAdditional) {
      const waste = total - targetAdditional;
      if (chosen.length < bestSlots || (chosen.length === bestSlots && waste < bestWaste)) {
        bestSlots = chosen.length;
        bestWaste = waste;
        bestCombo = [...chosen];
      }
      return;
    }
    if (chosen.length >= maxSlots || index >= tokens.length) return;
    const [name, value] = tokens[index];
    // Any number of the same token, then the next one.
    chosen.push(name);
    search(index, total + value);
    chosen.pop();
    search(index + 1, total);
  };
  search(0, 0);
  return bestCombo;
}
