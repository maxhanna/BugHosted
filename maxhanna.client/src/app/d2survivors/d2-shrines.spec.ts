import {
  D2_ACT_SHRINE_POOLS,
  D2_SHRINE_TYPES,
  shrineIndexForArea,
  shrineTypeForArea,
  shrineTypesForAct,
} from "./d2-shrines";

describe("D2 shrines", () => {
  it("lists every shrine in the game's book", () => {
    expect(Object.keys(D2_SHRINE_TYPES).length).toBe(19);
    for (const type of Object.values(D2_SHRINE_TYPES)) {
      expect(type.id).toBeTruthy();
      expect(type.name).toContain("Shrine");
      expect(type.message.length).toBeGreaterThan(0);
    }
  });

  it("keeps the book's own durations and recharges", () => {
    expect(D2_SHRINE_TYPES["armor"].durationSeconds).toBe(96);
    expect(D2_SHRINE_TYPES["armor"].rechargeSeconds).toBe(240);
    expect(D2_SHRINE_TYPES["experience"].durationSeconds).toBe(144);
    expect(D2_SHRINE_TYPES["experience"].rechargeSeconds).toBe(0);
    expect(D2_SHRINE_TYPES["refilling"].durationSeconds).toBe(0);
    expect(D2_SHRINE_TYPES["refilling"].rechargeSeconds).toBe(96);
    expect(D2_SHRINE_TYPES["portal"].durationSeconds).toBe(0);
    expect(D2_SHRINE_TYPES["portal"].rechargeSeconds).toBe(0);
    expect(D2_SHRINE_TYPES["stamina"].durationSeconds).toBe(192);
  });

  it("gives every pool only shrines that exist", () => {
    for (const [act, pool] of Object.entries(D2_ACT_SHRINE_POOLS)) {
      for (const id of pool) {
        expect(D2_SHRINE_TYPES[id]).withContext(`act ${act}: ${id}`).toBeDefined();
      }
      expect(shrineTypesForAct(Number(act)).map((type) => type.id)).toEqual([...pool]);
    }
  });

  it("gives each act its own types", () => {
    const pools = [1, 2, 3, 4, 5].map((act) => [...D2_ACT_SHRINE_POOLS[act]]);
    for (let first = 0; first < pools.length; first += 1) {
      for (let second = first + 1; second < pools.length; second += 1) {
        expect(pools[first]).withContext(`act ${first + 1} vs ${second + 1}`)
          .not.toEqual(pools[second]);
      }
    }
    // The hell shrines do not sell a portal home; the act V stones do.
    expect(D2_ACT_SHRINE_POOLS[4]).not.toContain("portal");
    expect(D2_ACT_SHRINE_POOLS[5]).toContain("portal");
    expect(D2_ACT_SHRINE_POOLS[3]).toContain("monster");
  });

  it("keeps an area's stone the same and inside its act's pool", () => {
    const areas = ["Blood Moor", "Cold Plains", "Stony Field", "Dark Wood", "Black Marsh", "Tamoe Highland"];
    for (const area of areas) {
      const type = shrineTypeForArea(1, area);
      expect(shrineTypeForArea(1, area).id).toBe(type.id);
      expect(D2_ACT_SHRINE_POOLS[1]).toContain(type.id);
    }
    for (let act = 1; act <= 5; act += 1) {
      for (const area of ["Rocky Waste", "Dry Hills", "Far Oasis", "Kurast Bazaar"]) {
        expect(D2_ACT_SHRINE_POOLS[act]).withContext(`act ${act} ${area}`)
          .toContain(shrineTypeForArea(act, area).id);
      }
    }
    // An act with no pool of its own falls back to Act I's.
    expect(shrineTypesForAct(9).map((type) => type.id))
      .toEqual([...D2_ACT_SHRINE_POOLS[1]]);
  });

  it("spreads areas across a pool without leaving it", () => {
    for (let length = 1; length <= 12; length += 1) {
      const index = shrineIndexForArea(length, "Blood Moor");
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(length);
    }
    expect(shrineIndexForArea(0, "Blood Moor")).toBe(0);
  });
});
