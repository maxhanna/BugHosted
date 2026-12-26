/**
 * Diablo II Wells (objects.txt row Fountain 1, token F3): rechargeable
 * recovery objects wired to OperateFn 22, PopulateFn 8, and InitFn 16.
 * They are never loot containers and never grant shrine buffs.
 */

export type WellMode = "filled" | "depleted";

export type WellAreaType = "town" | "sewer" | "tomb" | "iceCave" | "temple";

export const WELLS_PER_AREA = 3;

/** Pick the well style from the area's name and type. */
export function wellAreaTypeForArea(areaName: string): WellAreaType | null {
  const name = (areaName ?? "").toLowerCase();
  if (!name) return null;
  if (/rogue encampment|lut gholein|kurast docks|pandemonium fortress|harrogath|^tristram$/.test(name)) return "town";
  if (/crystalline|frozen|glacial|ice cave|ancients' way|arreat|frigid highlands|bloody foothills/.test(name)) return "iceCave";
  if (/temple|cathedral|cloister|monastery|barracks|palace|harem|arcane sanctuary|lower kurast|kurast bazaar|upper kurast|kurast causeway|travincal|chaos sanctuary|halls of vaught|worldstone keep|throne of destruction|forgotten tower/.test(name)) return "temple";
  if (/tomb|burial grounds|crypt|mausoleum|halls of the dead|catacombs/.test(name)) return "tomb";
  if (/sewer|maggot lair|underground passage|the hole|jail|tower cellar|flayer dungeon|durance of hate/.test(name)) return "sewer";
  return null;
}

/** Towns have healers and no healing wells. */
export function healingWellsAllowedInArea(areaName: string): boolean {
  return wellAreaTypeForArea(areaName) !== "town";
}

export interface WellDef {
  readonly kind: "well";
  readonly operateFn: 22;
  readonly populateFn: 8;
  readonly initFn: 16;
  readonly maxCharges: number;
  readonly rechargeSeconds: number;
  readonly lockable: false;
  readonly preOperate: false;
  readonly hasCollision: true;
  readonly hasCollisionWhenClosed: true;
  readonly trapType: null;
}

export interface WellInstance {
  mode: WellMode;
  charges: number;
  rechargeTimer: number;
  readonly collision: boolean;
}

export interface SavedWellState {
  mode: WellMode;
  charges: number;
  rechargeTimer: number;
}

export const WELL_DEF: WellDef = {
  kind: "well",
  operateFn: 22,
  populateFn: 8,
  initFn: 16,
  maxCharges: 2,
  rechargeSeconds: 20,
  lockable: false,
  preOperate: false,
  hasCollision: true,
  hasCollisionWhenClosed: true,
  trapType: null,
};

export interface WellUnit {
  hp: number;
  maxHp: number;
  alive?: boolean;
  poisoned?: boolean;
  cursed?: boolean;
}

export interface WellPlayer extends WellUnit {
  mana: number;
  maxMana: number;
  stamina: number;
  maxStamina: number;
  mercenary?: WellUnit | null;
  minions?: readonly WellUnit[];
}

export interface WellDrinkResult {
  readonly used: boolean;
  readonly depletedNow: boolean;
  readonly chargesLeft: number;
}

/** InitFn 16: start full, filled, and solid. No lock, trap, or PreOperate roll. */
export function initWell(def: WellDef): WellInstance {
  return {
    mode: "filled",
    charges: def.maxCharges,
    rechargeTimer: 0,
    collision: def.hasCollision,
  };
}

function healUnit(unit: WellUnit): void {
  if (unit.alive === false) return;
  unit.hp = Math.min(unit.maxHp, unit.hp + 0.5 * unit.maxHp);
  unit.poisoned = false;
  unit.cursed = false;
}

/** OperateFn 22: one drink restores up to half max life and mana, half stamina, and cleanses poison/curse. */
export function operateWell(well: WellInstance, player: WellPlayer, _dt = 0): WellDrinkResult {
  if (well.charges <= 0 || well.mode !== "filled") {
    return { used: false, depletedNow: false, chargesLeft: well.charges };
  }
  player.hp = Math.min(player.maxHp, player.hp + 0.5 * player.maxHp);
  player.mana = Math.min(player.maxMana, player.mana + 0.5 * player.maxMana);
  player.stamina = Math.min(player.maxStamina, player.stamina + 0.5 * player.maxStamina);
  player.poisoned = false;
  player.cursed = false;
  if (player.mercenary && player.mercenary.alive !== false) healUnit(player.mercenary);
  for (const minion of player.minions ?? []) healUnit(minion);
  well.charges -= 1;
  let depletedNow = false;
  if (well.charges <= 0) {
    well.charges = 0;
    well.mode = "depleted";
    well.rechargeTimer = WELL_DEF.rechargeSeconds;
    depletedNow = true;
  }
  return { used: true, depletedNow, chargesLeft: well.charges };
}

/** Tick hook: refill the well after its recharge timer reaches zero. */
export function tickWell(well: WellInstance, def: WellDef, dt: number): boolean {
  if (well.mode !== "depleted") return false;
  well.rechargeTimer -= dt;
  if (well.rechargeTimer > 0) return false;
  well.charges = def.maxCharges;
  well.rechargeTimer = 0;
  well.mode = "filled";
  return true;
}

/** Save the charges and recharge timer for one area's well. */
export function snapshotWellState(well: WellInstance): SavedWellState {
  return {
    mode: well.mode,
    charges: well.charges,
    rechargeTimer: well.rechargeTimer,
  };
}

/** Restore one area's well from saved data, keeping it inside the well limits. */
export function restoreWellState(raw: unknown, def: WellDef = WELL_DEF): WellInstance | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const saved = raw as Record<string, unknown>;
  const rawCharges = typeof saved["charges"] === "number" && Number.isFinite(saved["charges"])
    ? Math.floor(saved["charges"] as number)
    : def.maxCharges;
  const charges = Math.max(0, Math.min(def.maxCharges, rawCharges));
  const rawTimer = typeof saved["rechargeTimer"] === "number" && Number.isFinite(saved["rechargeTimer"])
    ? saved["rechargeTimer"] as number
    : 0;
  const rechargeTimer = Math.max(0, Math.min(def.rechargeSeconds, rawTimer));
  if (saved["mode"] === "depleted" && charges <= 0 && rechargeTimer > 0) {
    return { mode: "depleted", charges: 0, rechargeTimer, collision: def.hasCollision };
  }
  return {
    mode: "filled",
    charges: charges > 0 ? charges : def.maxCharges,
    rechargeTimer: 0,
    collision: def.hasCollision,
  };
}
