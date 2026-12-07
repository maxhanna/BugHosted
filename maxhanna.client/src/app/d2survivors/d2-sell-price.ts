/**
 * Diablo II's vendor sell price, as an integer pipeline.
 *
 * The game keeps its economy in whole numbers: every money column is fixed
 * point with 1024 standing for 100%, and each step truncates before the next
 * one runs, so a sale is exactly reproducible rather than approximately right.
 * The stages are the game's own:
 *
 *   1. the base's `cost`, scaled by the rolled defence an armour rolled, then
 *      by quality (a cracked weapon is half, a cracked armour is a quarter and a
 *      half, an ethereal base sells for half);
 *   2. rarity: a normal, magic, rare or crafted item is priced again through
 *      every affix's own `multiply`/`add` columns (and any bare stat's
 *      ItemStatCost columns), while a set or unique item ignores those and uses
 *      its SetItems/UniqueItems `cost mult`/`cost add` on the base;
 *   3. wear and stack: durability and quantity scale the price down in
 *      proportion, so a half-worn blade or half a quiver sells for half;
 *   4. the merchant: her `npc.txt` sell mult, then the act and difficulty gold
 *      cap, never less than one gold piece.
 *
 * Socketed runes, gems and jewels are not part of the host item's own price:
 * each is worth its own Misc.txt cost, added before the gold cap. Vendor
 * discounts (Charisma, Gheed's Fortune, Edge) are prices on what a merchant
 * *charges*, so they never appear here: they do not change what she pays.
 */
export const SELL_PRICE_FIXED_POINT = 1024;

/** What a base is, which decides how its cost is scaled. */
export type D2SellPriceBaseKind = "weapon" | "armor" | "misc";

/** One row of Weapons.txt, Armor.txt or Misc.txt, as the price reads it. */
export interface D2SellPriceBase {
  kind: D2SellPriceBaseKind;
  /** The base's own cost column. */
  cost: number;
  /** Armour only: the most defence the base rolls, the top of its AC range. */
  maxAc?: number;
  /** Durability at full repair; zero for a base that never wears. */
  durability?: number;
  /** True for a base that cannot lose durability (phase blades and the like). */
  indestructible?: boolean;
  /** Stack size for a stackable base, zero when it does not stack. */
  maxStack?: number;
}

/** A fixed-point price pair: 1024 is 100%, so multiply 512 is half again. */
export interface D2SellPriceModifier {
  multiply: number;
  add: number;
}

/** A stat carried by an item, with the value it rolled. */
export interface D2SellPriceStat {
  /** The ItemStatCost.txt `Stat` name, lower case. */
  stat: string;
  value: number;
}

/** The quality the base came out at. */
export type D2SellPriceQuality =
  | "low"
  | "normal"
  | "superior"
  | "magic"
  | "rare"
  | "crafted"
  | "set"
  | "unique";

/** The item being sold, in the terms the price needs. */
export interface D2SellPriceItem {
  /** The base's name, lower case, as Weapons.txt/Armor.txt/Misc.txt spell it. */
  base: string;
  quality: D2SellPriceQuality;
  /** An ethereal base: its defence was rolled 50% higher and it sells for half. */
  ethereal?: boolean;
  /** The defence the sheet shows, ethereal bonus included, for an armour base. */
  displayedArmor?: number;
  /** Affix names, lower case, from MagicPrefix.txt/MagicSuffix.txt/AutoMagic.txt. */
  affixes?: readonly string[];
  /** Stats whose own ItemStatCost multiply/add the price runs through. */
  stats?: readonly D2SellPriceStat[];
  /** SetItems.txt or UniqueItems.txt index, lower case, for a set or unique. */
  setOrUnique?: string;
  /** Current and full durability, when the item has worn down. */
  durability?: { current: number; max: number };
  /** Current and full stack, for a stackable base. */
  quantity?: { current: number; max: number };
  /** Socketed runes, gems and jewels, each by its own base name. */
  sockets?: readonly string[];
}

