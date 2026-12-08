import {
  D2_SELL_PRICE_TABLES,
} from "./d2-sell-price-tables.generated";
import {
  D2SellPriceContext,
  D2SellPriceTables,
  applySellPriceModifier,
  d2SellPrice,
  d2SellPriceGoldCap,
} from "./d2-sell-price";

/** Small tables with round numbers, so each stage can be read off the answer. */
const TABLES: D2SellPriceTables = {
  bases: {
    "short sword": { kind: "weapon", cost: 100, durability: 24, maxStack: 0 },
    "phase blade": { kind: "weapon", cost: 100, durability: 10, indestructible: true, maxStack: 0 },
    // Five defence at most, the way a Cap rolls 3 to 5.
    cap: { kind: "armor", cost: 64, maxAc: 5, durability: 12, maxStack: 0 },
    buckler: { kind: "armor", cost: 200, maxAc: 10, durability: 12, maxStack: 0 },
    arrows: { kind: "misc", cost: 35, maxStack: 350, durability: 0 },
    rune: { kind: "misc", cost: 5_000, durability: 0, maxStack: 0 },
    gem: { kind: "misc", cost: 3_000, durability: 0, maxStack: 0 },
    treasure: { kind: "misc", cost: 60_000, durability: 0, maxStack: 0 },
  },
  affixes: {
    bronze: { multiply: 512, add: 0 },
    "of the fox": { multiply: 1024, add: 200 },
  },
  itemStats: {
    strength: { multiply: 512, add: 0 },
    lifesteal: { multiply: 0, add: 750 },
  },
  setItems: {
    "angelic halo": { multiply: 2_048, add: 500 },
  },
  uniqueItems: {
    "raven frost": { multiply: 4_096, add: 100 },
  },
  npcs: {
    charsi: { sellMult: 1_024 },
    gheed: { sellMult: 512 },
  },
};

const ACT_ONE: D2SellPriceContext = { act: 1, difficulty: "normal", npc: "charsi" };

function price(overrides: Partial<Parameters<typeof d2SellPrice>[0]> = {}, context = ACT_ONE): number {
  return d2SellPrice({ base: "short sword", quality: "normal", ...overrides }, context, TABLES);
}

