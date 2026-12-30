/**
 * Diablo II-style two-pass monster spawn placement.
 *
 * Pass 1 instantiates the fixed units stored on room (DS1) presets.  Pass 2
 * rolls procedural population on empty, walkable subtiles that sit outside
 * the area's safe-zone mask, using Levels.txt density and elite rules.
 *
 * All placement is deterministic for a given seed.  The module is pure so it
 * can run on the client, in tests, or while baking a seeded area plan.
 */

export type SpawnDifficulty = "normal" | "nightmare" | "hell";

export type SpawnMask =
  | Uint8Array
  | readonly boolean[]
  | readonly number[]
  | readonly (readonly boolean[])[]
  | {
      readonly width?: number;
      readonly height?: number;
      readonly data: Uint8Array | readonly boolean[] | readonly number[];
    };

export type PresetSpawnKind =
  | "SUPERUNIQUE"
  | "TILE_CHAMPION"
  | "TILE_UNIQUE"
  | "STATIC_MONSTER";

export type MonsterSpawnKind = "normal" | "champion" | "unique" | "superUnique";

export interface PresetSpawn {
  localX: number;
  localY: number;
  kind: PresetSpawnKind;
  monPresetId: string;
}

export interface Room {
  id: string | number;
  gridX: number;
  gridY: number;
  widthSubtiles: number;
  heightSubtiles: number;
  walkableMask: SpawnMask;
  /** True marks a waypoint/warp buffer tile that Pass 2 must not use. */
  safeZoneMask?: SpawnMask;
  presetSpawns?: readonly PresetSpawn[];
  /** Global subtile origin.  Falls back to gridX / gridY when omitted. */
  originX?: number;
  originY?: number;
}

export interface LevelSpawnConfig {
  /** Active species per pool; values above 13 are clamped to 13. */
  numMon: number;
  /** Density on a 0..100000 scale; effective threshold is capped at 10000. */
  monDen: number;
  monUMin: number;
  monUMax: number;
  /** Prefer ranged === true species when true (Nightmare / Hell). */
  rangedSpawn: boolean;
  /** mon1..mon25 on Normal, nmon1..nmon25 on Nightmare / Hell. */
  normalPool: readonly string[];
  /** umon1..umon25 on Normal, nmon1..nmon25 on Nightmare / Hell. */
  uniquePool: readonly string[];
}

export interface MonsterDef {
  id: string;
  rarity: number;
  ranged: boolean;
  minion1?: string;
  minion2?: string;
  partyMin: number;
  partyMax: number;
}

export type MonsterDefSource =
  | readonly MonsterDef[]
  | ReadonlyMap<string, MonsterDef>
  | Readonly<Record<string, MonsterDef>>;

export interface AreaSpawnOptions {
  rooms: readonly Room[];
  config: LevelSpawnConfig;
  monsterDefs: MonsterDefSource;
  seed: number;
  difficulty?: SpawnDifficulty;
  /** Minimum global subtile distance between two promoted/preset elite packs. */
  eliteSpacing?: number;
  /** Free walkable neighbours required before a subtile may roll a pack. */
  minPackNeighbors?: number;
  /** Weight multiplier applied to ranged species when rangedSpawn is true. */
  rangedBias?: number;
}

export interface SpawnRng {
  /** Float in [0, 1). */
  next(): number;
  /** Unsigned 32-bit integer. */
  nextUint(): number;
  /** Integer in [min, max], both ends included. */
  int(min: number, max: number): number;
}

export interface SpawnedMonster {
  id: string;
  packId: string;
  roomId: string | number;
  roomIndex: number;
  localX: number;
  localY: number;
  /** room.originX + localX. */
  x: number;
  /** room.originY + localY. */
  y: number;
  species: string;
  kind: MonsterSpawnKind;
  preset: boolean;
  presetKind?: PresetSpawnKind;
  monPresetId?: string;
  leader: boolean;
  countsTowardElite: boolean;
  anchorLocalX: number;
  anchorLocalY: number;
  anchorX: number;
  anchorY: number;
}

