import {
  act2ContainerTcName,
  containerTable,
  effectiveNoDrop,
  resolveContainerDrops,
  rollContainerQuality,
  type TreasureClassRow,
} from "./d2-container-drops";

describe("Act 2 container drops", () => {
  it("names the Act 2 chest tiers for each difficulty", () => {
    expect(act2ContainerTcName("normal", "A")).toBe("Act 2 Chest A");
    expect(act2ContainerTcName("nightmare", "B")).toBe("Act 2 (N) Chest B");
    expect(act2ContainerTcName("hell", "C")).toBe("Act 2 (H) Chest C");
  });

  it("scales NoDrop with the player count", () => {
    expect(effectiveNoDrop(100, 42, 0, 0)).toBe(100);
    expect(effectiveNoDrop(100, 42, 2, 0)).toBe(41);
    expect(effectiveNoDrop(1, 1, 2, 0)).toBe(0);
  });

  it("rolls positive picks and forced negative picks", () => {
    const table: Record<string, TreasureClassRow> = {
      Root: { name: "Root", picks: 2, unique: 0, set: 0, rare: 0, magic: 0, noDrop: 0, items: [{ code: "gld", prob: 1 }, { code: "amu", prob: 1 }] },
      Forced: { name: "Forced", picks: -2, unique: 0, set: 0, rare: 0, magic: 0, noDrop: 0, items: [{ code: "gld", prob: 1 }, { code: "amu", prob: 3 }] },
    };
    const rolls = [0.1, 0.9];
    let index = 0;
    const leaves = resolveContainerDrops("Root", table, 0, 0, () => rolls[index++] ?? 0);
    expect(leaves.map((leaf) => leaf.code)).toEqual(["gld", "amu"]);
    expect(leaves.every((leaf) => leaf.mf === 0)).toBeTrue();
    const forced = resolveContainerDrops("Forced", table, 0, 0, () => 0.5);
    expect(forced.map((leaf) => leaf.code)).toEqual(["gld", "amu"]);
  });

  it("expands nested pools and applies player scaling to the root NoDrop", () => {
    const table: Record<string, TreasureClassRow> = {
      Root: { name: "Root", picks: 1, unique: 0, set: 0, rare: 0, magic: 0, noDrop: 1, items: [{ code: "Pool", prob: 1 }] },
      Pool: { name: "Pool", picks: 1, unique: 0, set: 0, rare: 0, magic: 0, noDrop: 0, items: [{ code: "gld", prob: 1 }] },
    };
    expect(resolveContainerDrops("Root", table, 0, 0, () => 0.25)).toEqual([]);
    const scaled = resolveContainerDrops("Root", table, 2, 0, () => 0.25);
    expect(scaled.map((leaf) => leaf.code)).toEqual(["gld"]);
  });

  it("loads the shipped Act 2 chest pools", () => {
    const table = containerTable();
    expect(act2ContainerTcName("normal", "A") in table).toBeTrue();
    expect(act2ContainerTcName("nightmare", "B") in table).toBeTrue();
    expect(act2ContainerTcName("hell", "C") in table).toBeTrue();
    const leaves = resolveContainerDrops("Act 2 Chest C", table, 0, 0, () => 0.8, []);
    expect(leaves.length).toBeGreaterThan(0);
    expect(leaves.every((leaf) => leaf.mf === 0)).toBeTrue();
  });

  it("rolls quality from the TC modifier with no Magic Find", () => {
    const uniqueTc = { unique: 1024, set: 0, rare: 0, magic: 0 };
    expect(rollContainerQuality(uniqueTc, 1, 1, 0, () => 0.999)).toBe("unique");
    const plainTc = { unique: 0, set: 0, rare: 0, magic: 0 };
    expect(rollContainerQuality(plainTc, 1, 1, 0, () => 0.999)).toBe("inferior");
  });
});
