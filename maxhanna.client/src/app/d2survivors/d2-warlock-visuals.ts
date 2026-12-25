import manifest from "../../assets/d2survivors/warlock_spell_visuals.json";

/** Shape of one resolved missile inside warlock_spell_visuals.json. */
export interface WarlockMissileVisual {
  key: string;
  found: boolean;
  id: number | null;
  name: string | null;
  initSteps: number;
  initSeconds: number;
  vel: number | null;
  range: string | null;
  loop: { enabled: boolean; start: number | null; stop: number | null };
  submissiles: Array<{ field: string; key: string; found: boolean }>;
  hd: {
    status: string;
    mappedName: string | null;
    jsonPath: string | null;
    weaponVariants: Record<string, string>;
    particleVariants: string[];
  };
}

export interface WarlockSpellVisual {
  id: number | null;
  name: string;
  displayName: string;
  stringKey: string;
  visualMissiles: string[];
  visualMissileSource: string;
  srvoverlay: string | null;
  overlay: { key: string; found: boolean; hdPath?: string | null } | null;
  lob: boolean;
  cltstfunc: number;
  cltdofunc: number;
  cltstopfunc: number;
  cltcalc1: string | null;
  cltcalc2: string | null;
  missiles: Record<string, WarlockMissileVisual>;
  relatedOverlays: string[];
  relatedOverlayParticles: string[];
}

interface WarlockVisualManifest {
  tickRate: number;
  skillCount: number;
  skills: WarlockSpellVisual[];
}

const MANIFEST = manifest as unknown as WarlockVisualManifest;
const BY_NAME = new Map<string, WarlockSpellVisual>(
  MANIFEST.skills.map((skill) => [skill.name, skill]),
);

export const WARLOCK_VISUAL_TICK_RATE = MANIFEST.tickRate;

export function warlockSpellVisual(name: string): WarlockSpellVisual | undefined {
  return BY_NAME.get(name);
}

export function warlockVisualMissile(name: string, key?: string): WarlockMissileVisual | undefined {
  const skill = BY_NAME.get(name);
  if (!skill) return undefined;
  const missileKey = key ?? skill.visualMissiles[0];
  return missileKey ? skill.missiles[missileKey] : undefined;
}

/** Number of attack_mirrored_blades overlay particles (D2R's visual mirror cap). */
export function warlockMirrorCopyLimit(): number {
  const skill = BY_NAME.get("Mirrored Blades");
  const overlayCount = skill?.relatedOverlayParticles.length ?? 0;
  const calc = Number.parseInt(skill?.cltcalc2 ?? "4", 10);
  return Math.max(1, overlayCount || (Number.isFinite(calc) ? calc + 1 : 5));
}

/** Missile InitSteps converted to seconds at D2R's 25 ticks/sec. */
export function warlockMissileInitSeconds(name: string, key?: string): number {
  return warlockVisualMissile(name, key)?.initSeconds ?? 0;
}

/**
 * Boomerang travel time derived from the resolved soaringstrike row's
 * Range/Vel, keeping the visual close to the runtime's tuned 0.34s echo.
 */
export function warlockEchoingTravelSeconds(): number {
  const missile = warlockVisualMissile("Echoing Strike");
  const range = Number.parseFloat(missile?.range ?? "") || 20;
  const velocity = missile?.vel || 24;
  return Math.max(0.26, Math.min(0.52, (range / velocity) * 0.4));
}

/** Resolve a weapon-family particle variant name (e.g. "sword", "dagger"). */
export function warlockWeaponVariant(skillName: string, weaponFamily: string): string | null {
  const skill = BY_NAME.get(skillName);
  if (!skill) return null;
  const family = weaponFamily === "javelin" ? "spear" : weaponFamily;
  for (const key of skill.visualMissiles) {
    const variant = skill.missiles[key]?.hd.weaponVariants[family];
    if (variant) return variant;
  }
  return null;
}