describe("Diablo II sell price", () => {
  it("starts from the base cost and halves a cracked weapon", () => {
    expect(price()).toBe(100);
    // A cracked weapon keeps half its cost; a cracked armour a quarter and a
    // half of the cost its own defence already bought.
    expect(price({ quality: "low" })).toBe(50);
    expect(price({ base: "cap", quality: "low", displayedArmor: 5 })).toBe(24);
  });

  it("prices armour by the defence it rolled, and divides an ethereal's bonus back out", () => {
    // 7 of a possible 10 defence: 200 * 7 / 10.
    expect(price({ base: "buckler", displayedArmor: 7 })).toBe(140);
    // Ethereal reads 10 on the sheet, which is a roll of trunc(10 * 2 / 3) = 6:
    // 200 * 6 / 10, then half for being ethereal.
    expect(price({ base: "buckler", displayedArmor: 10, ethereal: true })).toBe(60);
    // A weapon has no defence to scale: it only takes the ethereal half.
    expect(price({ ethereal: true })).toBe(50);
  });

  it("applies affix and stat columns at 1024 fixed point, truncating each step", () => {
    // multiply 512 is half again: 100 * 1.5.
    expect(price({ quality: "magic", affixes: ["bronze"] })).toBe(150);
    // multiply 1024 doubles, and the affix's own add lands on top.
    expect(price({ quality: "magic", affixes: ["of the fox"] })).toBe(400);
    // Two affixes run in order: 100 -> 150 -> 300 + 200.
    expect(price({ quality: "rare", affixes: ["bronze", "of the fox"] })).toBe(500);
    // A stat passes what it rolled: 100 * (1 + 10 * 512 / 1024) = 600.
    expect(price({ quality: "magic", stats: [{ stat: "strength", value: 10 }] })).toBe(600);
    // A stat with no multiply is a flat add, the way a staffmod's +skill is.
    expect(price({ quality: "magic", stats: [{ stat: "lifesteal", value: 3 }] })).toBe(850);
    // Decimals fall off at every step, not at the end.
    const odd: D2SellPriceTables = {
      ...TABLES,
      bases: { ...TABLES.bases, "short sword": { kind: "weapon", cost: 101, durability: 24, maxStack: 0 } },
    };
    expect(d2SellPrice(
      { base: "short sword", quality: "magic", stats: [{ stat: "strength", value: 1 }] },
      ACT_ONE, odd,
    )).toBe(151);
  });

  it("prices a set or unique from its own cost columns and ignores affixes", () => {
    // trunc(100 * 4096 / 1024) + 100.
    expect(price({ quality: "unique", setOrUnique: "raven frost" })).toBe(500);
    // The affix is ignored once the item is unique.
    expect(price({ quality: "unique", setOrUnique: "raven frost", affixes: ["of the fox"] })).toBe(500);
    expect(price({ quality: "set", setOrUnique: "angelic halo" })).toBe(700);
    // An unknown row leaves the base price alone rather than throwing.
    expect(price({ quality: "unique", setOrUnique: "not a set" })).toBe(100);
  });

  it("scales by durability and by stack, and leaves an indestructible base alone", () => {
    expect(price({ durability: { current: 12, max: 24 } })).toBe(50);
    expect(price({ durability: { current: 1, max: 24 } })).toBe(4);
    expect(price({ base: "phase blade", durability: { current: 1, max: 10 } })).toBe(100);
    // 100 of 350 arrows.
    expect(price({ base: "arrows", quantity: { current: 100, max: 350 } })).toBe(10);
    // A full stack is the whole cost.
    expect(price({ base: "arrows", quantity: { current: 350, max: 350 } })).toBe(35);
  });

  it("takes the merchant's sell mult, and never discounts a sale", () => {
    expect(price()).toBe(100);
    // Gheed's row pays half; a merchant with no row pays the full fixed point.
    expect(price({}, { act: 1, difficulty: "normal", npc: "gheed" })).toBe(50);
    expect(price({}, { act: 1, difficulty: "normal" })).toBe(100);
    // A recharge is never below one gold piece.
    expect(price({ durability: { current: 0, max: 24 } })).toBe(1);
  });

  it("caps the sale by act on Normal and by difficulty after that", () => {
    expect(d2SellPriceGoldCap(1, "normal")).toBe(5_000);
    expect(d2SellPriceGoldCap(2, "normal")).toBe(10_000);
    expect(d2SellPriceGoldCap(3, "normal")).toBe(15_000);
    expect(d2SellPriceGoldCap(4, "normal")).toBe(20_000);
    expect(d2SellPriceGoldCap(5, "normal")).toBe(25_000);
    for (const act of [1, 2, 3, 4, 5]) {
      expect(d2SellPriceGoldCap(act, "nightmare")).toBe(30_000);
      expect(d2SellPriceGoldCap(act, "hell")).toBe(35_000);
    }
    // A base worth more than the cap still only pays the cap.
    expect(price({ base: "treasure" }, { act: 1, difficulty: "normal" })).toBe(5_000);
    expect(price({ base: "treasure" }, { act: 2, difficulty: "normal" })).toBe(10_000);
    expect(price({ base: "treasure" }, { act: 1, difficulty: "hell" })).toBe(35_000);
  });

  it("adds what sits in the sockets before the gold cap", () => {
    // The host's own price plus each socketed base's cost.
    expect(price({ sockets: ["rune"] }, { act: 2, difficulty: "normal" })).toBe(5_100);
    expect(price({ sockets: ["gem", "gem"] }, { act: 2, difficulty: "normal" })).toBe(6_100);
    // Nothing is priced above the act's cap, sockets included.
    expect(price({ sockets: ["rune", "rune"] }, { act: 1, difficulty: "normal" })).toBe(5_000);
  });

  it("reads the game's own tables", () => {
    // Hand Axe costs 170 in the extract; a Cap rolls at most 5 defence.
    expect(D2_SELL_PRICE_TABLES.bases["hand axe"].cost).toBe(170);
    expect(D2_SELL_PRICE_TABLES.bases["cap"].maxAc).toBe(5);
    expect(D2_SELL_PRICE_TABLES.bases["cap"].kind).toBe("armor");
    expect(Object.keys(D2_SELL_PRICE_TABLES.uniqueItems).length).toBeGreaterThan(100);
    // Affixes are keyed by name, and one name spans many level rows: the tiers
    // are merged, so what a name costs does not depend on which row was read last.
    expect(Object.keys(D2_SELL_PRICE_TABLES.affixes).length).toBeGreaterThan(570);
    expect(D2_SELL_PRICE_TABLES.affixes["of dexterity"]).toEqual({ multiply: 0, add: 0 });
    // The resistance prefixes are the family priced apart by base; their tiers
    // stand beside the plain name, which reads the affix's first tier.
    expect(D2_SELL_PRICE_TABLES.affixes["shimmering"]).toEqual({ multiply: 0, add: 0 });
    expect(D2_SELL_PRICE_TABLES.affixes["shimmering (shld, level 6)"])
      .toEqual({ multiply: 1280, add: 500 });
    // Charsi is not the standard 1024 merchant: her row pays 960, so the axe's
    // 170 coins become trunc(170 * 960 / 1024) = 159.
    expect(D2_SELL_PRICE_TABLES.npcs["charsi"].sellMult).toBe(960);
    expect(d2SellPrice(
      { base: "hand axe", quality: "normal" },
      { act: 1, difficulty: "normal", npc: "charsi" },
      D2_SELL_PRICE_TABLES,
    )).toBe(159);
    expect(d2SellPrice(
      { base: "hand axe", quality: "normal" },
      { act: 1, difficulty: "normal", npc: "gheed" },
      D2_SELL_PRICE_TABLES,
    )).toBe(180);
  });

  it("leaves an unknown base at one gold", () => {
    expect(price({ base: "not an item" })).toBe(1);
  });
});
