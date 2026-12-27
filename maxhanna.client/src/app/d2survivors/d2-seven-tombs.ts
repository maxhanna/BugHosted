// Act II's Seven Tombs: one seed rolls the true tomb and Ancient Kaa's false
// tomb, and every consumer (Arcane hint, quest log, Canyon doors, tomb
// contents, Orifice and Tal Rasha's Chamber) reads the same state.

export const TOMB_SYMBOLS = [
  "CIRCLE", "CRESCENT", "SQUARE", "BROKEN_BOX", "DOUBLE_V", "TRIANGLE", "CIRCLE_CRESCENT",
] as const;

export type TombSymbol = typeof TOMB_SYMBOLS[number];
export type TombRole = "TRUE" | "KAA_FALSE" | "FALSE";
export type TombLayout = "three-arm" | "enlarged" | "extra-large";
export type TombArm = "left" | "center" | "right";

export const TOMB_SYMBOL_LABELS: Readonly<Record<TombSymbol, string>> = {
  CIRCLE: "Circle",
  CRESCENT: "Crescent",
  SQUARE: "Square",
  BROKEN_BOX: "Broken Box",
  DOUBLE_V: "Double-V",
  TRIANGLE: "Triangle",
  CIRCLE_CRESCENT: "Circle-Crescent",
};

/** Fixed left-to-right entrance order along the Canyon's northwest and northeast walls. */
export const TOMB_CANYON_ENTRANCES: ReadonlyArray<{
  readonly symbol: TombSymbol;
  readonly imageX: number;
  readonly imageY: number;
  readonly nativeX: number;
  readonly nativeY: number;
}> = [
  { symbol: "CIRCLE", imageX: 1880, imageY: 2976, nativeX: 1920, nativeY: 2856 },
  { symbol: "CRESCENT", imageX: 3160, imageY: 2336, nativeX: 3200, nativeY: 2216 },
  { symbol: "SQUARE", imageX: 4440, imageY: 1696, nativeX: 4480, nativeY: 1576 },
  // World X -1495, Y -1622 (chunk -3,-4), in front of the middle painted door.
  { symbol: "BROKEN_BOX", imageX: 6409.333333333333, imageY: 850, nativeX: 6400, nativeY: 616 },
  { symbol: "DOUBLE_V", imageX: 8320, imageY: 1696, nativeX: 8320, nativeY: 1576 },
  { symbol: "TRIANGLE", imageX: 9520, imageY: 2336, nativeX: 9600, nativeY: 2216 },
  { symbol: "CIRCLE_CRESCENT", imageX: 10880, imageY: 2976, nativeX: 10880, nativeY: 2856 },
];

/** Immediately south of the Canyon waypoint at image (6396, 3115.333). */
export const ARCANE_PORTAL_CANYON_POINT = { x: 6396, y: 3315.3333333333335 } as const;

/** World X 206, Y 83 (chunk 0,0), beside the Canyon waypoint where the red portal sets the hero down. */
export const ARCANE_PORTAL_CANYON_LANDING = { x: 206, y: 83 } as const;

export const TOMB_AREA_LEVELS = { normal: 17, nightmare: 49, hell: 80 } as const;
export const CANYON_AREA_LEVELS = { normal: 16, nightmare: 48, hell: 79 } as const;
export const CHAMBER_AREA_LEVELS = { normal: 17, nightmare: 49, hell: 80 } as const;

export const TOMB_MONSTER_POOL = [
  "apparition", "steelScarab", "preservedDead", "unraveler", "ghoulLord", "gorebelly",
] as const;

/** Where the three false-tomb arms and the Orifice room sit on the tomb map. */
export const TOMB_ARM_POINTS: Readonly<Record<TombArm, { x: number; y: number }>> = {
  left: { x: 2000, y: 4400 },
  center: { x: 6400, y: 3600 },
  right: { x: 10400, y: 3600 },
};
export const TOMB_ORIFICE_POINT = { x: 9600, y: 5376 } as const;
export const TOMB_SYMBOL_LIGHT_RADIUS = 190;

export const DURIEL_RESISTANCES = {
  cold: 100, fire: 20, lightning: 20, poison: 20, physical: 20, magic: 20,
} as const;

