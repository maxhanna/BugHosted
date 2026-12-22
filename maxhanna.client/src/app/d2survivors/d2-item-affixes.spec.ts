import { D2_AFFIXES, eligibleAffixes, rollMagicAffixes, rollRareRewardAffixes, type D2Affix } from "./d2-item-affixes";

const RING = { name: "Ring", slot: "ring", equipmentType: "ring" } as const;

describe("Akara's quest ring affix rolls", () => {
  it("filters the ring pool by affix level only, taking rings up to that level", () => {
    for (const alvl of [7, 30, 60]) {
      const pool = eligibleAffixes(RING, alvl);
      expect(pool.length).toBeGreaterThan(0);
      for (const affix of pool) {
        expect(affix.targets).toContain("ring");
        expect(affix.affixLevel).toBeLessThanOrEqual(alvl);
        expect(affix.reqLvl).toBeGreaterThanOrEqual(0);
      }
      const prefixes = eligibleAffixes(RING, alvl, "prefix");
      const suffixes = eligibleAffixes(RING, alvl, "suffix");
      expect(prefixes.every((affix) => affix.kind === "prefix")).toBeTrue();
      expect(suffixes.every((affix) => affix.kind === "suffix")).toBeTrue();
      // Every ring affix that unlocks at or below the level is in the pool.
      const expected = D2_AFFIXES.filter((affix) => (
        affix.targets.includes("ring") && affix.affixLevel <= alvl
      ));
      expect(pool.length).toBe(expected.length);
    }
  });

  it("rolls one prefix (25%), one suffix (50%), or both (25%) on the normal ring", () => {
    const prefixes = eligibleAffixes(RING, 7, "prefix");
    const suffixes = eligibleAffixes(RING, 7, "suffix");
    const firstThen = (...values: number[]): (() => number) => {
      let index = 0;
      return () => values[Math.min(index++, values.length - 1)];
    };
    expect(rollMagicAffixes(prefixes, suffixes, firstThen(0.1, 0, 0)).map((affix) => affix.kind))
      .toEqual(["prefix", "suffix"]);
    expect(rollMagicAffixes(prefixes, suffixes, firstThen(0.3, 0)).map((affix) => affix.kind))
      .toEqual(["prefix"]);
    expect(rollMagicAffixes(prefixes, suffixes, firstThen(0.6, 0)).map((affix) => affix.kind))
      .toEqual(["suffix"]);
    // Over many rolls the three outcomes land near 25% / 25% / 50%.
    const counts = { prefix: 0, suffix: 0, both: 0 };
    for (let index = 0; index < 4000; index += 1) {
      const picks = rollMagicAffixes(prefixes, suffixes);
      if (picks.length === 2) counts.both += 1;
      else if (picks[0]?.kind === "prefix") counts.prefix += 1;
      else counts.suffix += 1;
    }
    expect(counts.prefix / 4000).toBeGreaterThan(0.2);
    expect(counts.prefix / 4000).toBeLessThan(0.3);
    expect(counts.both / 4000).toBeGreaterThan(0.2);
    expect(counts.both / 4000).toBeLessThan(0.3);
    expect(counts.suffix / 4000).toBeGreaterThan(0.45);
    expect(counts.suffix / 4000).toBeLessThan(0.55);
  });

  it("always picks at least one magic affix when one side of the pool is empty", () => {
    const prefixes = eligibleAffixes(RING, 7, "prefix");
    const suffixes = eligibleAffixes(RING, 7, "suffix");
    expect(rollMagicAffixes(prefixes, [], () => 0.1).length).toBe(1);
    expect(rollMagicAffixes(prefixes, [], () => 0.1)[0].kind).toBe("prefix");
    expect(rollMagicAffixes([], suffixes, () => 0.1).length).toBe(1);
    expect(rollMagicAffixes([], suffixes, () => 0.1)[0].kind).toBe("suffix");
    expect(rollMagicAffixes(prefixes, [], () => 0.6)[0].kind).toBe("prefix");
    expect(rollMagicAffixes([], suffixes, () => 0.3)[0].kind).toBe("suffix");
    expect(rollMagicAffixes([], [], () => 0.1)).toEqual([]);
  });

  it("rolls three to six rare ring affixes with equal weight per count and no shared group", () => {
    const hellPrefixes = eligibleAffixes(RING, 60, "prefix");
    const hellSuffixes = eligibleAffixes(RING, 60, "suffix");
    for (const [roll, wanted] of [[0, 3], [0.25, 4], [0.5, 5], [0.75, 6]] as const) {
      const picks = rollRareRewardAffixes(hellPrefixes, hellSuffixes, () => roll);
      expect(picks.length).withContext(`count for roll ${roll}`).toBe(wanted);
    }
    for (const alvl of [30, 60]) {
      const prefixes = eligibleAffixes(RING, alvl, "prefix");
      const suffixes = eligibleAffixes(RING, alvl, "suffix");
      for (let trial = 0; trial < 300; trial += 1) {
        const picks = rollRareRewardAffixes(prefixes, suffixes);
        expect(picks.length).toBeGreaterThanOrEqual(3);
        expect(picks.length).toBeLessThanOrEqual(6);
        const byKinds = { prefix: picks.filter((affix) => affix.kind === "prefix"), suffix: picks.filter((affix) => affix.kind === "suffix") };
        expect(byKinds.prefix.length).toBeLessThanOrEqual(3);
        expect(byKinds.suffix.length).toBeLessThanOrEqual(3);
        expect(new Set(picks).size).toBe(picks.length);
        const keysOf = (affix: D2Affix): string[] => [
          affix.name.trim().toLowerCase(),
          ...affix.rolls.map((roll) => String(roll.stat)),
        ];
        for (const side of [byKinds.prefix, byKinds.suffix]) {
          const seen = new Set<string>();
          for (const affix of side) {
            for (const key of keysOf(affix)) {
              expect(seen.has(key)).withContext(`duplicate affix group ${key}`).toBeFalse();
              seen.add(key);
            }
          }
        }
      }
    }
  });
});
