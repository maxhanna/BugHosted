import {
  canEnterDuranceOfHate,
  onCouncilMemberKilled,
  onGoldenChestOpened,
  onHitCompellingOrb,
  refreshQuestLogState,
  tryTransmuteKhalimsWill,
  type ItemInstance,
  type PlayerQuestState,
  type WorldObject,
} from "./act3_khalims_will_quest";

function questState(): PlayerQuestState {
  return {
    khalimsWillStatus: "NOT_STARTED",
    blackenedTempleStatus: "NOT_STARTED",
    councilSuperUniquesKilledInRun: new Set<string>(),
    compellingOrbSmashed: false,
    duranceStairsUnlocked: false,
    inventory: [],
    equippedMainHand: null,
    cubeContents: [],
  };
}

function orbObjects(): { orb: WorldObject; stairs: WorldObject } {
  return {
    orb: { id: "orb", type: "COMPELLING_ORB", areaId: "travincal" },
    stairs: { id: "stairs", type: "DURANCE_STAIRS", areaId: "travincal" },
  };
}

describe("Act III Khalim's Will quest hooks", () => {
  it("drops each golden chest relic once and stops after the quest completes", () => {
    const state = questState();
    const eye = onGoldenChestOpened(state, "spider_cavern");
    expect(eye.map((item) => item.itemId)).toEqual(["khalims_eye"]);
    state.inventory.push(...eye);
    expect(onGoldenChestOpened(state, "spider_cavern")).toEqual([]);
    expect(onGoldenChestOpened(state, "flayer_dungeon_3").map((item) => item.itemId))
      .toEqual(["khalims_brain"]);
    expect(onGoldenChestOpened(state, "kurast_sewers_2").map((item) => item.itemId))
      .toEqual(["khalims_heart"]);
    state.khalimsWillStatus = "COMPLETED";
    expect(onGoldenChestOpened(state, "spider_cavern")).toEqual([]);
    expect(onGoldenChestOpened(questState(), "unknown_area")).toEqual([]);
  });

  it("drops the Flail on the first Council kill, a backup Cube on the second, and completes on the third", () => {
    const state = questState();
    const first = onCouncilMemberKilled(state, "Geleb Flamefinger", "travincal");
    expect(first.map((item) => item.itemId)).toEqual(["khalims_flail"]);
    expect(first[0].stats?.lightningMax).toBe(20);
    state.inventory.push(...first);
    const second = onCouncilMemberKilled(state, "Ismail Vilehand", "travincal");
    expect(second.map((item) => item.itemId)).toEqual(["horadric_cube"]);
    expect(state.blackenedTempleStatus).not.toBe("COMPLETED");
    state.inventory.push(...second);
    const third = onCouncilMemberKilled(state, "Toorc Icefist", "travincal");
    expect(third).toEqual([]);
    expect(state.blackenedTempleStatus).toBe("COMPLETED");
    expect(state.councilSuperUniquesKilledInRun.size).toBe(3);
    expect(onCouncilMemberKilled(questState(), "Geleb Flamefinger", "kurast_bazaar")).toEqual([]);
  });

  it("does not drop the backup Cube when the player already owns one", () => {
    const state = questState();
    state.inventory.push({
      uid: "flail", itemId: "khalims_flail", name: "Khalim's Flail",
      gridWidth: 2, gridHeight: 3, isQuestItem: true,
    });
    state.inventory.push({
      uid: "cube", itemId: "horadric_cube", name: "Horadric Cube",
      gridWidth: 2, gridHeight: 2, isQuestItem: true,
    });
    expect(onCouncilMemberKilled(state, "Geleb Flamefinger", "travincal")).toEqual([]);
    expect(onCouncilMemberKilled(state, "Ismail Vilehand", "travincal")).toEqual([]);
  });

  it("forges Khalim's Will from all four relics and gives it zero level and attribute requirements", () => {
    const state = questState();
    for (const area of ["spider_cavern", "flayer_dungeon_3", "kurast_sewers_2"]) {
      state.inventory.push(...onGoldenChestOpened(state, area));
    }
    state.inventory.push(...onCouncilMemberKilled(state, "Geleb Flamefinger", "travincal"));
    refreshQuestLogState(state);
    expect(state.khalimsWillStatus).toBe("READY_TO_TRANSMUTE");
    state.cubeContents = state.inventory.splice(0);
    expect(state.cubeContents.length).toBe(4);
    const result = tryTransmuteKhalimsWill(state);
    expect(result.success).toBeTrue();
    expect(state.khalimsWillStatus).toBe("READY_TO_SMASH_ORB");
    expect(state.cubeContents.length).toBe(1);
    const will = state.cubeContents[0];
    expect(will.itemId).toBe("khalims_will");
    expect(will.gridWidth).toBe(2);
    expect(will.gridHeight).toBe(3);
    expect(will.stats?.levelReq).toBe(0);
    expect(will.stats?.strReq).toBe(0);
    expect(will.stats?.dexReq).toBe(0);
    expect(will.stats?.lightningMin).toBe(1);
    expect(will.stats?.lightningMax).toBe(40);
    expect(will.stats?.lifeLeechPercent).toBe(6);
    expect(will.stats?.manaLeechPercent).toBe(6);
    const invalid = questState();
    invalid.cubeContents = [will, will, will];
    expect(tryTransmuteKhalimsWill(invalid).success).toBeFalse();
  });

  it("requires Khalim's Will in the main hand to smash the Orb and gates the Durance", () => {
    const state = questState();
    const { orb, stairs } = orbObjects();
    expect(canEnterDuranceOfHate(state)).toBeFalse();
    expect(onHitCompellingOrb(state, orb, stairs).smashed).toBeFalse();
    state.cubeContents = [];
    state.inventory.push(...onCouncilMemberKilled(state, "Geleb Flamefinger", "travincal"));
    refreshQuestLogState(state);
    state.inventory.push({
      uid: "will", itemId: "khalims_will", name: "Khalim's Will",
      gridWidth: 2, gridHeight: 3, isQuestItem: true,
    });
    refreshQuestLogState(state);
    expect(state.khalimsWillStatus).toBe("READY_TO_SMASH_ORB");
    state.equippedMainHand = state.inventory[state.inventory.length - 1] as ItemInstance;
    state.inventory = state.inventory.filter((item) => item.itemId !== "khalims_will");
    const hit = onHitCompellingOrb(state, orb, stairs);
    expect(hit.smashed).toBeTrue();
    expect(hit.triggerRedMistVfx).toBeTrue();
    expect(orb.isDestroyed).toBeTrue();
    expect(stairs.isOpen).toBeTrue();
    expect(state.equippedMainHand).toBeNull();
    expect(state.khalimsWillStatus).toBe("COMPLETED");
    expect(canEnterDuranceOfHate(state)).toBeTrue();
    expect(onHitCompellingOrb(state, orb, stairs).smashed).toBeFalse();
  });
});