export const ORIFICE_SEQUENCE_SECONDS = {
  rise: 0.9,
  lights: 1.8,
  lightning: 0.9,
  breach: 0.6,
} as const;
export const ORIFICE_SEQUENCE_TOTAL_SECONDS =
  ORIFICE_SEQUENCE_SECONDS.rise + ORIFICE_SEQUENCE_SECONDS.lights
  + ORIFICE_SEQUENCE_SECONDS.lightning + ORIFICE_SEQUENCE_SECONDS.breach;

export interface TombInstance {
  readonly symbol: TombSymbol;
  readonly label: string;
  readonly role: TombRole;
  readonly area: "Tal Rasha's Tomb";
  readonly layout: TombLayout;
  readonly waypoint: false;
  readonly monsterPool: typeof TOMB_MONSTER_POOL;
  readonly superChest: { readonly arm: TombArm; readonly uniqueGuards: number } | null;
  readonly ancientKaa: boolean;
  readonly baseBossCount: number;
  readonly bonusBoss: boolean;
  readonly orifice: { readonly approach: "southwest" | "southeast" } | null;
}

export interface SevenTombsState {
  readonly seed: number;
  readonly trueTombSymbol: TombSymbol;
  readonly kaaTombSymbol: TombSymbol;
  readonly instances: readonly TombInstance[];
  journalRead: boolean;
  chamberOpened: boolean;
  activeSymbol: TombSymbol;
}

export interface SevenTombsSavedState {
  seed?: number;
  trueTombSymbol?: string;
  kaaTombSymbol?: string;
  journalRead?: boolean;
  chamberOpened?: boolean;
  activeSymbol?: string;
}

