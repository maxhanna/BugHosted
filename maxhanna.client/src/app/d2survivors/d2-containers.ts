/**
 * Diablo II style containers: a data-driven objects table with three lifecycle
 * hooks (PopulateFn, InitFn, OperateFn), indexed by table row. The `id` column
 * is documentation only and is never used for lookup.
 */

export type ContainerKind =
  | "urn_jar_basket"
  | "barrel"
  | "exploding_barrel"
  | "casket"
  | "plain_chest"
  | "sparkly_chest";

export type ContainerMode = "closed" | "opened" | "broken";

export type TrapType = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface ContainerDef {
  /** Documentation only. Lookups always use the table row index. */
  readonly id?: string;
  readonly kind: ContainerKind;
  readonly operateFn: number;
  readonly populateFn: number;
  readonly preOperate: boolean;
  readonly lockable: boolean;
  readonly hasCollisionWhenClosed: boolean;
  readonly treasureClass: string;
  readonly evilUrn?: boolean;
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
} as const;

/**
 * The objects table. Row position is the identity. `id` mirrors the original
 * table's Id column for readers only and is never read by any lookup.
 */
export const CONTAINER_DEFS: readonly ContainerDef[] = [
  { id: "LargeUrn", kind: "urn_jar_basket", operateFn: 3, populateFn: 5, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "Urn", kind: "urn_jar_basket", operateFn: 3, populateFn: 1, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "Crate", kind: "urn_jar_basket", operateFn: 14, populateFn: 6, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "Stash", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "Corpse", kind: "urn_jar_basket", operateFn: 14, populateFn: 1, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "Basket", kind: "urn_jar_basket", operateFn: 14, populateFn: 6, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "Barrel", kind: "barrel", operateFn: 5, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "BarrelExploding", kind: "exploding_barrel", operateFn: 7, populateFn: 4, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "Casket", kind: "casket", operateFn: 1, populateFn: 1, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "Sarcophagus", kind: "casket", operateFn: 1, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "LargeChest", kind: "plain_chest", operateFn: 4, populateFn: 3, preOperate: false, lockable: true, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "SparklyChest", kind: "sparkly_chest", operateFn: 4, populateFn: 3, preOperate: false, lockable: true, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest C" },
  { id: "EvilUrn", kind: "urn_jar_basket", operateFn: 3, populateFn: 5, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B", evilUrn: true },
  { id: "PreOpenBarrel", kind: "barrel", operateFn: 5, populateFn: 4, preOperate: true, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest B" },
  { id: "PreOpenCrate", kind: "urn_jar_basket", operateFn: 14, populateFn: 6, preOperate: true, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
  { id: "HollowLog", kind: "urn_jar_basket", operateFn: 14, populateFn: 3, preOperate: false, lockable: false, hasCollisionWhenClosed: true, treasureClass: "Act 2 Chest A" },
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
  mode: ContainerMode;
  locked: boolean;
  unitSeed?: number;
  trapType: TrapType | null;
  collision: boolean;
}

/** Traps that roll on creation for urns/jars/baskets, chests, and caskets. */
function rollsCreationTrap(kind: ContainerKind): boolean {
  return kind === "urn_jar_basket" || kind === "plain_chest"
    || kind === "sparkly_chest" || kind === "casket";
}

/**
 * InitFn. Starts closed, rolls PreOperate (1-in-14), rolls traps, rolls locks,
 * and sets the initial collision flag.
 */
export function initContainer(
  def: ContainerDef,
  monLvl1: number,
  rng: ContainerRng,
): ContainerInstance {
  const instance: ContainerInstance = {
    kind: def.kind,
    treasureClass: def.treasureClass,
    evilUrn: def.evilUrn === true,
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
 * Zone container table. Each zone lists the object-table rows that can spawn
 * there, plus guaranteed super/sparkly chest counts where the zone has them.
 */
export interface ZoneContainerSpec {
  readonly rows: readonly number[];
  readonly sparklyChests?: number;
  readonly evilUrns?: boolean;
  readonly noRandom?: boolean;
}

const R = CONTAINER_ROW;

function zone(
  areas: readonly string[],
  spec: ZoneContainerSpec,
  target: Record<string, ZoneContainerSpec>,
): void {
  for (const area of areas) target[area] = spec;
}

function buildZoneTable(): Record<string, ZoneContainerSpec> {
  const table: Record<string, ZoneContainerSpec> = {};

  // Act I - Wilderness.
  zone(["Blood Moor"], { rows: [R.LargeChest, R.Corpse, R.Stash, R.HollowLog] }, table);
  zone(["Cold Plains", "Stony Field", "Dark Wood", "Black Marsh", "Tamoe Highland"], {
    rows: [R.LargeChest, R.Corpse, R.Stash, R.HollowLog], sparklyChests: 1,
  }, table);
  zone(["Burial Grounds", "Tristram", "Secret Cow Level"], {
    rows: [R.LargeChest, R.Corpse, R.Stash, R.HollowLog],
  }, table);
  // Act I - Caves.
  zone([
    "Den of Evil", "The Cave Level 1", "The Cave Level 2",
    "Underground Passage Level 1", "Underground Passage Level 2",
    "The Hole Level 1", "The Hole Level 2", "Pit Level 1",
  ], { rows: [R.LargeChest, R.Barrel, R.BarrelExploding, R.Corpse] }, table);
  zone(["Pit Level 2"], {
    rows: [R.LargeChest, R.Barrel, R.BarrelExploding, R.Corpse], sparklyChests: 1,
  }, table);
  // Act I - Crypts.
  zone(["The Crypt", "The Mausoleum"], {
    rows: [R.Casket, R.Sarcophagus, R.Barrel, R.LargeChest], sparklyChests: 1,
  }, table);
  // Act I - Tower and Monastery.
  zone([
    "Forgotten Tower", "Tower Cellar Level 1", "Tower Cellar Level 2", "Tower Cellar Level 3",
    "Tower Cellar Level 4", "Tower Cellar Level 5", "Outer Cloister", "Inner Cloister",
    "Barracks", "Jail Level 1", "Jail Level 2", "Jail Level 3", "Cathedral", "Monastery Gate",
  ], {
    rows: [R.Barrel, R.BarrelExploding, R.Crate, R.Casket, R.Sarcophagus, R.LargeChest],
  }, table);
  zone(["Catacombs Level 1", "Catacombs Level 2", "Catacombs Level 3", "Catacombs Level 4"], {
    rows: [R.Casket, R.Casket, R.Sarcophagus, R.Barrel, R.Crate, R.LargeChest],
  }, table);

  // Act II - Desert surface.
  zone(["Rocky Waste", "Dry Hills", "Far Oasis", "Lost City", "Valley of Snakes", "Canyon of the Magi"], {
    rows: [R.LargeChest, R.Corpse, R.LargeUrn, R.Urn],
  }, table);
  // Act II - Sewers and Ancient Tunnels.
  zone(["Sewers", "Sewers Level 2", "Sewers Level 3"], {
    rows: [R.LargeUrn, R.Urn, R.Barrel, R.LargeChest],
  }, table);
  zone(["Ancient Tunnels"], {
    rows: [R.LargeUrn, R.Urn, R.Barrel, R.LargeChest], sparklyChests: 1,
  }, table);
  // Act II - Tombs and Temples.
  zone([
    "Stony Tomb Level 1", "Stony Tomb Level 2", "Halls of the Dead", "Halls of the Dead Level 2",
    "Halls of the Dead Level 3", "Claw Viper Temple", "Claw Viper Temple Level 2",
    "Tal Rasha's Tomb",
  ], { rows: [R.LargeUrn, R.Urn, R.Casket, R.Sarcophagus, R.LargeChest] }, table);
  // Act II - Maggot Lair.
  zone(["Maggot Lair", "Maggot Lair Level 2", "Maggot Lair Level 3"], {
    rows: [R.LargeUrn, R.Urn, R.LargeChest], sparklyChests: 1,
  }, table);
  // Act II - Palace Cellar.
  zone(["Harem", "Harem Level 2", "Palace Cellar", "Palace Cellar Level 2", "Palace Cellar Level 3"], {
    rows: [R.LargeUrn, R.Urn, R.LargeChest],
  }, table);
  // Act II - Arcane Sanctuary.
  zone(["Arcane Sanctuary"], {
    rows: [R.LargeChest, R.LargeUrn], sparklyChests: 2,
  }, table);

  // Act III - Jungle.
  zone([
    "Spider Forest", "Great Marsh", "Flayer Jungle", "Arachnid Lair", "Spider Cavern",
    "Swampy Pit Level 1", "Swampy Pit Level 2", "Swampy Pit Level 3",
    "Flayer Dungeon Level 1", "Flayer Dungeon Level 2", "Flayer Dungeon Level 3",
  ], { rows: [R.HollowLog, R.Basket, R.Corpse, R.LargeChest, R.LargeUrn] }, table);
  // Act III - Kurast surface.
  zone(["Lower Kurast"], {
    rows: [R.Basket, R.HollowLog, R.Corpse, R.Stash], sparklyChests: 3,
  }, table);
  zone(["Upper Kurast"], {
    rows: [R.Basket, R.HollowLog, R.Corpse, R.Stash], sparklyChests: 2,
  }, table);
  zone(["Kurast Bazaar", "Kurast Causeway", "Travincal"], {
    rows: [R.Basket, R.HollowLog, R.Corpse, R.Stash],
  }, table);
  // Act III - Kurast Sewers and Temples.
  zone(["Kurast Sewers Level 1"], {
    rows: [R.LargeUrn, R.Urn, R.Basket, R.Casket, R.LargeChest],
  }, table);
  zone(["Kurast Sewers Level 2"], {
    rows: [R.LargeUrn, R.Urn, R.Basket, R.Casket, R.LargeChest], sparklyChests: 1,
  }, table);
  zone([
    "Ruined Temple", "Disused Fane", "Forgotten Reliquary", "Forgotten Temple",
    "Ruined Fane", "Disused Reliquary",
  ], { rows: [R.LargeUrn, R.Urn, R.Basket, R.Casket, R.LargeChest] }, table);
  // Act III - Durance of Hate.
  zone(["Durance of Hate"], {
    rows: [R.LargeChest, R.Casket, R.Corpse], sparklyChests: 1,
  }, table);
  zone(["Durance of Hate Level 1"], {
    rows: [R.LargeChest, R.Casket, R.Corpse],
  }, table);
  zone(["Durance of Hate Level 2"], {
    rows: [R.LargeChest, R.Casket, R.Corpse], sparklyChests: 2,
  }, table);
  zone(["Durance of Hate Level 3"], {
    rows: [R.LargeChest, R.Casket, R.Corpse], sparklyChests: 1,
  }, table);

  // Act IV - Surface and River of Flame.
  zone(["Outer Steppes", "Plains of Despair", "City of the Damned"], {
    rows: [R.LargeChest, R.Corpse],
  }, table);
  zone(["River of Flame"], {
    rows: [R.LargeChest, R.Corpse], sparklyChests: 2,
  }, table);
  // Act IV - Chaos Sanctuary has only its seal objects.
  zone(["Chaos Sanctuary"], { rows: [], sparklyChests: 0, noRandom: true }, table);

  // Act V - Highlands and Siege.
  zone(["Bloody Foothills", "Frigid Highlands", "Arreat Plateau", "Frozen Tundra"], {
    rows: [R.LargeChest, R.Barrel, R.Crate, R.Corpse],
  }, table);
  // Act V - Ice Caves.
  zone(["Crystalline Passage", "Frozen River"], {
    rows: [R.Urn, R.LargeUrn, R.Urn, R.LargeChest, R.EvilUrn], evilUrns: true,
  }, table);
  zone(["Glacial Trail", "Drifter Cavern", "Icy Cellar"], {
    rows: [R.Urn, R.LargeUrn, R.Urn, R.LargeChest, R.EvilUrn], evilUrns: true, sparklyChests: 1,
  }, table);
  zone(["Ancients' Way"], {
    rows: [R.Urn, R.LargeUrn, R.Urn, R.LargeChest, R.EvilUrn], evilUrns: true,
  }, table);
  // Act V - Red Portal Hell Caves.
  zone(["Abaddon", "Pit of Acheron", "Infernal Pit"], {
    rows: [R.LargeChest, R.Corpse], sparklyChests: 1,
  }, table);
  // Act V - Nihlathak's Temple and Worldstone.
  zone([
    "Nihlathak's Temple", "Halls of Anguish", "Halls of Pain", "Halls of Vaught",
    "Worldstone Keep", "Worldstone Keep Level 1", "Worldstone Keep Level 2",
    "Worldstone Keep Level 3", "Throne of Destruction", "The Worldstone Chamber",
  ], {
    rows: [R.Urn, R.LargeUrn, R.EvilUrn, R.Basket, R.Barrel, R.LargeChest], evilUrns: true,
  }, table);
  // Act V - other special areas have no container table entries.
  zone(["Arreat Summit", "Matron's Den", "Forgotten Sands", "Furnace of Pain", "Uber Tristram"], {
    rows: [], noRandom: true,
  }, table);

  // Towns have no containers.
  zone([
    "Rogue Encampment", "Lut Gholein", "Kurast Docks",
    "Pandemonium Fortress", "Harrogath",
  ], { rows: [], noRandom: true }, table);
  // Unused / special chambers.
  zone(["Tal Rasha's Chamber"], { rows: [], noRandom: true }, table);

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
};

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
