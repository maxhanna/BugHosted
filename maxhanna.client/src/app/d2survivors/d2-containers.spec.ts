import {
  CONTAINER_DEFS, CONTAINER_KIND_LABELS, CONTAINER_ROW, ContainerCollisionGrid, PROP_VARIANT_LABELS,
  PROP_VARIANT_OPEN_LABELS, PROP_VARIANT_ROWS, TRAP_DEFS, ZONE_CONTAINERS,
  applyContainerCollision, armorTable, containerDefAt, containerTreasureClassForDifficulty,
  initContainer, isMagicOrBetterDrop, operateContainer, populateContainers, rackEligibleRows,
  rollRackItem, rollRackQuality, weaponTable,
  type ContainerDef, type ContainerDropOptions, type ContainerInstance, type ContainerRng,
} from "./d2-containers";
import { D2_PROP_ART } from "./d2-props.generated";

function sequenceRng(values: number[]): ContainerRng {
  let index = 0;
  return { int: () => values[index++] ?? 0 };
}

function fakeHooks(drops: Array<{ quality?: string; code?: string }> = [{ quality: "magic" }]) {
  const calls: string[] = [];
  const dropOptions: ContainerDropOptions[] = [];
  return {
    calls,
    dropOptions,
    hooks: {
      drop: (options: ContainerDropOptions) => {
        calls.push("drop");
        dropOptions.push(options);
        return drops;
      },
      spawnMonster: () => { calls.push("monster"); },
      spawnElitePack: () => { calls.push("elite"); },
      applyBarrelEffect: () => { calls.push("barrel-effect"); },
      explodeBarrel: () => { calls.push("explode"); },
      setCollision: (blocked: boolean) => { calls.push(`collision:${blocked}`); },
      executeTrap: (trap: number) => { calls.push(`trap:${trap}`); },
    },
  };
}

function closedContainer(overrides: Partial<ContainerInstance> = {}): ContainerInstance {
  return {
    kind: "plain_chest",
    treasureClass: "Act 2 Chest A",
    evilUrn: false,
    nearLevelTransition: false,
    mode: "closed",
    locked: false,
    trapType: null,
    collision: true,
    ...overrides,
  };
}

