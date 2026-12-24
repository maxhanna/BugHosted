/**
 * Diablo II style containers: a data-driven objects table with three lifecycle
 * hooks (PopulateFn, InitFn, OperateFn), indexed by table row. The `id` column
 * is documentation only and is never used for lookup.
 */

import {
  D2_ARMOR_STAND_TABLE, D2_WEAPON_RACK_TABLE, type D2RackItemRow,
} from "./d2-rack-tables.generated";

export type { D2RackItemRow } from "./d2-rack-tables.generated";

export const weaponTable: readonly D2RackItemRow[] = D2_WEAPON_RACK_TABLE;
export const armorTable: readonly D2RackItemRow[] = D2_ARMOR_STAND_TABLE;

export type ContainerKind =
  | "urn_jar_basket"
  | "barrel"
  | "exploding_barrel"
  | "casket"
  | "plain_chest"
  | "sparkly_chest"
  | "evil_urn"
  | "weapon_rack"
  | "armor_stand"
  | "bookshelf";

export type ContainerMode = "closed" | "opened" | "broken";

export type TrapType = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface ContainerDef {
  /** Documentation only. Lookups always use the table row index. */
  readonly id?: string;
  readonly kind: ContainerKind;
  readonly operateFn: number;
  readonly populateFn: number;
  readonly initFn?: number;
  readonly preOperate: boolean;
  readonly lockable: boolean;
  readonly hasCollisionWhenClosed: boolean;
  readonly treasureClass: string;
  /** Extra scenery prop variant, such as "rock" or "hollow_log". */
  readonly propVariant?: string;
  readonly evilUrn?: boolean;
  /** Weapons.txt rows for weapon racks. */
  readonly weaponTable?: readonly D2RackItemRow[];
  /** Armors.txt rows for armor stands. */
  readonly armorTable?: readonly D2RackItemRow[];
}

export interface ContainerRng {
  /** Inclusive integer roll in [min, max]. */
  int(min: number, max: number): number;
}

export function createContainerRng(random: () => number = Math.random): ContainerRng {
  return {
    int: (min: number, max: number): number =>
      min + Math.floor(random() * (max - min + 1)),
  };
}

/** Row indexes into CONTAINER_DEFS. */
export const CONTAINER_ROW = {
  LargeUrn: 0,
  Urn: 1,
  Crate: 2,
  Stash: 3,
  Corpse: 4,
  Basket: 5,
  Barrel: 6,
  BarrelExploding: 7,
  Casket: 8,
  Sarcophagus: 9,
  LargeChest: 10,
  SparklyChest: 11,
  EvilUrn: 12,
  PreOpenBarrel: 13,
  PreOpenCrate: 14,
  HollowLog: 15,
  WeaponRack: 16,
  ArmorStand: 17,
  Bookshelf: 18,
  LooseBoulder: 19,
  Rock: 20,
  CorpseProp: 21,
  Skeleton: 22,
  BonePile: 23,
  GooPile: 24,
  Cocoon: 25,
  ChaosSeal: 26,
} as const;

/**
 * The objects table. Row position is the identity. `id` mirrors the original
 * table's Id column for readers only and is never read by any lookup.
 */