export interface SpawnPack {
  id: string;
  roomId: string | number;
  roomIndex: number;
  origin: "preset" | "procedural";
  presetKind?: PresetSpawnKind;
  leaderKind: MonsterSpawnKind;
  species: string;
  monPresetId?: string;
  anchor: {
    localX: number;
    localY: number;
    x: number;
    y: number;
  };
  monsters: SpawnedMonster[];
  /** Number of elite units this pack adds to the area tracker. */
  eliteCount: number;
}

export interface AreaSpawnResult {
  seed: number;
  packs: SpawnPack[];
  monsters: SpawnedMonster[];
  /** Alias of monsters for callers that name the flat list spawns. */
  spawns: SpawnedMonster[];
  eliteTarget: number;
  presetEliteCount: number;
  proceduralEliteCount: number;
  eliteCount: number;
  normalSpecies: string[];
  uniqueSpecies: string[];
}

export interface WeightedSpeciesOptions {
  rangedBias?: number;
  applyRangedBias?: boolean;
}

const MAX_ACTIVE_SPECIES = 13;
const MAX_DENSITY_THRESHOLD = 10000;
const DENSITY_ROLL_MAX = 100000;
const DEFAULT_ELITE_SPACING = 8;
const DEFAULT_MIN_PACK_NEIGHBORS = 1;
const DEFAULT_RANGED_BIAS = 3;

/** Eight adjacent subtiles in a stable clockwise order from top-left. */
const NEIGHBOUR_OFFSETS: readonly (readonly [number, number])[] = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];

/** Mulberry32 with an inclusive integer helper. */
export function createSpawnRng(seed: number): SpawnRng {
  let state = (Math.floor(Number.isFinite(seed) ? seed : 1337) >>> 0) || 1;

  const nextUint = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return (value ^ (value >>> 14)) >>> 0;
  };

  const next = (): number => nextUint() / 4294967296;

  const int = (min: number, max: number): number => {
    let low = Math.floor(Math.min(min, max));
    let high = Math.floor(Math.max(min, max));
    if (!Number.isFinite(low) || !Number.isFinite(high)) return 0;
    if (high < 0) {
      low = 0;
      high = 0;
    } else if (low < 0) {
      low = 0;
    }
    if (high <= low) return low;
    return Math.min(high, low + Math.floor(next() * (high - low + 1)));
  };

  return { next, nextUint, int };
}

/** Compatibility aliases for callers that use the longer names. */
export const createSeededRng = createSpawnRng;
export const createMonsterSpawnRng = createSpawnRng;

function clampInt(value: number, low: number, high: number): number {
  if (!Number.isFinite(value)) return low;
  return Math.max(low, Math.min(high, Math.floor(value)));
}

function defMapFrom(source: MonsterDefSource): Map<string, MonsterDef> {
  if (source instanceof Map) return new Map(source);
  const map = new Map<string, MonsterDef>();
  if (Array.isArray(source)) {
    for (const def of source as readonly MonsterDef[]) {
      if (def && typeof def.id === "string") map.set(def.id, def);
    }
    return map;
  }
  for (const [id, def] of Object.entries(source as Readonly<Record<string, MonsterDef>>)) {
    if (!def) continue;
    map.set(def.id || id, def);
  }
  return map;
}

function fallbackDef(id: string): MonsterDef {
  return { id, rarity: 1, ranged: false, partyMin: 1, partyMax: 1 };
}

