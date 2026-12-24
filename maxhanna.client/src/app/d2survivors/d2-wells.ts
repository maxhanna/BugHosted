/**
 * Diablo II Wells (objects.txt row Fountain 1, token F3): rechargeable
 * recovery objects wired to OperateFn 22, PopulateFn 8, and InitFn 16.
 * They are never loot containers and never grant shrine buffs.
 */

export type WellMode = "filled" | "depleted";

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
  unit.hp = Math.min(unit.maxHp, unit.maxHp);
  unit.poisoned = false;
  unit.cursed = false;
}

/** OperateFn 22: one drink restores life/mana/stamina and cleanses poison/curse. */
export function operateWell(well: WellInstance, player: WellPlayer, _dt = 0): WellDrinkResult {
  if (well.charges <= 0 || well.mode !== "filled") {
    return { used: false, depletedNow: false, chargesLeft: well.charges };
  }
  player.hp = player.maxHp;
  player.mana = player.maxMana;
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