/** Which act and difficulty the sale happens in, and to whom. */
export interface D2SellPriceContext {
  act: number;
  difficulty: "normal" | "nightmare" | "hell";
  /** The merchant's npc.txt row, lower case; her own sell mult if she has one. */
  npc?: string;
}

/** Everything the price reads, keyed the way the game's tables key it. */
export interface D2SellPriceTables {
  bases: Readonly<Record<string, D2SellPriceBase>>;
  affixes: Readonly<Record<string, D2SellPriceModifier>>;
  itemStats: Readonly<Record<string, D2SellPriceModifier>>;
  setItems: Readonly<Record<string, D2SellPriceModifier>>;
  uniqueItems: Readonly<Record<string, D2SellPriceModifier>>;
  npcs: Readonly<Record<string, { sellMult: number }>>;
}

/**
 * What an act caps a sale at, by difficulty. Normal climbs with the act; once
 * the hero is in Nightmare or Hell every act pays the same ceiling.
 */
const SELL_PRICE_GOLD_CAPS: Readonly<Record<D2SellPriceContext["difficulty"], readonly number[]>> = {
  normal: [5_000, 10_000, 15_000, 20_000, 25_000],
  nightmare: [30_000, 30_000, 30_000, 30_000, 30_000],
  hell: [35_000, 35_000, 35_000, 35_000, 35_000],
};

/** The merchant's sell mult when no npc row was named: 1024, her full price. */
const DEFAULT_NPC_SELL_MULT = 1024;

/** Integer truncation, the game's only rounding: decimals fall off each step. */
function trunc(value: number): number {
  return Math.trunc(value);
}

/**
 * One fixed-point step: `trunc(cost * (1 + value * multiply / 1024)) + add`.
 *
 * An affix's own `multiply` column already *is* the ratio, so its step passes
 * one as the value (`1 * multiply / 1024`); a bare stat passes the number it
 * rolled, so a 10-point stat with 512 multiply is a 500% step.
 */
export function applySellPriceModifier(
  cost: number,
  modifier: D2SellPriceModifier | undefined,
  value = 1,
): number {
  if (!modifier) return cost;
  const multiply = trunc(modifier.multiply ?? 0);
  const add = trunc(modifier.add ?? 0);
  if (!multiply && !add) return cost;
  return trunc(cost * (1 + (trunc(value) * multiply) / SELL_PRICE_FIXED_POINT)) + add;
}

/** The act and difficulty gold cap a sale is finally held to. */
export function d2SellPriceGoldCap(act: number, difficulty: D2SellPriceContext["difficulty"]): number {
  const caps = SELL_PRICE_GOLD_CAPS[difficulty] ?? SELL_PRICE_GOLD_CAPS.normal;
  const index = Math.max(1, Math.min(5, trunc(act))) - 1;
  return caps[index];
}

/**
 * Stage 1: the base cost, an armour's rolled defence and the quality modifiers,
 * with an ethereal base's half-price taken last.
 */
function baseCostFor(item: D2SellPriceItem, base: D2SellPriceBase): number {
  let cost = trunc(base.cost);
  const maxAc = trunc(base.maxAc ?? 0);
  // Armour is priced by the defence it rolled against the top of its range. A
  // base with no range (or none at all) keeps its plain cost. An ethereal roll
  // reads half again on the sheet, so it is divided back out first.
  if (base.kind === "armor" && maxAc > 0 && item.displayedArmor !== undefined) {
    const rolled = item.ethereal
      ? trunc(trunc(item.displayedArmor) * 2 / 3)
      : trunc(item.displayedArmor);
    cost = trunc(cost * Math.max(0, rolled) / maxAc);
  }
  // Cracked, crude and damaged bases: a weapon keeps half its cost, an armour a
  // quarter and a half (1.5 / 4) of the cost its own defence already bought.
  if (item.quality === "low") {
    cost = base.kind === "weapon" ? trunc(cost * 0.5) : trunc(cost * 1.5 / 4);
  }
  // A superior base carries no price column of its own: what it rolled is
  // already in the defence above, so its cost stands as it is.
  // An ethereal base sells to a merchant for half, whatever its quality.
  if (item.ethereal) cost = trunc(cost * 0.5);
  return cost;
}