export const CONTAINER_DEFS: readonly ContainerDef[] = [
  { id: "LargeUrn", kind: "urn_jar_basket", operateFn: 3, populateFn: 5, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "Urn", kind: "urn_jar_basket", operateFn: 3, populateFn: 1, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "Crate", kind: "urn_jar_basket", operateFn: 14, populateFn: 6, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "crate" },
  { id: "Stash", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "stash" },
  { id: "Corpse", kind: "urn_jar_basket", operateFn: 14, populateFn: 1, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "dead_body" },
  { id: "Basket", kind: "urn_jar_basket", operateFn: 14, populateFn: 6, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "basket" },
  { id: "Barrel", kind: "barrel", operateFn: 5, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "BarrelExploding", kind: "exploding_barrel", operateFn: 7, populateFn: 4, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "Casket", kind: "casket", operateFn: 1, populateFn: 1, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "Sarcophagus", kind: "casket", operateFn: 1, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "LargeChest", kind: "plain_chest", operateFn: 4, populateFn: 3, preOperate: false, lockable: true, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "SparklyChest", kind: "sparkly_chest", operateFn: 4, populateFn: 3, preOperate: false, lockable: true, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest C" },
  { id: "EvilUrn", kind: "evil_urn", operateFn: 68, populateFn: 3, initFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest C", evilUrn: true },
  { id: "PreOpenBarrel", kind: "barrel", operateFn: 5, populateFn: 4, preOperate: true, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "PreOpenCrate", kind: "urn_jar_basket", operateFn: 14, populateFn: 6, preOperate: true, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "HollowLog", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "hollow_log" },
  { id: "WeaponRack", kind: "weapon_rack", operateFn: 20, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "", weaponTable },
  { id: "ArmorStand", kind: "armor_stand", operateFn: 21, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "", armorTable },
  { id: "Bookshelf", kind: "bookshelf", operateFn: 22, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "" },
  { id: "LooseBoulder", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "loose_boulder" },
  { id: "Rock", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "rock" },
  { id: "CorpseProp", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "corpse" },
  { id: "Skeleton", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "skeleton" },
  { id: "BonePile", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "bone_pile" },
  { id: "GooPile", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "goo_pile" },
  { id: "Cocoon", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "cocoon" },
  { id: "ChaosSeal", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A", propVariant: "chaos_seal" },
];

/** Resolve a definition strictly by its row index in the table. */
export function containerDefAt(row: number): ContainerDef {
  if (!Number.isInteger(row) || row < 0 || row >= CONTAINER_DEFS.length) {
    throw new RangeError(`Container table row ${row} is out of range`);
  }
  return CONTAINER_DEFS[row]!;
}

/** Internal variant tables used by PopulateFn 1, 4, 5, and 6. */
const POPULATE_VARIANTS: Readonly<Record<ContainerKind, readonly number[]>> = {
  urn_jar_basket: [
    CONTAINER_ROW.LargeUrn, CONTAINER_ROW.Urn, CONTAINER_ROW.Crate, CONTAINER_ROW.Stash,
    CONTAINER_ROW.Corpse, CONTAINER_ROW.Basket, CONTAINER_ROW.HollowLog,
  ],
  barrel: [CONTAINER_ROW.Barrel, CONTAINER_ROW.BarrelExploding],
  exploding_barrel: [CONTAINER_ROW.BarrelExploding],
  casket: [CONTAINER_ROW.Casket, CONTAINER_ROW.Sarcophagus],
  plain_chest: [CONTAINER_ROW.LargeChest],
  sparkly_chest: [CONTAINER_ROW.SparklyChest],
  evil_urn: [CONTAINER_ROW.EvilUrn],
  weapon_rack: [CONTAINER_ROW.WeaponRack],
  armor_stand: [CONTAINER_ROW.ArmorStand],
  bookshelf: [CONTAINER_ROW.Bookshelf],
};

export interface ContainerSpawn {
  readonly defRow: number;
  readonly kind: ContainerKind;
  readonly x: number;
  readonly y: number;
  readonly groupKey: string;
}

/** Offsets for tightly adjacent groups in screen pixels. */
const CLUSTER_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0], [-24, 12], [24, 12], [0, 24],
];

/**
 * PopulateFn. Every grouping reads the row's populateFn value and returns the
 * concrete objects to create around an anchor.
 *   1 = one random variant from the internal table
 *   3 = one single non-adjacent copy
 *   4 = mixed cluster of normal and exploding barrels (spawner dummy removed)
 *   5 = one random urn
 *   6 = tightly adjacent copies
 */
export function populateContainers(
  defRow: number,
  anchor: { x: number; y: number },
  rng: ContainerRng,
  groupKey = `group:${defRow}:${Math.round(anchor.x)}:${Math.round(anchor.y)}`,
): ContainerSpawn[] {
  const def = containerDefAt(defRow);
  const spawn = (row: number, x: number, y: number): ContainerSpawn => {
    const picked = containerDefAt(row);
    return { defRow: row, kind: picked.kind, x, y, groupKey };
  };
  switch (def.populateFn) {
    case 1: {
      const variants = POPULATE_VARIANTS[def.kind];
      const row = variants[rng.int(0, variants.length - 1)]!;
      return [spawn(row, anchor.x, anchor.y)];
    }
    case 3:
      return [spawn(defRow, anchor.x, anchor.y)];
    case 4: {
      // A spawner dummy holds a normal barrel and an exploding barrel together.
      const normalCount = 1 + (rng.int(0, 1) ? 1 : 0);
      const rows = [CONTAINER_ROW.Barrel, CONTAINER_ROW.BarrelExploding];
      while (rows.length < normalCount + 1) rows.push(CONTAINER_ROW.Barrel);
      return rows.map((row, index) => {
        const offset = CLUSTER_OFFSETS[index % CLUSTER_OFFSETS.length]!;
        return spawn(row, anchor.x + offset[0], anchor.y + offset[1]);
      });
    }
    case 5: {
      const urns = POPULATE_VARIANTS.urn_jar_basket;
      const row = urns[rng.int(0, urns.length - 1)]!;
      return [spawn(row, anchor.x, anchor.y)];
    }
    case 6: {
      const count = 1 + rng.int(1, 2);
      return Array.from({ length: count }, (_, index) => {
        const offset = CLUSTER_OFFSETS[index % CLUSTER_OFFSETS.length]!;
        return spawn(defRow, anchor.x + offset[0], anchor.y + offset[1]);
      });
    }
    default:
      return [spawn(defRow, anchor.x, anchor.y)];
  }
}

export interface ContainerInstance {
  readonly kind: ContainerKind;
  readonly treasureClass: string;
  readonly evilUrn: boolean;
  /** True when placed inside a level entrance/exit no-spawn buffer. */
  nearLevelTransition: boolean;
  /** Area level for rack item level and eligibility. */
  areaLevel?: number;
  /** Current act for rack eligibility. */
  act?: number;
  mode: ContainerMode;
  locked: boolean;
  unitSeed?: number;
  trapType: TrapType | null;
  collision: boolean;
}

/** Traps that roll on creation for urns/jars/baskets, chests, and caskets. */
function rollsCreationTrap(kind: ContainerKind): boolean {
  return kind === "urn_jar_basket" || kind === "plain_chest"
    || kind === "sparkly_chest" || kind === "casket" || kind === "evil_urn";
}

/**
 * InitFn. Starts closed, rolls PreOperate (1-in-14), rolls traps, rolls locks,
 * and sets the initial collision flag.
 */
export function initContainer(
  def: ContainerDef,
  monLvl1: number,
  rng: ContainerRng,
  act = 1,
): ContainerInstance {
  const instance: ContainerInstance = {
    kind: def.kind,
    treasureClass: def.treasureClass,
    evilUrn: def.evilUrn === true,
    nearLevelTransition: false,
    areaLevel: monLvl1,
    act,
    mode: "closed",
    locked: false,
    trapType: null,
    collision: false,
  };
  if (def.preOperate && rng.int(0, 13) === 0) {
    instance.mode = "opened";
    instance.collision = false;
    return instance;
  }
  if (rollsCreationTrap(def.kind) && rng.int(0, 99) < Math.floor(monLvl1 / 8) + 5) {
    instance.trapType = rng.int(1, 8) as TrapType;
  }
  if (def.lockable && rng.int(0, 99) < Math.floor(monLvl1 / 2) + 8) {
    instance.locked = true;
    instance.unitSeed = rng.int(0, 0x7fffffff);
  }
  instance.collision = def.hasCollisionWhenClosed && instance.mode === "closed";
  return instance;
}

/** Tile collision state for closed containers. Keys are integer tile cells. */
export const CONTAINER_TILE_SIZE = 32;

export class ContainerCollisionGrid {
  private readonly blocked = new Set<string>();

  private key(tileX: number, tileY: number): string {
    return `${tileX},${tileY}`;
  }

  setTile(tileX: number, tileY: number, blocked: boolean): void {
    const key = this.key(tileX, tileY);
    if (blocked) this.blocked.add(key);
    else this.blocked.delete(key);
  }

  hasTile(tileX: number, tileY: number): boolean {
    return this.blocked.has(this.key(tileX, tileY));
  }

  clear(): void {
    this.blocked.clear();
  }

  get size(): number {
    return this.blocked.size;
  }
}

export function containerTileAt(x: number, y: number): { tileX: number; tileY: number } {
  return {
    tileX: Math.floor(x / CONTAINER_TILE_SIZE),
    tileY: Math.floor(y / CONTAINER_TILE_SIZE),
  };
}

/** Apply a container's collision flag to the tile grid. */
export function applyContainerCollision(
  grid: ContainerCollisionGrid,
  x: number,
  y: number,
  blocked: boolean,
): void {
  const tile = containerTileAt(x, y);
  grid.setTile(tile.tileX, tile.tileY, blocked);
}

export interface ContainerPlayer {
  /** Class id from the original tables; Assassin is 6. */
  classId: number;
  consumeKey?: () => boolean;
}

export interface ContainerDropResult {
  code?: string;
  name?: string;
  quality?: string;
  rarity?: string;
}

export interface ContainerDropOptions {
  treasureClass: string;
  magicFind: number;
  forcedQuality?: "rare" | "magic";
  cycle: number;
}

export interface OperateHooks {
  /** Run one drop cycle from the treasure class. */
  drop(options: ContainerDropOptions): ContainerDropResult[];
  isMagicOrBetter?(drop: ContainerDropResult): boolean;
  spawnMonster(): void;
  spawnElitePack?(): void;
  dropRackItem?(
    kind: "weapon_rack" | "armor_stand",
    ilvl: number,
    rarity: RackQuality,
    row: D2RackItemRow,
  ): ContainerDropResult | undefined;
  dropBookshelfItem?(): readonly ContainerDropResult[] | undefined;
  applyBarrelEffect(player: ContainerPlayer): void;
  explodeBarrel(container: ContainerInstance): void;
  setCollision(blocked: boolean): void;
  executeTrap(trap: TrapType): void;
}

export interface ContainerTrap {
  readonly type: TrapType;
  readonly container: ContainerInstance;
}

/** Separate trap queue: traps wait here until the visual mode is switched. */
export function queueTrap(queue: ContainerTrap[], container: ContainerInstance): void {
  if (container.trapType !== null) queue.push({ type: container.trapType, container });
}

export function flushTrapQueue(queue: ContainerTrap[], hooks: OperateHooks): TrapType[] {
  const fired: TrapType[] = [];
  while (queue.length > 0) {
    const trap = queue.shift()!;
    hooks.executeTrap(trap.type);
    fired.push(trap.type);
  }
  return fired;
}

export interface OperateResult {
  opened: boolean;
  blocked: "locked" | "already_open" | null;
  dropped: ContainerDropResult[];
  monsterSpawned: boolean;
  elitePackSpawned: boolean;
  barrelEffect: boolean;
  exploded: boolean;
  trapsFired: TrapType[];
  dropCycles: number;
  consumedKey: boolean;
}

const MAGIC_OR_BETTER = new Set(["magic", "rare", "set", "unique"]);

export function isMagicOrBetterDrop(drop: ContainerDropResult): boolean {
  return MAGIC_OR_BETTER.has((drop.quality ?? drop.rarity ?? "").toLowerCase());
}

const EMPTY_RESULT = (blocked: "locked" | "already_open"): OperateResult => ({
  opened: false,
  blocked,
  dropped: [],
  monsterSpawned: false,
  elitePackSpawned: false,
  barrelEffect: false,
  exploded: false,
  trapsFired: [],
  dropCycles: 0,
  consumedKey: false,
});

/**
 * OperateFn. Applies the per-archetype drop, monster, lock, and trap rules.
 */
export function operateContainer(
  container: ContainerInstance,
  player: ContainerPlayer,
  rng: ContainerRng,
  hooks: OperateHooks,
): OperateResult {
  if (container.mode !== "closed") return EMPTY_RESULT("already_open");
  const wasLocked = container.locked;
  let consumedKey = false;
  if (wasLocked) {
    const assassin = player.classId === 6;
    if (!assassin) {
      const unlocked = player.consumeKey ? player.consumeKey() : false;
      if (!unlocked) return EMPTY_RESULT("locked");
      consumedKey = true;
    }
  }

  const result: OperateResult = {
    opened: true,
    blocked: null,
    dropped: [],
    monsterSpawned: false,
    elitePackSpawned: false,
    barrelEffect: false,
    exploded: false,
    trapsFired: [],
    dropCycles: 0,
    consumedKey,
  };
  const trapQueue: ContainerTrap[] = [];
  const dropCycle = (
    options: Omit<ContainerDropOptions, "cycle" | "treasureClass">,
  ): ContainerDropResult[] => {
    const drops = hooks.drop({
      treasureClass: container.treasureClass,
      cycle: result.dropCycles,
      ...options,
    });
    result.dropCycles += 1;
    result.dropped.push(...drops);
    return drops;
  };
  const magicOrBetter = hooks.isMagicOrBetter ?? isMagicOrBetterDrop;
  let nextMode: ContainerMode = "opened";
  let shouldQueueTrap = false;

  switch (container.kind) {
    case "urn_jar_basket": {
      if (rng.int(0, 99) < 21) dropCycle({ magicFind: 0 });
      if (container.evilUrn) {
        hooks.spawnElitePack?.();
        result.elitePackSpawned = true;
      }
      shouldQueueTrap = true;
      break;
    }
    case "barrel": {
      hooks.applyBarrelEffect(player);
      result.barrelEffect = true;
      if (rng.int(0, 9999) >= 8192) {
        hooks.spawnMonster();
        result.monsterSpawned = true;
      }
      if (rng.int(0, 99) < 21) dropCycle({ magicFind: 0 });
      break;
    }
    case "exploding_barrel": {
      hooks.explodeBarrel(container);
      result.exploded = true;
      nextMode = "broken";
      break;
    }
    case "casket": {
      const drops = dropCycle({ magicFind: 0 });
      if (drops.length > 0 && rng.int(0, 9999) >= 8192) {
        hooks.spawnMonster();
        result.monsterSpawned = true;
      }
      shouldQueueTrap = true;
      break;
    }
    case "plain_chest": {
      const empty = !wasLocked && rng.int(0, 99) <= 24;
      if (!empty) {
        const cycles = wasLocked ? 2 : 1;
        for (let cycle = 0; cycle < cycles; cycle += 1) dropCycle({ magicFind: 0 });
      }
      shouldQueueTrap = true;
      break;
    }
    case "evil_urn": {
      if (!container.nearLevelTransition) {
        hooks.spawnElitePack?.();
        result.elitePackSpawned = true;
      }
      dropCycle({ magicFind: 0 });
      shouldQueueTrap = true;
      break;
    }
    case "weapon_rack":
    case "armor_stand": {
      const table = container.kind === "weapon_rack" ? weaponTable : armorTable;
      const picked = rollRackItem(table, container.areaLevel ?? 1, container.act ?? 1, rng);
      if (picked) {
        const drop = hooks.dropRackItem?.(container.kind, picked.ilvl, picked.rarity, picked.row);
        result.dropped.push(drop ?? { name: picked.row.name, quality: picked.rarity });
      }
      break;
    }
    case "bookshelf": {
      const shelfDrops = hooks.dropBookshelfItem?.();
      if (shelfDrops) result.dropped.push(...shelfDrops);
      break;
    }
    case "sparkly_chest": {
      // Magic Find never applies to sparkly chests.
      const cycles = wasLocked ? 2 : 1;
      for (let cycle = 0; cycle < cycles; cycle += 1) {
        const forcedQuality = rng.int(0, 99) < 5 ? "rare" : "magic";
        dropCycle({ magicFind: 0, forcedQuality });
      }
      let extraCycles = 0;
      while (extraCycles < 10 && !result.dropped.some(magicOrBetter)) {
        const forcedQuality = rng.int(0, 99) < 5 ? "rare" : "magic";
        dropCycle({ magicFind: 0, forcedQuality });
        extraCycles += 1;
      }
      shouldQueueTrap = true;
      break;
    }
  }

  if (shouldQueueTrap) queueTrap(trapQueue, container);
  container.mode = nextMode;
  container.locked = false;
  container.collision = false;
  hooks.setCollision(false);
  result.trapsFired = flushTrapQueue(trapQueue, hooks);
  return result;
}

export interface TrapDef {
  readonly type: TrapType;
  readonly name: string;
  readonly color: string;
  readonly radius: number;
  readonly damageScale: number;
  readonly damageType: "poison" | "fire" | "lightning" | "cold" | "physical";
  readonly poison?: boolean;
}

export const TRAP_DEFS: Readonly<Record<TrapType, TrapDef>> = {
  1: { type: 1, name: "Poison Cloud", color: "#9bdb56", radius: 70, damageScale: 0.4, damageType: "poison", poison: true },
  2: { type: 2, name: "Poison Nova", color: "#9bdb56", radius: 90, damageScale: 0.5, damageType: "poison", poison: true },
  3: { type: 3, name: "Fire Nova", color: "#ff8a32", radius: 90, damageScale: 0.6, damageType: "fire" },
  4: { type: 4, name: "Lightning Nova", color: "#fff27a", radius: 90, damageScale: 0.6, damageType: "lightning" },
  5: { type: 5, name: "Fireball", color: "#ff8a32", radius: 60, damageScale: 0.7, damageType: "fire" },
  6: { type: 6, name: "Explosion", color: "#ffb066", radius: 70, damageScale: 0.8, damageType: "physical" },
  7: { type: 7, name: "Frost Nova", color: "#8fd8ff", radius: 90, damageScale: 0.5, damageType: "cold" },
  8: { type: 8, name: "Poison Explosion", color: "#9bdb56", radius: 75, damageScale: 0.55, damageType: "poison", poison: true },
};

/**
 * Zone container schema. Random pools attach to a levelType; preset flags
 * attach to specific zones inside that levelType.
 */
export interface ContainerZoneDef {
  readonly name: string;
  readonly superChestPreset: boolean;
  readonly sparklyChestGuaranteed: boolean;
}

export interface ContainerLevelType {
  readonly act: number;
  readonly allowedKinds: readonly ContainerKind[];
  readonly propVariants: readonly string[];
  readonly defaultEvilUrn: boolean;
  readonly zones: readonly ContainerZoneDef[];
}

export const CONTAINER_LEVEL_TYPES: Readonly<Record<string, ContainerLevelType>> = {
  ACT1_WILDERNESS: {
    act: 1,
    allowedKinds: ["plain_chest", "urn_jar_basket"],
    propVariants: ["plain_chest", "loose_boulder", "rock", "dead_body", "stash"],
    defaultEvilUrn: false,
    zones: [
      { name: "Blood Moor", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Cold Plains", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Stony Field", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Dark Wood", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Black Marsh", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Tamoe Highland", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Burial Grounds", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Tristram", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Secret Cow Level", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT1_CAVES: {
    act: 1,
    allowedKinds: ["plain_chest", "barrel", "urn_jar_basket"],
    propVariants: ["plain_chest", "barrel", "dead_body"],
    defaultEvilUrn: false,
    zones: [
      { name: "Den of Evil", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Cave Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Cave Level 2", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Underground Passage Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Underground Passage Level 2", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Hole Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Hole Level 2", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Pit Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Pit Level 2", superChestPreset: false, sparklyChestGuaranteed: true },
    ],
  },
  ACT1_CRYPTS: {
    act: 1,
    allowedKinds: ["casket", "barrel", "plain_chest"],
    propVariants: ["casket", "barrel", "plain_chest"],
    defaultEvilUrn: false,
    zones: [
      { name: "The Crypt", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "The Mausoleum", superChestPreset: false, sparklyChestGuaranteed: true },
    ],
  },
  ACT1_TOWER_AND_MONASTERY: {
    act: 1,
    allowedKinds: ["barrel", "exploding_barrel", "urn_jar_basket", "casket", "plain_chest"],
    propVariants: ["barrel", "exploding_barrel", "crate", "casket", "plain_chest"],
    defaultEvilUrn: false,
    zones: [
      { name: "Forgotten Tower", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Tower Cellar Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Tower Cellar Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Tower Cellar Level 3", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Tower Cellar Level 4", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Tower Cellar Level 5", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Outer Cloister", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Barracks", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Jail Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Jail Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Jail Level 3", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Inner Cloister", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Cathedral", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Catacombs Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Catacombs Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Catacombs Level 3", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Catacombs Level 4", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT2_DESERT: {
    act: 2,
    allowedKinds: ["plain_chest", "urn_jar_basket"],
    propVariants: ["plain_chest", "dead_body", "urn", "pot"],
    defaultEvilUrn: false,
    zones: [
      { name: "Rocky Waste", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Dry Hills", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Far Oasis", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Lost City", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Valley of Snakes", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Canyon of the Magi", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT2_SEWERS: {
    act: 2,
    allowedKinds: ["urn_jar_basket", "barrel", "plain_chest"],
    propVariants: ["urn", "jar", "barrel", "plain_chest"],
    defaultEvilUrn: false,
    zones: [
      { name: "Sewers Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Sewers Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Sewers Level 3", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Ancient Tunnels", superChestPreset: false, sparklyChestGuaranteed: true },
    ],
  },
  ACT2_TOMBS: {
    act: 2,
    allowedKinds: ["urn_jar_basket", "casket", "plain_chest"],
    propVariants: ["urn", "jar", "sarcophagus", "casket", "plain_chest"],
    defaultEvilUrn: false,
    zones: [
      { name: "Stony Tomb Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Stony Tomb Level 2", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Halls of the Dead Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Halls of the Dead Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Halls of the Dead Level 3", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Claw Viper Temple Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Claw Viper Temple Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Tal Rasha's Tomb", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Tal Rasha's Chamber", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT2_MAGGOT_LAIR: {
    act: 2,
    allowedKinds: ["urn_jar_basket", "plain_chest"],
    propVariants: ["goo_pile", "cocoon", "plain_chest"],
    defaultEvilUrn: false,
    zones: [
      { name: "Maggot Lair Level 1", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Maggot Lair Level 2", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Maggot Lair Level 3", superChestPreset: true, sparklyChestGuaranteed: false },
    ],
  },
  ACT2_PALACE_AND_ARCANE: {
    act: 2,
    allowedKinds: ["urn_jar_basket", "plain_chest"],
    propVariants: ["urn", "jar", "plain_chest"],
    defaultEvilUrn: false,
    zones: [
      { name: "Harem Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Harem Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Palace Cellar Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Palace Cellar Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Palace Cellar Level 3", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Arcane Sanctuary", superChestPreset: true, sparklyChestGuaranteed: false },
    ],
  },
  ACT3_JUNGLE: {
    act: 3,
    allowedKinds: ["urn_jar_basket", "plain_chest"],
    propVariants: ["hollow_log", "basket", "dead_body", "skeleton", "cocoon", "plain_chest"],
    defaultEvilUrn: false,
    zones: [
      { name: "Spider Forest", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Great Marsh", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Flayer Jungle", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Arachnid Lair", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Spider Cavern", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Swampy Pit Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Swampy Pit Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Swampy Pit Level 3", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Flayer Dungeon Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Flayer Dungeon Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Flayer Dungeon Level 3", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT3_KURAST: {
    act: 3,
    allowedKinds: ["urn_jar_basket"],
    propVariants: ["basket", "hollow_log", "dead_body", "stash"],
    defaultEvilUrn: false,
    zones: [
      { name: "Lower Kurast", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Kurast Bazaar", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Upper Kurast", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Kurast Causeway", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Travincal", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT3_SEWERS_AND_TEMPLES: {
    act: 3,
    allowedKinds: ["urn_jar_basket", "casket", "plain_chest"],
    propVariants: ["urn", "jar", "basket", "casket", "plain_chest"],
    defaultEvilUrn: false,
    zones: [
      { name: "Sewers Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Sewers Level 2", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Ruined Temple", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Disused Fane", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Forgotten Reliquary", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Forgotten Temple", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Ruined Fane", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Disused Reliquary", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT3_DURANCE: {
    act: 3,
    allowedKinds: ["plain_chest", "casket", "urn_jar_basket"],
    propVariants: ["plain_chest", "casket", "bone_pile", "corpse"],
    defaultEvilUrn: false,
    zones: [
      { name: "Durance of Hate Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Durance of Hate Level 2", superChestPreset: true, sparklyChestGuaranteed: false },
      { name: "Durance of Hate Level 3", superChestPreset: true, sparklyChestGuaranteed: false },
    ],
  },
  ACT4_SURFACE_AND_RIVER: {
    act: 4,
    allowedKinds: ["plain_chest", "urn_jar_basket"],
    propVariants: ["plain_chest", "dead_body"],
    defaultEvilUrn: false,
    zones: [
      { name: "Outer Steppes", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Plains of Despair", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "City of the Damned", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "River of Flame", superChestPreset: true, sparklyChestGuaranteed: false },
    ],
  },
  ACT4_CHAOS_SANCTUARY: {
    act: 4,
    allowedKinds: [],
    propVariants: ["chaos_seal"],
    defaultEvilUrn: false,
    zones: [
      { name: "Chaos Sanctuary", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT5_HIGHLANDS: {
    act: 5,
    allowedKinds: ["plain_chest", "barrel", "urn_jar_basket"],
    propVariants: ["plain_chest", "barrel", "crate", "dead_body"],
    defaultEvilUrn: false,
    zones: [
      { name: "Bloody Foothills", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Frigid Highlands", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Arreat Plateau", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Frozen Tundra", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
  ACT5_ICE_CAVES: {
    act: 5,
    allowedKinds: ["urn_jar_basket", "plain_chest"],
    propVariants: ["urn", "evil_urn", "plain_chest"],
    defaultEvilUrn: true,
    zones: [
      { name: "Crystalline Passage", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Frozen River", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Glacial Trail", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Drifter Cavern", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "The Ancients' Way", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Icy Cellar", superChestPreset: false, sparklyChestGuaranteed: true },
    ],
  },
  ACT5_HELL_PORTALS: {
    act: 5,
    allowedKinds: ["plain_chest", "urn_jar_basket"],
    propVariants: ["plain_chest", "dead_body"],
    defaultEvilUrn: false,
    zones: [
      { name: "Abaddon", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Pit of Acheron", superChestPreset: false, sparklyChestGuaranteed: true },
      { name: "Infernal Pit", superChestPreset: false, sparklyChestGuaranteed: true },
    ],
  },
  ACT5_TEMPLE_AND_WORLDSTONE: {
    act: 5,
    allowedKinds: ["urn_jar_basket", "barrel", "plain_chest"],
    propVariants: ["urn", "evil_urn", "basket", "barrel", "plain_chest"],
    defaultEvilUrn: true,
    zones: [
      { name: "Halls of Anguish", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Halls of Pain", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Halls of Vaught", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Worldstone Keep Level 1", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Worldstone Keep Level 2", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Worldstone Keep Level 3", superChestPreset: false, sparklyChestGuaranteed: false },
      { name: "Throne of Destruction", superChestPreset: false, sparklyChestGuaranteed: false },
    ],
  },
};

export interface ZoneContainerSpec extends ContainerZoneDef {
  readonly levelType: string;
  readonly act: number;
  readonly allowedKinds: readonly ContainerKind[];
  readonly propVariants: readonly string[];
  readonly defaultEvilUrn: boolean;
  /** Object-table rows that can spawn in this zone. */
  readonly rows: readonly number[];
  readonly sparklyChests?: number;
  readonly evilUrns?: boolean;
  readonly noRandom?: boolean;
}

/** Prop variant names from the zone schema mapped to object-table rows. */
export const PROP_VARIANT_ROWS: Readonly<Record<string, number>> = {
  plain_chest: CONTAINER_ROW.LargeChest,
  loose_boulder: CONTAINER_ROW.LooseBoulder,
  rock: CONTAINER_ROW.Rock,
  dead_body: CONTAINER_ROW.Corpse,
  corpse: CONTAINER_ROW.CorpseProp,
  skeleton: CONTAINER_ROW.Skeleton,
  bone_pile: CONTAINER_ROW.BonePile,
  stash: CONTAINER_ROW.Stash,
  urn: CONTAINER_ROW.Urn,
  pot: CONTAINER_ROW.Urn,
  jar: CONTAINER_ROW.Urn,
  goo_pile: CONTAINER_ROW.GooPile,
  cocoon: CONTAINER_ROW.Cocoon,
  hollow_log: CONTAINER_ROW.HollowLog,
  basket: CONTAINER_ROW.Basket,
  sarcophagus: CONTAINER_ROW.Sarcophagus,
  casket: CONTAINER_ROW.Casket,
  barrel: CONTAINER_ROW.Barrel,
  exploding_barrel: CONTAINER_ROW.BarrelExploding,
  crate: CONTAINER_ROW.Crate,
  evil_urn: CONTAINER_ROW.EvilUrn,
  chaos_seal: CONTAINER_ROW.ChaosSeal,
};

/** Human-readable hover labels for every schema prop variant. */
export const PROP_VARIANT_LABELS: Readonly<Record<string, string>> = {
  plain_chest: "Chest",
  loose_boulder: "Loose Boulder",
  rock: "Rock",
  dead_body: "Dead Body",
  corpse: "Corpse",
  skeleton: "Skeleton",
  bone_pile: "Bone Pile",
  stash: "Stash",
  urn: "Urn",
  pot: "Pot",
  jar: "Jar",
  goo_pile: "Goo Pile",
  cocoon: "Cocoon",
  hollow_log: "Hollow Log",
  basket: "Basket",
  sarcophagus: "Sarcophagus",
  casket: "Casket",
  barrel: "Barrel",
  exploding_barrel: "Exploding Barrel",
  crate: "Crate",
  evil_urn: "Evil Urn",
  chaos_seal: "Chaos Seal",
};

/** Message shown when a scenery prop is opened, broken or searched. */
export const PROP_VARIANT_OPEN_LABELS: Readonly<Record<string, string>> = {
  loose_boulder: "BOULDER SMASHED",
  rock: "ROCK SMASHED",
  dead_body: "DEAD BODY SEARCHED",
  corpse: "CORPSE SEARCHED",
  skeleton: "SKELETON SEARCHED",
  bone_pile: "BONE PILE SEARCHED",
  stash: "STASH SEARCHED",
  goo_pile: "GOO PILE CLEARED",
  cocoon: "COCOON TORN OPEN",
  hollow_log: "HOLLOW LOG SEARCHED",
  basket: "BASKET SMASHED",
  crate: "CRATE SMASHED",
  chaos_seal: "CHAOS SEAL TOUCHED",
};

/** Counts for zones whose super chests sit in preset spots. */
const SUPER_CHEST_PRESET_COUNTS: Readonly<Record<string, number>> = {
  "Cold Plains": 1,
  "Stony Field": 1,
  "Dark Wood": 1,
  "Black Marsh": 1,
  "Tamoe Highland": 1,
  "Maggot Lair": 1,
  "Maggot Lair Level 2": 1,
  "Maggot Lair Level 3": 1,
  "Arcane Sanctuary": 2,
  "Lower Kurast": 3,
  "Kurast Bazaar": 1,
  "Upper Kurast": 2,
  "Durance of Hate": 1,
  "Durance of Hate Level 2": 2,
  "Durance of Hate Level 3": 1,
  "River of Flame": 2,
};

function gameZoneNames(levelType: string, zoneName: string): readonly string[] {
  if (zoneName === "Cave Level 1") return ["The Cave Level 1"];
  if (zoneName === "Cave Level 2") return ["The Cave Level 2"];
  if (zoneName === "Hole Level 1") return ["The Hole Level 1"];
  if (zoneName === "Hole Level 2") return ["The Hole Level 2"];
  if (levelType === "ACT2_SEWERS" && zoneName === "Sewers Level 1") return ["Sewers"];
  if (levelType === "ACT3_SEWERS_AND_TEMPLES") {
    if (zoneName === "Sewers Level 1") return ["Kurast Sewers Level 1"];
    if (zoneName === "Sewers Level 2") return ["Kurast Sewers Level 2"];
  }
  if (levelType === "ACT2_TOMBS" && zoneName === "Halls of the Dead Level 1") {
    return ["Halls of the Dead"];
  }
  if (levelType === "ACT2_MAGGOT_LAIR" && zoneName === "Maggot Lair Level 1") return ["Maggot Lair"];
  if (levelType === "ACT2_PALACE_AND_ARCANE") {
    if (zoneName === "Harem Level 1") return ["Harem"];
    if (zoneName === "Palace Cellar Level 1") return ["Palace Cellar"];
  }
  if (levelType === "ACT5_ICE_CAVES" && zoneName === "The Ancients' Way") return ["Ancients' Way"];
  if (levelType === "ACT3_DURANCE" && zoneName === "Durance of Hate Level 1") {
    return ["Durance of Hate Level 1", "Durance of Hate"];
  }
  return [zoneName];
}

function buildSchemaZoneSpec(
  levelTypeKey: string,
  levelType: ContainerLevelType,
  zoneDef: ContainerZoneDef,
  gameName: string,
): ZoneContainerSpec {
  const rows: number[] = [];
  for (const variant of levelType.propVariants) {
    if (variant === "evil_urn" && !levelType.defaultEvilUrn) continue;
    const row = PROP_VARIANT_ROWS[variant];
    if (row === undefined) continue;
    if (!levelType.allowedKinds.includes(containerDefAt(row).kind)) continue;
    if (!rows.includes(row)) rows.push(row);
  }
  const presetCount = zoneDef.superChestPreset
    ? (SUPER_CHEST_PRESET_COUNTS[gameName] ?? 1) : 0;
  const sparklyCount = Math.max(zoneDef.sparklyChestGuaranteed ? 1 : 0, presetCount);
  const evilUrns = levelType.defaultEvilUrn && rows.includes(CONTAINER_ROW.EvilUrn);
  const noRandom = levelType.allowedKinds.length === 0;
  return {
    ...zoneDef,
    levelType: levelTypeKey,
    act: levelType.act,
    allowedKinds: levelType.allowedKinds,
    propVariants: levelType.propVariants,
    defaultEvilUrn: levelType.defaultEvilUrn,
    rows,
    ...(sparklyCount > 0 ? { sparklyChests: sparklyCount } : {}),
    ...(evilUrns ? { evilUrns: true } : {}),
    ...(noRandom ? { noRandom: true } : {}),
  };
}

function buildZoneTable(): Record<string, ZoneContainerSpec> {
  const table: Record<string, ZoneContainerSpec> = {};
  for (const [levelTypeKey, levelType] of Object.entries(CONTAINER_LEVEL_TYPES)) {
    for (const zoneDef of levelType.zones) {
      for (const gameName of gameZoneNames(levelTypeKey, zoneDef.name)) {
        table[gameName] = buildSchemaZoneSpec(levelTypeKey, levelType, zoneDef, gameName);
      }
    }
  }
  // The game uses a few extra map names that share a schema zone.
  const monastery = buildSchemaZoneSpec("ACT1_WILDERNESS", CONTAINER_LEVEL_TYPES["ACT1_WILDERNESS"]!,
    { name: "Monastery Gate", superChestPreset: false, sparklyChestGuaranteed: false }, "Monastery Gate");
  table["Monastery Gate"] = monastery;
  const temple = table["Halls of Anguish"];
  if (temple) {
    table["Nihlathak's Temple"] = {
      ...temple,
      name: "Nihlathak's Temple",
      rows: temple.rows,
    };
  }
  const noContainers: ZoneContainerSpec = {
    name: "", superChestPreset: false, sparklyChestGuaranteed: false,
    levelType: "NONE", act: 0, allowedKinds: [], propVariants: [], defaultEvilUrn: false,
    rows: [], noRandom: true,
  };
  for (const area of [
    "Rogue Encampment", "Lut Gholein", "Kurast Docks", "Pandemonium Fortress", "Harrogath",
    "Arreat Summit", "Matron's Den", "Forgotten Sands", "Furnace of Pain", "Uber Tristram",
    "The Worldstone Chamber",
  ]) {
    table[area] = { ...noContainers, name: area };
  }
  return table;
}

export const ZONE_CONTAINERS: Readonly<Record<string, ZoneContainerSpec>> = buildZoneTable();

export function zoneContainerSpec(area: string | undefined): ZoneContainerSpec | undefined {
  return area ? ZONE_CONTAINERS[area] : undefined;
}

/** Convert a base treasure-class name to the selected difficulty's name. */
export function containerTreasureClassForDifficulty(
  treasureClass: string,
  difficulty: "normal" | "nightmare" | "hell",
): string {
  const match = /^(Act \d) Chest ([ABC])$/.exec(treasureClass);
  if (!match) return treasureClass;
  const [, act, tier] = match;
  if (difficulty === "nightmare") return `${act} (N) Chest ${tier}`;
  if (difficulty === "hell") return `${act} (H) Chest ${tier}`;
  return treasureClass;
}

export const CONTAINER_KIND_LABELS: Readonly<Record<ContainerKind, string>> = {
  urn_jar_basket: "Urn",
  barrel: "Barrel",
  exploding_barrel: "Exploding Barrel",
  casket: "Casket",
  plain_chest: "Chest",
  sparkly_chest: "Sparkly Chest",
  evil_urn: "Evil Urn",
  weapon_rack: "Weapon Rack",
  armor_stand: "Armor Stand",
  bookshelf: "Bookshelf",
};

export type RackQuality = "unique" | "set" | "rare" | "magic" | "normal";

const RACK_ACT_LEVEL_CAP: Readonly<Record<number, number>> = {
  1: 18, 2: 28, 3: 36, 4: 45, 5: 99,
};

/** Rows a rack can pick for the area: qlvl fits the item level and the act. */
export function rackEligibleRows(
  table: readonly D2RackItemRow[],
  areaLevel: number,
  act = 1,
): D2RackItemRow[] {
  const ilvl = Math.max(1, Math.floor(areaLevel) - 1);
  const actCap = RACK_ACT_LEVEL_CAP[act] ?? 99;
  return table.filter((row) => row.rarity > 0 && row.bitfield1 > 0
    && row.qlvl <= ilvl && row.qlvl <= actCap);
}

/** Quality roll for racks: 1/400 unique, 1/160 set, 1/100 rare, 1/34 magic. */
export function rollRackQuality(rng: ContainerRng, isClassSpecific: boolean): RackQuality {
  const bonus = isClassSpecific ? 2 : 1;
  if (rng.int(0, Math.floor(400 / bonus) - 1) === 0) return "unique";
  if (rng.int(0, Math.floor(160 / bonus) - 1) === 0) return "set";
  if (rng.int(0, Math.floor(100 / bonus) - 1) === 0) return "rare";
  if (rng.int(0, Math.floor(34 / bonus) - 1) === 0) return "magic";
  return "normal";
}

export interface RackRollResult {
  readonly row: D2RackItemRow;
  readonly ilvl: number;
  readonly rarity: RackQuality;
}

/** Pick one weighted rack base, then roll its quality. Magic Find is ignored. */
export function rollRackItem(
  table: readonly D2RackItemRow[],
  areaLevel: number,
  act: number,
  rng: ContainerRng,
): RackRollResult | null {
  const eligible = rackEligibleRows(table, areaLevel, act);
  if (!eligible.length) return null;
  const weighted = eligible.map((row) => ({
    row,
    weight: (6 - row.rarity) * row.bitfield1,
  }));
  const total = weighted.reduce((sum, entry) => sum + entry.weight, 0);
  let pick = rng.int(0, total - 1);
  let row = weighted[weighted.length - 1]!.row;
  for (const entry of weighted) {
    if (pick < entry.weight) { row = entry.row; break; }
    pick -= entry.weight;
  }
  return {
    row,
    ilvl: Math.max(1, Math.floor(areaLevel) - 1),
    rarity: rollRackQuality(rng, row.isClassSpecific),
  };
}

/** Deterministic RNG from a string, used for stable per-area container layouts. */
export function seededContainerRng(seed: string): ContainerRng {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  return {
    int: (min: number, max: number): number => {
      state = (state + 0x6d2b79f5) | 0;
      let value = Math.imul(state ^ (state >>> 15), 1 | state);
      value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
      const unit = ((value ^ (value >>> 14)) >>> 0) / 4294967296;
      return min + Math.floor(unit * (max - min + 1));
    },
  };
}
