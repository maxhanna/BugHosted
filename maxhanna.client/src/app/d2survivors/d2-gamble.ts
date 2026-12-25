import { D2_ARMOR_STAND_TABLE, D2_WEAPON_RACK_TABLE } from "./d2-rack-tables.generated";
import { D2_BASE_ITEM_LOOT } from "./d2-loot-tables.generated";
import { D2_SELL_PRICE_TABLES } from "./d2-sell-price-tables.generated";
import { d2GambleItemLevel } from "./d2-zone-levels";

export type GambleRarity = "unique" | "set" | "rare" | "magic" | "normal";

export interface GambleRarityWeights {
  unique: number;
  set: number;
  rare: number;
  magic: number;
  /** Plain, socketed or superior bases. */
  normal?: number;
  socketed?: number;
}

export interface GambleConfig {
  refreshCost: number;
  ilvlMinOffset: number;
  ilvlMaxOffset: number;
  rarityWeights: GambleRarityWeights;
  offerCount: number;
}

export interface GambleOffer {
  slotId: string;
  baseItemId: string;
  displayName: string;
  basePrice: number;
  rolledIlvl: number;
  seed: number;
}

export interface GambleResult<T = unknown> {
  ok: boolean;
  reason?: string;
  item?: T;
  goldSpent: number;
}

export interface GambleBase {
  baseId: string;
  displayName: string;
  qlvl: number;
  reqLvl: number;
}

export const DEFAULT_GAMBLE_CONFIG: GambleConfig = {
  refreshCost: 1000,
  ilvlMinOffset: -5,
  ilvlMaxOffset: 4,
  rarityWeights: { unique: 1, set: 2, rare: 15, magic: 72, normal: 10 },
  offerCount: 10,
};

/** Small deterministic PRNG for tests and reproducible gamble sessions. */
export function seededGambleRng(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const GAMBLE_RING: GambleBase = { baseId: "ring", displayName: "Ring", qlvl: 1, reqLvl: 0 };
const GAMBLE_AMULET: GambleBase = { baseId: "amulet", displayName: "Amulet", qlvl: 1, reqLvl: 0 };

const GAMBLE_BASES: readonly GambleBase[] = [
  ...D2_WEAPON_RACK_TABLE.map((row) => ({
    baseId: row.baseId, displayName: row.name, qlvl: row.qlvl,
    reqLvl: D2_BASE_ITEM_LOOT[row.baseId]?.reqLvl ?? row.qlvl,
  })),
  ...D2_ARMOR_STAND_TABLE.map((row) => ({
    baseId: row.baseId, displayName: row.name, qlvl: row.qlvl,
    reqLvl: D2_BASE_ITEM_LOOT[row.baseId]?.reqLvl ?? row.qlvl,
  })),
  GAMBLE_RING,
  GAMBLE_AMULET,
];

const GAMBLE_BASE_BY_ID: ReadonlyMap<string, GambleBase> = new Map(
  GAMBLE_BASES.map((base) => [base.baseId.toLowerCase(), base]),
);

export function gambleBaseById(baseId: string): GambleBase | undefined {
  return GAMBLE_BASE_BY_ID.get(baseId.trim().toLowerCase());
}

/** Bases a gambler can offer at this character level and item level. */
export function gambleBasePool(clvl: number, ilvl: number): GambleBase[] {
  const level = Math.max(1, Math.floor(clvl));
  const itemLevel = Math.max(1, Math.floor(ilvl));
  const eligible = GAMBLE_BASES.filter((base) => base.qlvl <= itemLevel && base.reqLvl <= level);
  if (eligible.length) return eligible;
  return [GAMBLE_RING, GAMBLE_AMULET];
}

export function d2GambleOfferItemLevel(clvl: number, config: GambleConfig, roll: number): number {
  const level = Math.max(1, Math.floor(clvl));
  const min = Math.floor(config.ilvlMinOffset);
  const max = Math.max(min, Math.floor(config.ilvlMaxOffset));
  const width = max - min + 1;
  const offset = min + Math.min(width - 1, Math.max(0, Math.floor(roll * width)));
  const scaled = level + offset;
  // Keep D2's normal gamble window (clvl - 5 .. clvl + 4) as the outer bound.
  const floor = d2GambleItemLevel(level, 0);
  const ceiling = d2GambleItemLevel(level, 0.999);
  return Math.max(1, Math.min(99, Math.min(ceiling, Math.max(floor, scaled))));
}

export function d2GambleBasePrice(baseId: string, ilvl: number): number {
  const key = baseId.trim().toLowerCase();
  const baseCost = D2_SELL_PRICE_TABLES.bases[key]?.cost
    ?? (GAMBLE_BASE_BY_ID.get(key)?.qlvl ?? 1) * 20 + 60;
  const tier = Math.max(1, Math.floor(ilvl));
  return Math.max(100, Math.min(75_000, Math.round(baseCost * (2 + tier * 0.05))));
}

export interface GambleStockOptions {
  act?: number;
  npc?: string;
  config?: GambleConfig;
  seed?: number;
  rng?: () => number;
}

/** Builds a fresh row of unrevealed gamble offers. */
export function createGambleStock(clvl: number, options: GambleStockOptions = {}): GambleOffer[] {
  const config = options.config ?? DEFAULT_GAMBLE_CONFIG;
  const rng = options.rng ?? (options.seed !== undefined ? seededGambleRng(options.seed) : Math.random);
  const count = Math.max(1, Math.min(50, Math.floor(config.offerCount)));
  const level = Math.max(1, Math.floor(clvl));
  const offers: GambleOffer[] = [];
  for (let index = 0; index < count; index += 1) {
    const rolledIlvl = d2GambleOfferItemLevel(level, config, rng());
    const pool = gambleBasePool(level, rolledIlvl);
    const base = pool[Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)))]!;
    const seed = Math.floor(rng() * 0x7fffffff);
    offers.push({
      slotId: `gamble-${options.act ?? 0}-${options.npc ?? "npc"}-${index}-${seed}`,
      baseItemId: base.baseId,
      displayName: base.displayName,
      basePrice: d2GambleBasePrice(base.baseId, rolledIlvl),
      rolledIlvl,
      seed,
    });
  }
  return offers;
}

export function rollGambleRarity(
  weights: GambleRarityWeights,
  rng: () => number = Math.random,
): GambleRarity {
  const entries: Array<[GambleRarity, number]> = [
    ["unique", Math.max(0, Number(weights.unique) || 0)],
    ["set", Math.max(0, Number(weights.set) || 0)],
    ["rare", Math.max(0, Number(weights.rare) || 0)],
    ["magic", Math.max(0, Number(weights.magic) || 0)],
    ["normal", Math.max(0, Number(weights.normal) || 0) + Math.max(0, Number(weights.socketed) || 0)],
  ];
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  if (total <= 0) return "normal";
  const roll = Math.min(0.999999999, Math.max(0, rng())) * total;
  let cursor = 0;
  for (const [rarity, weight] of entries) {
    cursor += weight;
    if (roll < cursor) return rarity;
  }
  return entries[entries.length - 1]![0];
}