/** Stage 2: affix and stat modifiers, or a set/unique item's own cost columns. */
function rarityCostFor(
  item: D2SellPriceItem,
  cost: number,
  tables: D2SellPriceTables,
): number {
  if (item.quality === "set" || item.quality === "unique") {
    // Sets and uniques ignore every affix multiplier: their tables give the
    // whole price themselves, on the base the item was made from.
    const row = (item.quality === "set" ? tables.setItems : tables.uniqueItems)[
      (item.setOrUnique ?? "").toLowerCase()
    ];
    if (!row) return cost;
    return trunc(cost * (row.multiply ?? 0) / SELL_PRICE_FIXED_POINT) + (row.add ?? 0);
  }
  if (item.quality === "normal" || item.quality === "superior") {
    // A plain base has nothing rolled on it: no affix ever touched it.
    if (!item.affixes?.length && !item.stats?.length) return cost;
  }
  let priced = cost;
  // Every affix's own price columns, in the order the item carries them. A
  // staffmod is an affix like any other, which is why a wand or a scepter's
  // +3 to a skill lifts the price far above the base's few hundred coins.
  for (const name of item.affixes ?? []) {
    // One as the value: the affix's multiply column is the ratio itself.
    priced = applySellPriceModifier(priced, tables.affixes[name.toLowerCase()], 1);
  }
  // And any stat the caller priced directly, through its ItemStatCost row.
  for (const stat of item.stats ?? []) {
    priced = applySellPriceModifier(priced, tables.itemStats[stat.stat.toLowerCase()], stat.value);
  }
  return priced;
}

/** Stage 3: wear and stack, straight proportions of the price. */
function wearCostFor(item: D2SellPriceItem, cost: number, base: D2SellPriceBase): number {
  let priced = cost;
  const durability = item.durability;
  if (durability && durability.max > 0 && !base.indestructible) {
    const current = Math.max(0, Math.min(durability.current, durability.max));
    priced = trunc(priced * current / durability.max);
  }
  const quantity = item.quantity;
  const maxStack = trunc(base.maxStack ?? 0);
  if (quantity && maxStack > 0 && quantity.max > 0) {
    const current = Math.max(0, Math.min(quantity.current, quantity.max));
    priced = trunc(priced * current / quantity.max);
  }
  return priced;
}

/** What the socketed runes, gems and jewels are worth on their own. */
function socketsCostFor(item: D2SellPriceItem, tables: D2SellPriceTables): number {
  let total = 0;
  for (const name of item.sockets ?? []) {
    const base = tables.bases[name.toLowerCase()];
    if (base) total += trunc(base.cost);
  }
  return total;
}

/**
 * The merchant's final price for one item: every stage in order, the defined
 * gold cap applied last, and never less than a single piece of gold.
 */
export function d2SellPrice(
  item: D2SellPriceItem,
  context: D2SellPriceContext,
  tables: D2SellPriceTables,
): number {
  const base = tables.bases[item.base.toLowerCase()];
  if (!base) return 1;
  const priced = wearCostFor(item, rarityCostFor(item, baseCostFor(item, base), tables), base);
  const sellMult = trunc(tables.npcs[(context.npc ?? "").toLowerCase()]?.sellMult ?? DEFAULT_NPC_SELL_MULT);
  // The merchant's own multiplier, then what sits in the sockets - worth their
  // own base cost, not a share of the host's - and only then the gold cap.
  const sold = trunc(priced * sellMult / SELL_PRICE_FIXED_POINT) + socketsCostFor(item, tables);
  return Math.max(1, Math.min(sold, d2SellPriceGoldCap(context.act, context.difficulty)));
}