function nextRandom(state: { value: number }): number {
  state.value = (state.value + 0x6D2B79F5) >>> 0;
  let value = state.value;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

export function normaliseTombSeed(seed: number): number {
  const value = Number.isFinite(seed) ? Math.floor(seed) : 1337;
  return value >>> 0;
}

/** Roll the true tomb, then Ancient Kaa's tomb from the six that remain. */
export function rollSevenTombs(seed: number): Pick<SevenTombsState,
  "seed" | "trueTombSymbol" | "kaaTombSymbol" | "instances"> {
  const normalised = normaliseTombSeed(seed);
  const random = { value: normalised || 1 };
  nextRandom(random);
  const trueIndex = Math.floor(nextRandom(random) * TOMB_SYMBOLS.length);
  const trueTombSymbol = TOMB_SYMBOLS[Math.min(TOMB_SYMBOLS.length - 1, trueIndex)]!;
  const remaining = TOMB_SYMBOLS.filter((symbol) => symbol !== trueTombSymbol);
  const kaaIndex = Math.floor(nextRandom(random) * remaining.length);
  const kaaTombSymbol = remaining[Math.min(remaining.length - 1, kaaIndex)]!;
  const instances = TOMB_SYMBOLS.map((symbol, index) =>
    buildInstance(normalised, symbol, index, trueTombSymbol, kaaTombSymbol));
  return { seed: normalised, trueTombSymbol, kaaTombSymbol, instances };
}

export function createSevenTombsState(
  seed = 1337,
  saved: SevenTombsSavedState = {},
): SevenTombsState {
  const rolled = rollSevenTombs(seed);
  const savedTrue = isTombSymbol(saved.trueTombSymbol) ? saved.trueTombSymbol : undefined;
  const savedKaa = isTombSymbol(saved.kaaTombSymbol) ? saved.kaaTombSymbol : undefined;
  // A saved roll is kept whole for offline characters.  If the seed is new,
  // the seed decides the roll, so all consumers read one symbol.
  const useSaved = savedTrue && savedKaa && savedTrue !== savedKaa;
  const trueTombSymbol = useSaved ? savedTrue! : rolled.trueTombSymbol;
  const kaaTombSymbol = useSaved ? savedKaa! : rolled.kaaTombSymbol;
  const instances = useSaved
    ? rebuildInstances(rolled.seed, trueTombSymbol, kaaTombSymbol)
    : rolled.instances;
  const activeSymbol = isTombSymbol(saved.activeSymbol) ? saved.activeSymbol : trueTombSymbol;
  return {
    seed: rolled.seed,
    trueTombSymbol,
    kaaTombSymbol,
    instances,
    journalRead: saved.journalRead === true,
    chamberOpened: saved.chamberOpened === true,
    activeSymbol,
  };
}

function buildInstance(
  seed: number,
  symbol: TombSymbol,
  index: number,
  trueTombSymbol: TombSymbol,
  kaaTombSymbol: TombSymbol,
): TombInstance {
  const role: TombRole = symbol === trueTombSymbol ? "TRUE"
    : symbol === kaaTombSymbol ? "KAA_FALSE" : "FALSE";
  const instanceRandom = { value: (seed + index * 7919 + 17) >>> 0 || 1 };
  const baseBossCount = role === "TRUE" ? 0 : 7 + Math.floor(nextRandom(instanceRandom) * 3);
  return {
    symbol,
    label: TOMB_SYMBOL_LABELS[symbol],
    role,
    area: "Tal Rasha's Tomb",
    layout: role === "TRUE" ? "extra-large" : role === "KAA_FALSE" ? "enlarged" : "three-arm",
    waypoint: false,
    monsterPool: TOMB_MONSTER_POOL,
    superChest: role === "TRUE" ? null : { arm: "left", uniqueGuards: 1 },
    ancientKaa: role === "KAA_FALSE",
    baseBossCount,
    bonusBoss: role !== "TRUE",
    orifice: role === "TRUE" ? { approach: "southeast" } : null,
  };
}

function rebuildInstances(
  seed: number,
  trueTombSymbol: TombSymbol,
  kaaTombSymbol: TombSymbol,
): readonly TombInstance[] {
  return TOMB_SYMBOLS.map((symbol, index) =>
    buildInstance(seed, symbol, index, trueTombSymbol, kaaTombSymbol));
}

export function isTombSymbol(value: unknown): value is TombSymbol {
  return typeof value === "string" && (TOMB_SYMBOLS as readonly string[]).includes(value);
}

export function tombInstanceFor(state: SevenTombsState, symbol: TombSymbol): TombInstance {
  return state.instances.find((instance) => instance.symbol === symbol)
    ?? state.instances.find((instance) => instance.symbol === state.trueTombSymbol)!;
}

export function tombRoleFor(state: SevenTombsState, symbol: TombSymbol): TombRole {
  return tombInstanceFor(state, symbol).role;
}

/** The six signs that float above Horazon's Journal: every sign except the true one. */
export function arcaneHintSymbols(state: SevenTombsState): readonly TombSymbol[] {
  return TOMB_SYMBOLS.filter((symbol) => symbol !== state.trueTombSymbol);
}

export function tombSymbolLabel(symbol: TombSymbol): string {
  return TOMB_SYMBOL_LABELS[symbol];
}

export function tombArmForImagePoint(x: number, y: number): TombArm {
  const left = Math.hypot(x - TOMB_ARM_POINTS.left.x, y - TOMB_ARM_POINTS.left.y);
  const center = Math.hypot(x - TOMB_ARM_POINTS.center.x, y - TOMB_ARM_POINTS.center.y);
  const right = Math.hypot(x - TOMB_ARM_POINTS.right.x, y - TOMB_ARM_POINTS.right.y);
  if (left <= center && left <= right) return "left";
  if (right <= center && right <= left) return "right";
  return "center";
}

/** True when the super-chest arm was the last of the three arms explored. */
export function bonusBossUnlocked(
  role: TombRole,
  superChestArm: TombArm,
  visitedBefore: ReadonlySet<TombArm>,
): boolean {
  if (role === "TRUE") return false;
  const otherArms = (["left", "center", "right"] as const).filter((arm) => arm !== superChestArm);
  return visitedBefore.has(otherArms[0]) && visitedBefore.has(otherArms[1])
    && !visitedBefore.has(superChestArm);
}

export function orificeLightsForSequence(elapsedSeconds: number): number {
  const seconds = Math.max(0, elapsedSeconds);
  const total = ORIFICE_SEQUENCE_TOTAL_SECONDS;
  if (seconds >= total) return TOMB_SYMBOLS.length;
  const start = ORIFICE_SEQUENCE_SECONDS.rise;
  const lights = ORIFICE_SEQUENCE_SECONDS.lights;
  if (seconds < start) return 0;
  return Math.min(TOMB_SYMBOLS.length,
    Math.floor(((seconds - start) / Math.max(0.001, lights)) * TOMB_SYMBOLS.length));
}
