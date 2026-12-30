import {
  AreaSpawnResult,
  LevelSpawnConfig,
  MonsterDef,
  PresetSpawn,
  Room,
  SpawnMask,
  createSpawnRng,
  selectWeightedSpecies,
  spawnAreaMonsters,
} from "./d2-monster-spawns";

function gridMask(width: number, height: number, walkable = true): boolean[][] {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => walkable));
}

function openRoom(
  width: number,
  height: number,
  patch: Partial<Room> = {},
): Room {
  return {
    id: "room-1",
    gridX: 0,
    gridY: 0,
    originX: 0,
    originY: 0,
    widthSubtiles: width,
    heightSubtiles: height,
    walkableMask: gridMask(width, height),
    safeZoneMask: gridMask(width, height, false),
    presetSpawns: [],
    ...patch,
  };
}

const BASIC_DEFS: MonsterDef[] = [
  { id: "fallen", rarity: 5, ranged: false, partyMin: 1, partyMax: 2 },
  { id: "archer", rarity: 1, ranged: true, partyMin: 1, partyMax: 2 },
  { id: "brute", rarity: 2, ranged: false, partyMin: 2, partyMax: 3 },
  { id: "uniqueA", rarity: 1, ranged: false, minion1: "fallen", minion2: "archer", partyMin: 2, partyMax: 4 },
  { id: "champA", rarity: 1, ranged: false, minion1: "fallen", partyMin: 3, partyMax: 3 },
  { id: "superA", rarity: 1, ranged: true, minion1: "fallen", minion2: "brute", partyMin: 2, partyMax: 3 },
];

function config(patch: Partial<LevelSpawnConfig> = {}): LevelSpawnConfig {
  return {
    numMon: 3,
    monDen: 100000,
    monUMin: 0,
    monUMax: 0,
    rangedSpawn: false,
    normalPool: ["fallen", "archer", "brute"],
    uniquePool: ["uniqueA", "champA"],
    ...patch,
  };
}

function proceduralPacks(result: AreaSpawnResult) {
  return result.packs.filter((pack) => pack.origin === "procedural");
}