function resolveDef(
  defs: ReadonlyMap<string, MonsterDef>,
  id: string,
): MonsterDef {
  const def = defs.get(id);
  if (!def) return fallbackDef(id);
  return {
    id: def.id || id,
    rarity: Number.isFinite(def.rarity) ? def.rarity : 1,
    ranged: def.ranged === true,
    minion1: def.minion1,
    minion2: def.minion2,
    partyMin: Number.isFinite(def.partyMin) ? Math.max(1, Math.floor(def.partyMin)) : 1,
    partyMax: Number.isFinite(def.partyMax)
      ? Math.max(1, Math.floor(def.partyMax), Number.isFinite(def.partyMin) ? Math.floor(def.partyMin) : 1)
      : (Number.isFinite(def.partyMin) ? Math.max(1, Math.floor(def.partyMin)) : 1),
  };
}

function isNestedMask(mask: SpawnMask): mask is readonly (readonly boolean[])[] {
  return Array.isArray(mask) && mask.length > 0 && Array.isArray((mask as readonly unknown[])[0]);
}

function flatMaskData(mask: SpawnMask): Uint8Array | readonly boolean[] | readonly number[] {
  if (Array.isArray(mask) || mask instanceof Uint8Array) {
    return mask as Uint8Array | readonly boolean[] | readonly number[];
  }
  return (mask as { data: Uint8Array | readonly boolean[] | readonly number[] }).data;
}

/** Read a mask with row-major `y * width + x` indexing. */
function maskAt(mask: SpawnMask | undefined, width: number, height: number, x: number, y: number): boolean {
  if (!mask || x < 0 || y < 0 || x >= width || y >= height) return false;
  if (isNestedMask(mask)) return mask[y]?.[x] === true;
  const data = flatMaskData(mask);
  if (!data || data.length === 0) return false;
  const value = data[y * width + x];
  return typeof value === "number" ? value !== 0 : value === true;
}

function roomOrigin(room: Room): { x: number; y: number } {
  return {
    x: Number.isFinite(room.originX) ? room.originX! : (Number.isFinite(room.gridX) ? room.gridX : 0),
    y: Number.isFinite(room.originY) ? room.originY! : (Number.isFinite(room.gridY) ? room.gridY : 0),
  };
}

function roomWidth(room: Room): number {
  return Math.max(0, Math.floor(room.widthSubtiles));
}

function roomHeight(room: Room): number {
  return Math.max(0, Math.floor(room.heightSubtiles));
}

function tileKey(width: number, x: number, y: number): string {
  return `${x},${y},${width}`;
}

function insideRoom(room: Room, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < roomWidth(room) && y < roomHeight(room);
}

/**
 * Sample up to `limit` distinct species from a pool, weighted by rarity.
 * Ranged species receive `rangedBias` weight when `applyRangedBias` is true.
 */
export function selectWeightedSpecies(
  pool: readonly string[],
  limit: number,
  monsterDefs: MonsterDefSource,
  rng: SpawnRng,
  options: WeightedSpeciesOptions = {},
): string[] {
  const count = clampInt(limit, 0, MAX_ACTIVE_SPECIES);
  if (count <= 0 || !pool?.length) return [];
  const defs = defMapFrom(monsterDefs);
  const bias = Math.max(1, Number.isFinite(options.rangedBias) ? options.rangedBias! : DEFAULT_RANGED_BIAS);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of pool) {
    if (typeof raw !== "string" || !raw || seen.has(raw)) continue;
    seen.add(raw);
    unique.push(raw);
  }

  const picked: string[] = [];
  const remaining = [...unique];
  while (picked.length < count && remaining.length > 0) {
    const weights: number[] = [];
    let total = 0;
    for (const id of remaining) {
      const def = resolveDef(defs, id);
      let weight = Math.max(0, def.rarity);
      if (options.applyRangedBias === true && def.ranged) weight *= bias;
      weights.push(weight);
      total += weight;
    }
    let index = 0;
    if (total <= 0) {
      index = rng.int(0, remaining.length - 1);
    } else {
      const roll = rng.next() * total;
      let cursor = 0;
      index = remaining.length - 1;
      for (let i = 0; i < remaining.length; i += 1) {
        cursor += weights[i]!;
        if (roll < cursor) {
          index = i;
          break;
        }
      }
    }
    picked.push(remaining[index]!);
    remaining.splice(index, 1);
  }
  return picked;
}