describe("Diablo II containers", () => {
  it("resolves definitions by table row, not by id", () => {
    expect(CONTAINER_DEFS.every((def) => typeof def.operateFn === "number")).toBeTrue();
    expect(containerDefAt(CONTAINER_ROW.LargeUrn).kind).toBe("urn_jar_basket");
    expect(containerDefAt(CONTAINER_ROW.BarrelExploding).operateFn).toBe(7);
    expect(containerDefAt(CONTAINER_ROW.LargeChest).kind).toBe("plain_chest");
    expect(containerDefAt(CONTAINER_ROW.SparklyChest).kind).toBe("sparkly_chest");
    expect(CONTAINER_DEFS.indexOf(CONTAINER_DEFS[CONTAINER_ROW.Casket]!)).toBe(CONTAINER_ROW.Casket);
    expect(() => containerDefAt(999)).toThrowError(RangeError);
  });

  it("handles pre-opened objects with a 1-in-14 roll and skips loot and trap setup", () => {
    const def = containerDefAt(CONTAINER_ROW.PreOpenBarrel);
    const opened = initContainer(def, 40, sequenceRng([0]));
    expect(opened.mode).toBe("opened");
    expect(opened.trapType).toBeNull();
    expect(opened.locked).toBeFalse();
    expect(opened.collision).toBeFalse();
    const closed = initContainer(def, 40, sequenceRng([1, 0, 0, 0, 0]));
    expect(closed.mode).toBe("closed");
    expect(closed.collision).toBeTrue();
  });

  it("rolls creation traps and locks with the MonLvl1 thresholds", () => {
    const urn = containerDefAt(CONTAINER_ROW.LargeUrn);
    // monLvl1 40: trap threshold floor(40/8)+5 = 10, so roll 9 traps with type 5.
    const trapped = initContainer(urn, 40, sequenceRng([9, 5]));
    expect(trapped.trapType).toBe(5);
    const noTrap = initContainer(urn, 40, sequenceRng([10]));
    expect(noTrap.trapType).toBeNull();
    const chest = containerDefAt(CONTAINER_ROW.LargeChest);
    // monLvl1 40: lock threshold floor(40/2)+8 = 28, trap rolls first.
    const locked = initContainer(chest, 40, sequenceRng([99, 27, 12345]));
    expect(locked.locked).toBeTrue();
    expect(locked.unitSeed).toBe(12345);
    const unlocked = initContainer(chest, 40, sequenceRng([99, 28]));
    expect(unlocked.locked).toBeFalse();
    expect(unlocked.unitSeed).toBeUndefined();
  });

  it("populates groups 1, 3, 4, 5, and 6", () => {
    const anchor = { x: 100, y: 200 };
    const single = populateContainers(CONTAINER_ROW.Stash, anchor, sequenceRng([]));
    expect(single).toHaveSize(1);
    expect(single[0]!.defRow).toBe(CONTAINER_ROW.Stash);
    const randomVariant = populateContainers(CONTAINER_ROW.Urn, anchor, sequenceRng([0]));
    expect(randomVariant).toHaveSize(1);
    expect(CONTAINER_ROW[CONTAINER_DEFS[randomVariant[0]!.defRow]!.id as keyof typeof CONTAINER_ROW]).toBeDefined();
    const mixed = populateContainers(CONTAINER_ROW.BarrelExploding, anchor, sequenceRng([0]));
    expect(mixed.length).toBeGreaterThanOrEqual(2);
    expect(mixed.some((spawn) => containerDefAt(spawn.defRow).kind === "barrel")).toBeTrue();
    expect(mixed.some((spawn) => containerDefAt(spawn.defRow).kind === "exploding_barrel")).toBeTrue();
    expect(new Set(mixed.map((spawn) => spawn.groupKey)).size).toBe(1);
    const randomUrn = populateContainers(CONTAINER_ROW.LargeUrn, anchor, sequenceRng([3]));
    expect(randomUrn).toHaveSize(1);
    const cluster = populateContainers(CONTAINER_ROW.Crate, anchor, sequenceRng([1]));
    expect(cluster.length).toBeGreaterThanOrEqual(2);
    expect(cluster.every((spawn) => spawn.defRow === CONTAINER_ROW.Crate)).toBeTrue();
    const apart = Math.hypot(cluster[1]!.x - cluster[0]!.x, cluster[1]!.y - cluster[0]!.y);
    expect(apart).toBeLessThanOrEqual(32);
  });

  it("drops from urns 21/100 of the time and fires queued traps after the drop", () => {
    const trap = fakeHooks();
    const empty = closedContainer({ kind: "urn_jar_basket", trapType: 2 });
    const noDrop = operateContainer(empty, { classId: 0 }, sequenceRng([21]), trap.hooks);
    expect(noDrop.dropped).toHaveSize(0);
    expect(noDrop.trapsFired).toEqual([2]);
    expect(empty.mode).toBe("opened");
    expect(empty.collision).toBeFalse();
    expect(trap.calls).toEqual(["collision:false", "trap:2"]);

    const drop = fakeHooks([{ quality: "normal" }]);
    const urn = closedContainer({ kind: "urn_jar_basket", trapType: 3 });
    const dropped = operateContainer(urn, { classId: 0 }, sequenceRng([20]), drop.hooks);
    expect(dropped.dropped).toHaveSize(1);
    expect(dropped.trapsFired).toEqual([3]);
    expect(drop.calls).toEqual(["drop", "collision:false", "trap:3"]);
  });

  it("applies barrel effects, monster rolls, and drops in order", () => {
    const run = fakeHooks();
    const barrel = closedContainer({ kind: "barrel" });
    const result = operateContainer(barrel, { classId: 0 }, sequenceRng([8192, 20]), run.hooks);
    expect(result.barrelEffect).toBeTrue();
    expect(result.monsterSpawned).toBeTrue();
    expect(result.dropped).toHaveSize(1);
    expect(run.calls).toEqual(["barrel-effect", "monster", "drop", "collision:false"]);
    const noSpawn = operateContainer(closedContainer({ kind: "barrel" }), { classId: 0 },
      sequenceRng([8191, 21]), run.hooks);
    expect(noSpawn.monsterSpawned).toBeFalse();
    expect(noSpawn.dropped).toHaveSize(0);
  });

  it("explodes exploding barrels into the broken mode without loot", () => {
    const run = fakeHooks();
    const barrel = closedContainer({ kind: "exploding_barrel" });
    const result = operateContainer(barrel, { classId: 0 }, sequenceRng([]), run.hooks);
    expect(result.exploded).toBeTrue();
    expect(barrel.mode).toBe("broken");
    expect(result.dropped).toHaveSize(0);
    expect(run.calls).toEqual(["explode", "collision:false"]);
  });

  it("rolls casket monster spawns only when an item dropped", () => {
    const withItem = fakeHooks([{ quality: "normal" }]);
    const casket = closedContainer({ kind: "casket", trapType: 1 });
    const spawned = operateContainer(casket, { classId: 0 }, sequenceRng([8192]), withItem.hooks);
    expect(spawned.dropped).toHaveSize(1);
    expect(spawned.monsterSpawned).toBeTrue();
    expect(withItem.calls).toEqual(["drop", "monster", "collision:false", "trap:1"]);
    const noItem = fakeHooks([]);
    const none = operateContainer(closedContainer({ kind: "casket", trapType: null }),
      { classId: 0 }, sequenceRng([8192]), noItem.hooks);
    expect(none.monsterSpawned).toBeFalse();
    expect(noItem.calls).toEqual(["drop", "collision:false"]);
  });

  it("leaves plain chests empty 25% of the time unless locked", () => {
    const empty = fakeHooks();
    const chest = closedContainer();
    const result = operateContainer(chest, { classId: 0 }, sequenceRng([24]), empty.hooks);
    expect(result.dropCycles).toBe(0);
    expect(empty.calls).toEqual(["collision:false"]);
    const notEmpty = fakeHooks();
    const opened = operateContainer(closedContainer(), { classId: 0 }, sequenceRng([25]), notEmpty.hooks);
    expect(opened.dropCycles).toBe(1);
    expect(notEmpty.calls).toEqual(["drop", "collision:false"]);
    const lockedRuns = fakeHooks();
    const locked = operateContainer(closedContainer({ locked: true }),
      { classId: 6 }, sequenceRng([0]), lockedRuns.hooks);
    expect(locked.dropCycles).toBe(2);
    expect(locked.consumedKey).toBeFalse();
    expect(lockedRuns.calls).toEqual(["drop", "drop", "collision:false"]);
  });

  it("requires a key or class id 6 for locked containers without changing state", () => {
    const run = fakeHooks();
    const container = closedContainer({ locked: true });
    let asked = false;
    const refused = operateContainer(container, {
      classId: 0,
      consumeKey: () => { asked = true; return false; },
    }, sequenceRng([0]), run.hooks);
    expect(asked).toBeTrue();
    expect(refused.blocked).toBe("locked");
    expect(refused.opened).toBeFalse();
    expect(container.mode).toBe("closed");
    expect(container.locked).toBeTrue();
    expect(container.collision).toBeTrue();
    expect(run.calls).toEqual([]);

    let consumed = 0;
    const keyed = operateContainer(container, {
      classId: 0,
      consumeKey: () => { consumed += 1; return true; },
    }, sequenceRng([0]), run.hooks);
    expect(consumed).toBe(1);
    expect(keyed.opened).toBeTrue();
    expect(keyed.consumedKey).toBeTrue();
    expect(container.mode).toBe("opened");
  });

  it("forces sparkly chest quality with no magic find and repeats until magic or better", () => {
    const rareRun = fakeHooks();
    const rare = operateContainer(
      closedContainer({ kind: "sparkly_chest" }), { classId: 0 },
      sequenceRng([4]), rareRun.hooks,
    );
    expect(rare.dropCycles).toBe(1);
    expect(rareRun.dropOptions[0]!.forcedQuality).toBe("rare");
    expect(rareRun.dropOptions[0]!.magicFind).toBe(0);

    const magicRun = fakeHooks();
    operateContainer(closedContainer({ kind: "sparkly_chest" }), { classId: 0 },
      sequenceRng([5]), magicRun.hooks);
    expect(magicRun.dropOptions[0]!.forcedQuality).toBe("magic");

    const attempts: ContainerDropOptions[] = [];
    let cycle = 0;
    const hooks = {
      ...fakeHooks().hooks,
      drop: (options: ContainerDropOptions) => {
        attempts.push(options);
        cycle += 1;
        return cycle < 3 ? [{ quality: "normal" }, { code: "gld" }] : [{ quality: "magic" }];
      },
    };
    const sparkly = operateContainer(closedContainer({ kind: "sparkly_chest" }),
      { classId: 0 }, sequenceRng([50, 50, 50]), hooks);
    expect(attempts.length).toBe(3);
    expect(sparkly.dropCycles).toBe(3);
    expect(sparkly.dropped.some(isMagicOrBetterDrop)).toBeTrue();
    const alwaysBad = { ...hooks, drop: () => [{ quality: "normal" }] };
    const capped = operateContainer(closedContainer({ kind: "sparkly_chest" }),
      { classId: 0 }, sequenceRng([]), alwaysBad);
    expect(capped.dropCycles).toBe(11);
  });

  it("registers Evil Urn with OperateFn 68, PopulateFn 3 and InitFn 3", () => {
    const evilUrn = containerDefAt(CONTAINER_ROW.EvilUrn);
    expect(evilUrn.kind).toBe("evil_urn");
    expect(evilUrn.operateFn).toBe(68);
    expect(evilUrn.populateFn).toBe(3);
    expect(evilUrn.initFn).toBe(3);
    expect(evilUrn.lockable).toBeFalse();
    expect(evilUrn.preOperate).toBeFalse();
    expect(evilUrn.hasCollisionWhenClosed).toBeTrue();
    const single = populateContainers(CONTAINER_ROW.EvilUrn, { x: 10, y: 20 }, sequenceRng([]));
    expect(single).toHaveSize(1);
    expect(single[0]!.defRow).toBe(CONTAINER_ROW.EvilUrn);
    // Evil urns still roll creation traps.
    const trapped = initContainer(evilUrn, 40, sequenceRng([9, 4]));
    expect(trapped.trapType).toBe(4);
    expect(trapped.nearLevelTransition).toBeFalse();
  });

  it("spawns an elite pack and drops for evil urns away from level transitions", () => {
    const run = fakeHooks([{ quality: "normal" }]);
    const urn = closedContainer({ kind: "evil_urn", treasureClass: "Act 2 Chest C", trapType: 6 });
    const result = operateContainer(urn, { classId: 0 }, sequenceRng([]), run.hooks);
    expect(result.opened).toBeTrue();
    expect(result.elitePackSpawned).toBeTrue();
    expect(result.dropped).toHaveSize(1);
    expect(result.trapsFired).toEqual([6]);
    expect(run.calls).toEqual(["elite", "drop", "collision:false", "trap:6"]);
    expect(run.dropOptions[0]!.treasureClass).toBe("Act 2 Chest C");
    expect(urn.mode).toBe("opened");
  });

  it("skips the evil urn pack near a level transition but still drops and traps", () => {
    const run = fakeHooks([{ code: "gld" }]);
    const urn = closedContainer({ kind: "evil_urn", nearLevelTransition: true, trapType: 1 });
    const result = operateContainer(urn, { classId: 0 }, sequenceRng([]), run.hooks);
    expect(result.elitePackSpawned).toBeFalse();
    expect(result.monsterSpawned).toBeFalse();
    expect(result.dropped).toHaveSize(1);
    expect(result.trapsFired).toEqual([1]);
    expect(run.calls).toEqual(["drop", "collision:false", "trap:1"]);
  });

  it("registers weapon racks, armor stands and bookshelves as single-use unlocked props", () => {
    for (const row of [CONTAINER_ROW.WeaponRack, CONTAINER_ROW.ArmorStand, CONTAINER_ROW.Bookshelf]) {
      const def = containerDefAt(row);
      expect(def.lockable).toBeFalse();
      expect(def.preOperate).toBeFalse();
      expect(def.hasCollisionWhenClosed).toBeTrue();
      expect(initContainer(def, 40, sequenceRng([0, 0, 0])).trapType).toBeNull();
      expect(initContainer(def, 40, sequenceRng([0, 0, 0])).locked).toBeFalse();
      expect(populateContainers(row, { x: 10, y: 20 }, sequenceRng([]))).toHaveSize(1);
    }
    expect(CONTAINER_KIND_LABELS.weapon_rack).toBe("Weapon Rack");
    expect(CONTAINER_KIND_LABELS.armor_stand).toBe("Armor Stand");
    expect(CONTAINER_KIND_LABELS.bookshelf).toBe("Bookshelf");
    const weaponRack = containerDefAt(CONTAINER_ROW.WeaponRack);
    const armorStand = containerDefAt(CONTAINER_ROW.ArmorStand);
    expect(weaponRack.weaponTable).toBe(weaponTable);
    expect(armorStand.armorTable).toBe(armorTable);
    expect(weaponTable.some((row) => row.type === "orb" && row.isClassSpecific)).toBeTrue();
    expect(weaponTable.some((row) => row.name === "Crystal Sword")).toBeTrue();
    expect(weaponTable.some((row) => row.name === "Short Staff" && row.bitfield1 === 5)).toBeTrue();
    expect(weaponTable.some((row) => row.type === "bow" && row.bitfield1 === 1)).toBeTrue();
    expect(armorTable.some((row) => row.type === "ashd" && row.isClassSpecific)).toBeTrue();
    expect(armorTable.some((row) => row.type === "tors" && !row.isClassSpecific)).toBeTrue();
    expect(armorTable.some((row) => row.type === "grim")).toBeTrue();
  });

  it("picks eligible rack bases by area level and rolls quality without magic find", () => {
    const eligible = rackEligibleRows(weaponTable, 80, 5);
    expect(eligible.length).toBeGreaterThan(0);
    expect(eligible.every((row) => row.qlvl <= 79)).toBeTrue();
    const low = rackEligibleRows(weaponTable, 3, 1);
    expect(low.every((row) => row.qlvl <= 2)).toBeTrue();
    expect(rollRackQuality(sequenceRng([0]), false)).toBe("unique");
    expect(rollRackQuality(sequenceRng([1, 0]), false)).toBe("set");
    expect(rollRackQuality(sequenceRng([1, 1, 0]), false)).toBe("rare");
    expect(rollRackQuality(sequenceRng([1, 1, 1, 0]), false)).toBe("magic");
    expect(rollRackQuality(sequenceRng([1, 1, 1, 1]), false)).toBe("normal");
    expect(rollRackItem(weaponTable, 3, 1, sequenceRng([0, 1, 1, 1, 1]))?.ilvl).toBe(2);
    const run = fakeHooks();
    const dropped: Array<{ ilvl: number; rarity: string; name: string }> = [];
    const hooks = {
      ...run.hooks,
      dropRackItem: (_kind: string, ilvl: number, rarity: string, row: { name: string }) => {
        dropped.push({ ilvl, rarity, name: row.name });
        return { name: row.name, quality: rarity };
      },
    };
    const rack = closedContainer({ kind: "weapon_rack", areaLevel: 30, act: 2, treasureClass: "", trapType: null });
    const result = operateContainer(rack, { classId: 0 }, sequenceRng([0, 1, 1, 1, 1]), hooks);
    expect(result.opened).toBeTrue();
    expect(result.dropCycles).toBe(0);
    expect(dropped).toHaveSize(1);
    expect(dropped[0]!.ilvl).toBe(29);
    expect(dropped[0]!.rarity).toBe("normal");
    expect(rack.mode).toBe("opened");
    expect(rack.collision).toBeFalse();
  });

  it("uses the bookshelf pool instead of treasure classes", () => {
    const run = fakeHooks();
    const calls: string[] = [];
    const hooks = {
      ...run.hooks,
      dropBookshelfItem: () => {
        calls.push("bookshelf");
        return [{ code: "tsc" }];
      },
    };
    const shelf = closedContainer({ kind: "bookshelf", treasureClass: "", trapType: null });
    const result = operateContainer(shelf, { classId: 0 }, sequenceRng([0]), hooks);
    expect(result.opened).toBeTrue();
    expect(result.dropCycles).toBe(0);
    expect(result.dropped).toEqual([{ code: "tsc" }]);
    expect(calls).toEqual(["bookshelf"]);
    expect(run.calls).toEqual(["collision:false"]);
    expect(shelf.mode).toBe("opened");
    expect(shelf.collision).toBeFalse();
  });

  it("only operates a container once", () => {
    const run = fakeHooks();
    const container = closedContainer();
    operateContainer(container, { classId: 0 }, sequenceRng([99]), run.hooks);
    const again = operateContainer(container, { classId: 0 }, sequenceRng([99]), run.hooks);
    expect(again.blocked).toBe("already_open");
    expect(again.opened).toBeFalse();
  });

  it("knows the zone container rules and guaranteed sparkly chests", () => {
    expect(ZONE_CONTAINERS["Chaos Sanctuary"]!.noRandom).toBeTrue();
    expect(ZONE_CONTAINERS["Chaos Sanctuary"]!.rows).toHaveSize(0);
    expect(ZONE_CONTAINERS["Pit Level 2"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["The Crypt"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["The Mausoleum"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Ancient Tunnels"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Kurast Sewers Level 2"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Lower Kurast"]!.sparklyChests).toBe(3);
    expect(ZONE_CONTAINERS["Durance of Hate Level 2"]!.sparklyChests).toBe(2);
    expect(ZONE_CONTAINERS["Durance of Hate Level 3"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Glacial Trail"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Drifter Cavern"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Icy Cellar"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Abaddon"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Pit of Acheron"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Infernal Pit"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Rogue Encampment"]!.noRandom).toBeTrue();
    expect(ZONE_CONTAINERS["Glacial Trail"]!.rows.map((row) => containerDefAt(row).kind))
      .toContain("urn_jar_basket");
    // The schema's levelType pools and per-zone preset flags drive the table.
    expect(ZONE_CONTAINERS["Cold Plains"]!.levelType).toBe("ACT1_WILDERNESS");
    expect(ZONE_CONTAINERS["Cold Plains"]!.superChestPreset).toBeTrue();
    expect(ZONE_CONTAINERS["Blood Moor"]!.superChestPreset).toBeFalse();
    expect(ZONE_CONTAINERS["The Cave Level 2"]!.sparklyChestGuaranteed).toBeTrue();
    expect(ZONE_CONTAINERS["The Hole Level 2"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Stony Tomb Level 2"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Tal Rasha's Tomb"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Arachnid Lair"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Swampy Pit Level 3"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["River of Flame"]!.superChestPreset).toBeTrue();
    expect(ZONE_CONTAINERS["Arcane Sanctuary"]!.superChestPreset).toBeTrue();
    expect(ZONE_CONTAINERS["Kurast Bazaar"]!.superChestPreset).toBeTrue();
    expect(ZONE_CONTAINERS["Kurast Causeway"]!.superChestPreset).toBeFalse();
    expect(ZONE_CONTAINERS["Sewers"]!.levelType).toBe("ACT2_SEWERS");
    expect(ZONE_CONTAINERS["Kurast Sewers Level 1"]!.levelType).toBe("ACT3_SEWERS_AND_TEMPLES");
    expect(ZONE_CONTAINERS["Halls of the Dead"]!.levelType).toBe("ACT2_TOMBS");
    expect(ZONE_CONTAINERS["Halls of the Dead Level 2"]!.sparklyChestGuaranteed).toBeFalse();
    expect(ZONE_CONTAINERS["Halls of the Dead Level 2"]!.sparklyChests).toBeUndefined();
    expect(ZONE_CONTAINERS["Halls of the Dead Level 3"]!.sparklyChestGuaranteed).toBeTrue();
    expect(ZONE_CONTAINERS["Halls of the Dead Level 3"]!.sparklyChests).toBe(1);
    expect(ZONE_CONTAINERS["Maggot Lair"]!.superChestPreset).toBeTrue();
    expect(ZONE_CONTAINERS["Harem"]!.levelType).toBe("ACT2_PALACE_AND_ARCANE");
    expect(ZONE_CONTAINERS["Ancients' Way"]!.defaultEvilUrn).toBeTrue();
    expect(ZONE_CONTAINERS["Lower Kurast"]!.allowedKinds).toEqual(["urn_jar_basket"]);
    expect(ZONE_CONTAINERS["Lower Kurast"]!.rows.map((row) => containerDefAt(row).kind))
      .toEqual(["urn_jar_basket", "urn_jar_basket", "urn_jar_basket", "urn_jar_basket"]);
    expect(ZONE_CONTAINERS["Chaos Sanctuary"]!.allowedKinds).toEqual([]);
    expect(ZONE_CONTAINERS["Tal Rasha's Chamber"]!.levelType).toBe("ACT2_TOMBS");
    expect(ZONE_CONTAINERS["Tal Rasha's Chamber"]!.noRandom).toBeUndefined();
  });

  it("gives every extra prop variant its own real art and label", () => {
    const variants = [
      "loose_boulder", "rock", "dead_body", "corpse", "skeleton", "bone_pile",
      "stash", "goo_pile", "cocoon", "hollow_log", "basket", "crate", "chaos_seal",
    ];
    const rows = new Set<number>();
    for (const variant of variants) {
      const row = PROP_VARIANT_ROWS[variant]!;
      expect(containerDefAt(row).propVariant).toBe(variant);
      expect(PROP_VARIANT_LABELS[variant]).toBeTruthy();
      expect(PROP_VARIANT_OPEN_LABELS[variant]).toBeTruthy();
      expect(D2_PROP_ART[variant]!.length).toBeGreaterThan(0);
      expect(D2_PROP_ART[variant]![0]!.path).toContain("/objects/props/");
      rows.add(row);
    }
    expect(rows.size).toBe(variants.length);
    expect(D2_PROP_ART["chaos_seal"]).toHaveSize(5);
    expect(ZONE_CONTAINERS["Lower Kurast"]!.rows.map((row) => containerDefAt(row).propVariant))
      .toEqual(["basket", "hollow_log", "dead_body", "stash"]);
    expect(ZONE_CONTAINERS["Maggot Lair"]!.rows.map((row) => containerDefAt(row).propVariant)
      .filter(Boolean)).toEqual(["goo_pile", "cocoon"]);
    expect(ZONE_CONTAINERS["Durance of Hate Level 3"]!.rows.map((row) => containerDefAt(row).propVariant)
      .filter(Boolean)).toEqual(["bone_pile", "corpse"]);
  });

  it("toggles the tile collision grid and maps treasure classes by difficulty", () => {
    const grid = new ContainerCollisionGrid();
    applyContainerCollision(grid, 70, 90, true);
    expect(grid.hasTile(2, 2)).toBeTrue();
    applyContainerCollision(grid, 70, 90, false);
    expect(grid.hasTile(2, 2)).toBeFalse();
    expect(containerTreasureClassForDifficulty("Act 2 Chest A", "normal")).toBe("Act 2 Chest A");
    expect(containerTreasureClassForDifficulty("Act 2 Chest A", "nightmare")).toBe("Act 2 (N) Chest A");
    expect(containerTreasureClassForDifficulty("Act 2 Chest B", "hell")).toBe("Act 2 (H) Chest B");
    expect(Object.keys(TRAP_DEFS)).toHaveSize(8);
  });
});