describe("Diablo II two-pass monster spawns", () => {
  it("places preset DS1 spawns first at origin + local coordinates and blocks those subtiles", () => {
    const presets: PresetSpawn[] = [
      { localX: 1, localY: 1, kind: "SUPERUNIQUE", monPresetId: "superA" },
      { localX: 3, localY: 2, kind: "TILE_UNIQUE", monPresetId: "uniqueA" },
      { localX: 4, localY: 4, kind: "TILE_CHAMPION", monPresetId: "champA" },
      { localX: 5, localY: 5, kind: "STATIC_MONSTER", monPresetId: "fallen" },
    ];
    const room = openRoom(7, 7, {
      id: "blood-moor-room",
      gridX: 999,
      gridY: 999,
      originX: 100,
      originY: 200,
      presetSpawns: presets,
    });
    const result = spawnAreaMonsters({
      rooms: [room],
      config: config({ monUMin: 0, monUMax: 0 }),
      monsterDefs: BASIC_DEFS,
      seed: 42,
      eliteSpacing: 2,
    });

    const presetPacks = result.packs.filter((pack) => pack.origin === "preset");
    expect(presetPacks).toHaveSize(4);
    expect(result.presetEliteCount).toBe(3);
    expect(result.eliteCount).toBe(3);
    expect(result.proceduralEliteCount).toBe(0);

    const superLeader = presetPacks[0]!.monsters[0]!;
    expect(superLeader.kind).toBe("superUnique");
    expect(superLeader.localX).toBe(1);
    expect(superLeader.localY).toBe(1);
    expect(superLeader.x).toBe(101);
    expect(superLeader.y).toBe(201);
    expect(superLeader.countsTowardElite).toBeTrue();
    expect(presetPacks[0]!.eliteCount).toBe(1);
    expect(presetPacks[0]!.monsters.length).toBeGreaterThanOrEqual(2);
    for (const member of presetPacks[0]!.monsters.slice(1)) {
      expect(["fallen", "brute"]).toContain(member.species);
      expect(member.kind).toBe("normal");
      expect(member.countsTowardElite).toBeFalse();
      expect(Math.max(Math.abs(member.localX - 1), Math.abs(member.localY - 1))).toBe(1);
    }

    const staticPack = presetPacks[3]!;
    expect(staticPack.presetKind).toBe("STATIC_MONSTER");
    expect(staticPack.monsters).toHaveSize(1);
    expect(staticPack.eliteCount).toBe(0);
    expect(staticPack.monsters[0]!.x).toBe(105);
    expect(staticPack.monsters[0]!.y).toBe(205);

    const presetTiles = new Set(
      presetPacks.flatMap((pack) => pack.monsters.map((monster) => `${monster.localX},${monster.localY}`)),
    );
    for (const anchor of presets) {
      expect(presetTiles.has(`${anchor.localX},${anchor.localY}`)).toBeTrue();
    }

    for (const monster of result.monsters) {
      if (monster.preset) continue;
      expect(presetTiles.has(`${monster.localX},${monster.localY}`))
        .withContext("Pass 2 never overlaps a preset tile")
        .toBeFalse();
    }
    expect(new Set(result.monsters.map((monster) => monster.id)).size).toBe(result.monsters.length);
    expect(result.spawns).toBe(result.monsters);
  });

  it("clamps the density roll to a hard 10% per-subtile cap and treats zero density as off", () => {
    const defs: MonsterDef[] = [{ id: "grunt", rarity: 1, ranged: false, partyMin: 1, partyMax: 1 }];
    const room = openRoom(30, 30, { id: "field", walkableMask: new Uint8Array(900).fill(1) });
    const run = (monDen: number, seed: number) => spawnAreaMonsters({
      rooms: [room],
      config: config({
        numMon: 1,
        monDen,
        monUMin: 0,
        monUMax: 0,
        normalPool: ["grunt"],
        uniquePool: ["grunt"],
      }),
      monsterDefs: defs,
      seed,
    });

    let totalAnchors = 0;
    let totalTiles = 0;
    for (let seed = 0; seed < 30; seed += 1) {
      const result = run(100000, seed);
      const anchors = proceduralPacks(result).length;
      expect(anchors).toBeLessThanOrEqual(30 * 30);
      totalAnchors += anchors;
      totalTiles += 900;
    }
    const rate = totalAnchors / totalTiles;
    expect(rate).toBeGreaterThan(0.07);
    expect(rate).toBeLessThanOrEqual(0.115);

    for (let seed = 0; seed < 5; seed += 1) {
      expect(run(0, seed).monsters).withContext("monDen 0 disables procedural packs").toHaveSize(0);
    }

    const capped = run(100000, 7);
    const atCap = run(10000, 7);
    expect(proceduralPacks(atCap).map((pack) => pack.anchor))
      .toEqual(proceduralPacks(capped).map((pack) => pack.anchor));
  });

  it("skips safe-zone tiles and walkable islands that cannot fit a pack", () => {
    const defs: MonsterDef[] = [{ id: "grunt", rarity: 1, ranged: false, partyMin: 1, partyMax: 1 }];
    const width = 9;
    const height = 9;
    const safeMask = gridMask(width, height, false);
    for (let y = 0; y < height; y += 1) safeMask[y]![4] = true;
    const splitRoom = openRoom(width, height, { safeZoneMask: safeMask, id: "split" });

    for (let seed = 0; seed < 25; seed += 1) {
      const result = spawnAreaMonsters({
        rooms: [splitRoom],
        config: config({
          numMon: 1,
          monDen: 100000,
          monUMin: 0,
          monUMax: 0,
          normalPool: ["grunt"],
          uniquePool: ["grunt"],
        }),
        monsterDefs: defs,
        seed,
      });
      for (const monster of result.monsters) {
        expect(monster.localX).withContext("safe column stays clear").not.toBe(4);
      }
    }

    const islandMask = gridMask(5, 5, false);
    islandMask[2]![2] = true;
    const island = openRoom(5, 5, { walkableMask: islandMask, id: "island" });
    for (let seed = 0; seed < 40; seed += 1) {
      const result = spawnAreaMonsters({
        rooms: [island],
        config: config({
          numMon: 1,
          monDen: 100000,
          monUMin: 0,
          monUMax: 0,
          normalPool: ["grunt"],
          uniquePool: ["grunt"],
        }),
        monsterDefs: defs,
        seed,
      });
      expect(result.monsters).withContext("isolated tile has no neighbour subtiles").toHaveSize(0);
    }

    const safeAll: SpawnMask = gridMask(6, 6, true);
    const allSafe = openRoom(6, 6, { safeZoneMask: safeAll, id: "all-safe" });
    expect(spawnAreaMonsters({
      rooms: [allSafe],
      config: config({ numMon: 1, normalPool: ["grunt"], uniquePool: ["grunt"] }),
      monsterDefs: defs,
      seed: 1,
    }).packs).toHaveSize(0);
  });

  it("selects at most 13 distinct species weighted by rarity and biases ranged species", () => {
    const many: MonsterDef[] = Array.from({ length: 20 }, (_, index) => ({
      id: `m${index}`,
      rarity: index + 1,
      ranged: index % 2 === 0,
      partyMin: 1,
      partyMax: 1,
    }));
    const picked = selectWeightedSpecies(
      many.map((def) => def.id),
      25,
      many,
      createSpawnRng(9),
    );
    expect(picked).toHaveSize(13);
    expect(new Set(picked).size).toBe(13);

    const rareDefs: MonsterDef[] = [
      { id: "rare", rarity: 9, ranged: false, partyMin: 1, partyMax: 1 },
      { id: "common", rarity: 1, ranged: false, partyMin: 1, partyMax: 1 },
    ];
    let rarePicks = 0;
    for (let seed = 0; seed < 500; seed += 1) {
      const [pick] = selectWeightedSpecies(["rare", "common"], 1, rareDefs, createSpawnRng(seed));
      if (pick === "rare") rarePicks += 1;
    }
    expect(rarePicks).toBeGreaterThan(400);
    expect(rarePicks).toBeLessThan(490);

    const rangedDefs: MonsterDef[] = [
      { id: "melee", rarity: 1, ranged: false, partyMin: 1, partyMax: 1 },
      { id: "bow", rarity: 1, ranged: true, partyMin: 1, partyMax: 1 },
    ];
    let biasedRanged = 0;
    let unbiasedRanged = 0;
    for (let seed = 0; seed < 500; seed += 1) {
      const [biased] = selectWeightedSpecies(
        ["melee", "bow"], 1, rangedDefs, createSpawnRng(seed), { applyRangedBias: true, rangedBias: 3 },
      );
      const [plain] = selectWeightedSpecies(
        ["melee", "bow"], 1, rangedDefs, createSpawnRng(seed), { applyRangedBias: false },
      );
      if (biased === "bow") biasedRanged += 1;
      if (plain === "bow") unbiasedRanged += 1;
    }
    expect(biasedRanged).toBeGreaterThan(330);
    expect(biasedRanged).toBeLessThan(430);
    expect(unbiasedRanged).toBeGreaterThan(210);
    expect(unbiasedRanged).toBeLessThan(290);
  });

  it("rolls pack anchors in [monUMin, monUMax] and counts each champion unit individually", () => {
    const defs: MonsterDef[] = [
      { id: "normal", rarity: 1, ranged: false, partyMin: 1, partyMax: 1 },
      { id: "champ", rarity: 1, ranged: false, partyMin: 3, partyMax: 3 },
    ];
    const room = openRoom(24, 24, { id: "champion-room" });
    let foundChampionPack = false;
    for (let seed = 0; seed < 20 && !foundChampionPack; seed += 1) {
      const result = spawnAreaMonsters({
        rooms: [room],
        config: config({
          numMon: 2,
          monDen: 100000,
          monUMin: 3,
          monUMax: 3,
          normalPool: ["normal"],
          uniquePool: ["champ"],
        }),
        monsterDefs: defs,
        seed,
        eliteSpacing: 2,
      });
      expect(result.eliteTarget).toBe(3);
      expect(result.eliteCount).toBeLessThanOrEqual(3);
      const championPacks = result.packs.filter((pack) => pack.leaderKind === "champion");
      if (championPacks.length === 0) continue;
      foundChampionPack = true;
      const pack = championPacks[0]!;
      expect(pack.monsters.length).toBeGreaterThanOrEqual(1);
      expect(pack.eliteCount).toBe(pack.monsters.length);
      for (const monster of pack.monsters) {
        expect(monster.kind).toBe("champion");
        expect(monster.countsTowardElite).toBeTrue();
      }
      const counted = result.monsters.filter((monster) => monster.countsTowardElite).length;
      expect(counted).toBe(result.eliteCount);
      expect(result.eliteCount).toBeLessThanOrEqual(3);
    }
    expect(foundChampionPack).withContext("some seed promotes a champion pack").toBeTrue();
  });

  it("places unique minions from minion1/minion2 and keeps elite packs spaced apart", () => {
    const defs: MonsterDef[] = [
      { id: "normalA", rarity: 1, ranged: false, partyMin: 1, partyMax: 1 },
      { id: "normalB", rarity: 1, ranged: false, partyMin: 1, partyMax: 1 },
      { id: "uniqueA", rarity: 1, ranged: false, minion1: "normalA", minion2: "normalB", partyMin: 3, partyMax: 4 },
    ];
    const room = openRoom(26, 26, { id: "unique-room" });
    const spacing = 6;
    let foundUniquePack = false;
    for (let seed = 0; seed < 30; seed += 1) {
      const result = spawnAreaMonsters({
        rooms: [room],
        config: config({
          numMon: 2,
          monDen: 100000,
          monUMin: 2,
          monUMax: 2,
          normalPool: ["normalA", "normalB"],
          uniquePool: ["uniqueA"],
        }),
        monsterDefs: defs,
        seed,
        eliteSpacing: spacing,
      });
      expect(result.eliteTarget).toBe(2);
      expect(result.eliteCount).toBeLessThanOrEqual(2);
      const elites = result.packs.filter((pack) => pack.leaderKind !== "normal");
      for (const pack of elites) {
        const leader = pack.monsters[0]!;
        if (pack.leaderKind === "unique") {
          foundUniquePack = true;
          expect(pack.eliteCount).toBe(1);
          expect(leader.kind).toBe("unique");
          expect(leader.countsTowardElite).toBeTrue();
          for (const member of pack.monsters.slice(1)) {
            expect(member.kind).toBe("normal");
            expect(["normalA", "normalB"]).toContain(member.species);
            expect(member.countsTowardElite).toBeFalse();
          }
        } else {
          expect(pack.leaderKind).toBe("champion");
          expect(pack.eliteCount).toBe(pack.monsters.length);
          for (const monster of pack.monsters) {
            expect(monster.kind).toBe("champion");
            expect(monster.countsTowardElite).toBeTrue();
          }
        }
        expect(pack.monsters.length).toBeGreaterThanOrEqual(1);
      }
      for (let a = 0; a < elites.length; a += 1) {
        for (let b = a + 1; b < elites.length; b += 1) {
          const first = elites[a]!.anchor;
          const second = elites[b]!.anchor;
          expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThanOrEqual(spacing);
        }
      }
      const counted = result.monsters.filter((monster) => monster.countsTowardElite).length;
      expect(counted).toBe(result.eliteCount);
    }
    expect(foundUniquePack).withContext("some seed promotes a unique pack").toBeTrue();
  });

  it("is deterministic for a seed and changes with another seed", () => {
    const room = openRoom(22, 22, { id: "seeded-room", originX: 40, originY: -12 });
    const options = {
      rooms: [room],
      config: config({ numMon: 4, monDen: 100000, monUMin: 1, monUMax: 2, rangedSpawn: true }),
      monsterDefs: BASIC_DEFS,
      seed: 1337,
      difficulty: "nightmare" as const,
    };
    const first = spawnAreaMonsters(options);
    const second = spawnAreaMonsters(options);
    const other = spawnAreaMonsters({ ...options, seed: 1338 });
    expect(second).toEqual(first);
    expect(other).not.toEqual(first);
    expect(first.normalSpecies.length).toBeLessThanOrEqual(4);
    expect(new Set(first.normalSpecies).size).toBe(first.normalSpecies.length);
    expect(first.normalSpecies.length).toBeGreaterThan(0);
    for (const monster of first.monsters) {
      expect(monster.x).toBe(monster.localX + 40);
      expect(monster.y).toBe(monster.localY - 12);
    }
    const ids = first.monsters.map((monster) => monster.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