function rollPartySize(def: MonsterDef, rng: SpawnRng): number {
  return rng.int(Math.max(1, def.partyMin), Math.max(Math.max(1, def.partyMin), def.partyMax));
}

function shuffleInPlace<T>(values: T[], rng: SpawnRng): void {
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = rng.int(0, i);
    [values[i], values[j]] = [values[j]!, values[i]!];
  }
}

function pickOne<T>(values: readonly T[], rng: SpawnRng): T | undefined {
  if (values.length === 0) return undefined;
  return values[rng.int(0, values.length - 1)];
}

function minionSpeciesFor(def: MonsterDef, fallback: string, rng: SpawnRng): string {
  const choices = [def.minion1, def.minion2].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  return pickOne(choices, rng) ?? fallback;
}

/**
 * Full two-pass placement over an area's seeded rooms.
 */
export function spawnAreaMonsters(options: AreaSpawnOptions): AreaSpawnResult {
  const {
    rooms,
    config,
    monsterDefs,
    seed,
  } = options;
  const rng = createSpawnRng(seed);
  const defs = defMapFrom(monsterDefs);
  const eliteSpacing = Math.max(
    0,
    Number.isFinite(options.eliteSpacing) ? options.eliteSpacing! : DEFAULT_ELITE_SPACING,
  );
  const minPackNeighbors = Math.max(
    0,
    Number.isFinite(options.minPackNeighbors)
      ? Math.floor(options.minPackNeighbors!)
      : DEFAULT_MIN_PACK_NEIGHBORS,
  );

  const packs: SpawnPack[] = [];
  const monsters: SpawnedMonster[] = [];
  const occupiedByRoom = new Map<number, Set<string>>();
  const eliteAnchors: { x: number; y: number }[] = [];
  let packSequence = 0;

  const occupiedFor = (roomIndex: number): Set<string> => {
    let set = occupiedByRoom.get(roomIndex);
    if (!set) {
      set = new Set<string>();
      occupiedByRoom.set(roomIndex, set);
    }
    return set;
  };

  const isOccupied = (roomIndex: number, width: number, x: number, y: number): boolean =>
    occupiedFor(roomIndex).has(tileKey(width, x, y));

  const markOccupied = (roomIndex: number, width: number, x: number, y: number): void => {
    occupiedFor(roomIndex).add(tileKey(width, x, y));
  };

  const freeProceduralNeighbours = (
    room: Room,
    roomIndex: number,
    x: number,
    y: number,
  ): { x: number; y: number }[] => {
    const width = roomWidth(room);
    const height = roomHeight(room);
    const result: { x: number; y: number }[] = [];
    for (const [dx, dy] of NEIGHBOUR_OFFSETS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!insideRoom(room, nx, ny)) continue;
      if (!maskAt(room.walkableMask, width, height, nx, ny)) continue;
      if (maskAt(room.safeZoneMask, width, height, nx, ny)) continue;
      if (isOccupied(roomIndex, width, nx, ny)) continue;
      result.push({ x: nx, y: ny });
    }
    return result;
  };

  const presetNeighbours = (
    room: Room,
    roomIndex: number,
    x: number,
    y: number,
  ): { x: number; y: number }[] => {
    const width = roomWidth(room);
    const height = roomHeight(room);
    const result: { x: number; y: number }[] = [];
    for (const [dx, dy] of NEIGHBOUR_OFFSETS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!insideRoom(room, nx, ny)) continue;
      if (!maskAt(room.walkableMask, width, height, nx, ny)) continue;
      if (isOccupied(roomIndex, width, nx, ny)) continue;
      result.push({ x: nx, y: ny });
    }
    return result;
  };

  const makeMonster = (
    room: Room,
    roomIndex: number,
    packId: string,
    localX: number,
    localY: number,
    species: string,
    kind: MonsterSpawnKind,
    leader: boolean,
    countsTowardElite: boolean,
    preset: boolean,
    anchorLocalX: number,
    anchorLocalY: number,
    presetKind?: PresetSpawnKind,
    monPresetId?: string,
    slot = 0,
  ): SpawnedMonster => {
    const origin = roomOrigin(room);
    return {
      id: `${packId}:${leader ? "leader" : `member${slot}`}`,
      packId,
      roomId: room.id,
      roomIndex,
      localX,
      localY,
      x: origin.x + localX,
      y: origin.y + localY,
      species,
      kind,
      preset,
      presetKind,
      monPresetId,
      leader,
      countsTowardElite,
      anchorLocalX,
      anchorLocalY,
      anchorX: origin.x + anchorLocalX,
      anchorY: origin.y + anchorLocalY,
    };
  };

  // -----------------------------------------------------------------------
  // Pass 1: preset DS1 room spawns.
  // -----------------------------------------------------------------------
  let presetEliteCount = 0;
  let eliteCount = 0;

  for (let roomIndex = 0; roomIndex < rooms.length; roomIndex += 1) {
    const room = rooms[roomIndex]!;
    const width = roomWidth(room);
    const height = roomHeight(room);
    const origin = roomOrigin(room);
    const presets = room.presetSpawns ?? [];

    for (const preset of presets) {
      const { localX, localY, kind: presetKind, monPresetId } = preset;
      const def = resolveDef(defs, monPresetId);
      const anchorX = origin.x + localX;
      const anchorY = origin.y + localY;
      const packId = `pack-${packSequence}`;
      packSequence += 1;
      const isElite = presetKind !== "STATIC_MONSTER";
      const leaderKind: MonsterSpawnKind =
        presetKind === "SUPERUNIQUE" ? "superUnique"
          : presetKind === "TILE_UNIQUE" ? "unique"
            : presetKind === "TILE_CHAMPION" ? "champion"
              : "normal";
      const packMonsters: SpawnedMonster[] = [];
      const anchorMonster = makeMonster(
        room,
        roomIndex,
        packId,
        localX,
        localY,
        def.id,
        leaderKind,
        true,
        isElite,
        true,
        localX,
        localY,
        presetKind,
        monPresetId,
      );
      packMonsters.push(anchorMonster);
      if (insideRoom(room, localX, localY)) markOccupied(roomIndex, width, localX, localY);

      if (isElite) {
        presetEliteCount += 1;
        eliteCount += 1;
        eliteAnchors.push({ x: anchorX, y: anchorY });
      }

      if (presetKind !== "STATIC_MONSTER") {
        const partySize = Math.max(1, rollPartySize(def, rng));
        const neighbours = presetNeighbours(room, roomIndex, localX, localY);
        shuffleInPlace(neighbours, rng);
        const members: SpawnedMonster[] = [];
        const memberCount = Math.max(0, partySize - 1);
        for (let i = 0; i < memberCount && i < neighbours.length; i += 1) {
          const spot = neighbours[i]!;
          const species = presetKind === "TILE_CHAMPION"
            ? def.id
            : (presetKind === "SUPERUNIQUE" || presetKind === "TILE_UNIQUE")
              ? minionSpeciesFor(def, def.id, rng)
              : def.id;
          const memberKind: MonsterSpawnKind = "normal";
          members.push(makeMonster(
            room,
            roomIndex,
            packId,
            spot.x,
            spot.y,
            species,
            memberKind,
            false,
            false,
            true,
            localX,
            localY,
            presetKind,
            monPresetId,
            i + 1,
          ));
          markOccupied(roomIndex, width, spot.x, spot.y);
        }
        // Preset packs count as one elite pack in the area tracker.  Champion
        // member units spawned by the preset still exist, but the pack itself
        // records the single pack entry promised by the preset schedule.
        packMonsters.push(...members);
      }

      const pack: SpawnPack = {
        id: packId,
        roomId: room.id,
        roomIndex,
        origin: "preset",
        presetKind,
        leaderKind,
        species: def.id,
        monPresetId,
        anchor: { localX, localY, x: anchorX, y: anchorY },
        monsters: packMonsters,
        eliteCount: isElite ? 1 : 0,
      };
      packs.push(pack);
      monsters.push(...packMonsters);
    }
  }

  // -----------------------------------------------------------------------
  // Species selection: active pools from Levels.txt, capped at 13.
  // -----------------------------------------------------------------------
  const activeSpeciesLimit = clampInt(config.numMon, 0, MAX_ACTIVE_SPECIES);
  const applyRangedBias = config.rangedSpawn === true;
  const rangedBias = Number.isFinite(options.rangedBias) ? options.rangedBias : DEFAULT_RANGED_BIAS;
  const normalSpecies = selectWeightedSpecies(
    config.normalPool ?? [],
    activeSpeciesLimit,
    defs,
    rng,
    { applyRangedBias, rangedBias },
  );
  const uniqueSpecies = selectWeightedSpecies(
    config.uniquePool ?? [],
    activeSpeciesLimit,
    defs,
    rng,
    { applyRangedBias, rangedBias },
  );

  // Roll the area's elite budget in [monUMin, monUMax].
  const rawMin = clampInt(config.monUMin, 0, Number.MAX_SAFE_INTEGER);
  const rawMax = clampInt(config.monUMax, 0, Number.MAX_SAFE_INTEGER);
  const eliteMin = Math.min(rawMin, rawMax);
  const eliteMax = Math.max(rawMin, rawMax);
  const eliteTarget = eliteMax > 0 ? rng.int(eliteMin, eliteMax) : 0;
  let proceduralEliteCount = 0;

  const hasNearbyElite = (x: number, y: number): boolean => {
    if (eliteSpacing <= 0) return false;
    for (const anchor of eliteAnchors) {
      if (Math.hypot(anchor.x - x, anchor.y - y) < eliteSpacing) return true;
    }
    return false;
  };

  const normalChoices = normalSpecies.length > 0 ? normalSpecies : uniqueSpecies;
  const uniqueChoices = uniqueSpecies.length > 0 ? uniqueSpecies : normalSpecies;
  const densityThreshold = config.monDen > 0
    ? Math.min(config.monDen, MAX_DENSITY_THRESHOLD)
    : 0;

  // -----------------------------------------------------------------------
  // Pass 2: procedural subtile rolls.
  // -----------------------------------------------------------------------
  if (densityThreshold > 0 && normalChoices.length > 0) {
    for (let roomIndex = 0; roomIndex < rooms.length; roomIndex += 1) {
      const room = rooms[roomIndex]!;
      const width = roomWidth(room);
      const height = roomHeight(room);
      const origin = roomOrigin(room);

      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (!maskAt(room.walkableMask, width, height, x, y)) continue;
          if (maskAt(room.safeZoneMask, width, height, x, y)) continue;
          if (isOccupied(roomIndex, width, x, y)) continue;

          const neighbours = freeProceduralNeighbours(room, roomIndex, x, y);
          if (neighbours.length < minPackNeighbors) continue;

          const roll = rng.int(0, DENSITY_ROLL_MAX);
          if (roll > densityThreshold) continue;

          const anchorX = origin.x + x;
          const anchorY = origin.y + y;
          const canPromote = eliteCount < eliteTarget && !hasNearbyElite(anchorX, anchorY);
          let leaderKind: MonsterSpawnKind = "normal";
          let species: string;
          let partySize: number;
          let memberCount = 0;
          let countMembersElite = false;
          let promoteEliteUnits = 0;

          if (canPromote) {
            const promoteToChampion = rng.int(0, 1) === 1;
            const leaderPool = uniqueChoices.length > 0 ? uniqueChoices : normalChoices;
            species = pickOne(leaderPool, rng) ?? normalChoices[0]!;
            const def = resolveDef(defs, species);
            if (promoteToChampion) {
              leaderKind = "champion";
              const remainingBudget = Math.max(0, eliteTarget - eliteCount);
              const rolled = Math.max(1, rollPartySize(def, rng));
              partySize = Math.max(1, Math.min(rolled, remainingBudget, 1 + neighbours.length));
              memberCount = partySize - 1;
              countMembersElite = true;
              promoteEliteUnits = partySize;
            } else {
              leaderKind = "unique";
              partySize = Math.max(1, Math.min(rollPartySize(def, rng), 1 + neighbours.length));
              memberCount = partySize - 1;
              promoteEliteUnits = 1;
            }
          } else {
            species = pickOne(normalChoices, rng) ?? normalChoices[0]!;
            const def = resolveDef(defs, species);
            partySize = Math.max(1, Math.min(rollPartySize(def, rng), 1 + neighbours.length));
            memberCount = partySize - 1;
          }

          const packId = `pack-${packSequence}`;
          packSequence += 1;
          const packMonsters: SpawnedMonster[] = [];
          const leaderSpecies = species;
          const leaderDef = resolveDef(defs, leaderSpecies);
          const leaderCountsElite = leaderKind === "unique" || leaderKind === "champion";
          packMonsters.push(makeMonster(
            room,
            roomIndex,
            packId,
            x,
            y,
            leaderSpecies,
            leaderKind,
            true,
            leaderCountsElite,
            false,
            x,
            y,
          ));
          markOccupied(roomIndex, width, x, y);

          const shuffled = [...neighbours];
          shuffleInPlace(shuffled, rng);
          for (let i = 0; i < memberCount && i < shuffled.length; i += 1) {
            const spot = shuffled[i]!;
            let memberSpecies = leaderSpecies;
            let memberKind: MonsterSpawnKind = "normal";
            let memberElite = false;
            if (leaderKind === "champion" && countMembersElite) {
              memberKind = "champion";
              memberElite = true;
            } else if (leaderKind === "unique") {
              memberSpecies = minionSpeciesFor(leaderDef, leaderSpecies, rng);
            }
            packMonsters.push(makeMonster(
              room,
              roomIndex,
              packId,
              spot.x,
              spot.y,
              memberSpecies,
              memberKind,
              false,
              memberElite,
              false,
              x,
              y,
              undefined,
              undefined,
              i + 1,
            ));
            markOccupied(roomIndex, width, spot.x, spot.y);
          }

          const packEliteUnits = promoteEliteUnits > 0
            ? (leaderKind === "champion" ? promoteEliteUnits : 1)
            : 0;
          if (packEliteUnits > 0) {
            eliteCount += packEliteUnits;
            proceduralEliteCount += packEliteUnits;
            eliteAnchors.push({ x: anchorX, y: anchorY });
          }

          packs.push({
            id: packId,
            roomId: room.id,
            roomIndex,
            origin: "procedural",
            leaderKind,
            species: leaderSpecies,
            anchor: { localX: x, localY: y, x: anchorX, y: anchorY },
            monsters: packMonsters,
            eliteCount: packEliteUnits,
          });
          monsters.push(...packMonsters);
        }
      }
    }
  }

  return {
    seed,
    packs,
    monsters,
    spawns: monsters,
    eliteTarget,
    presetEliteCount,
    proceduralEliteCount,
    eliteCount,
    normalSpecies,
    uniqueSpecies,
  };
}

/** Compatibility aliases for the main entry point. */
export const buildAreaMonsterSpawns = spawnAreaMonsters;
export const generateAreaMonsterSpawns = spawnAreaMonsters;
export const planAreaMonsterSpawns = spawnAreaMonsters;
