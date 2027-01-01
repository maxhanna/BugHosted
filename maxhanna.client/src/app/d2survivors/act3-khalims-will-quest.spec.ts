import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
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

function killAllSuperUniques(state: PlayerQuestState): ItemInstance[] {
  const drops: ItemInstance[] = [];
  for (const name of ["Geleb Flamefinger", "Ismail Vilehand", "Toorc Icefist"]) {
    drops.push(...onCouncilMemberKilled(state, name, "travincal"));
  }
  return drops;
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

  it("drops the Flail and a fallback Cube on the first Super Unique Council kill", () => {
    const state = questState();
    const first = onCouncilMemberKilled(state, "Geleb Flamefinger", "travincal");
    expect(first.map((item) => item.itemId)).toEqual(["khalims_flail", "horadric_cube"]);
    expect(first[0].stats?.lightningMax).toBe(20);
    expect(state.blackenedTempleStatus).not.toBe("COMPLETED");
    expect(onCouncilMemberKilled(state, "Ismail Vilehand", "travincal")).toEqual([]);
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

  it("blocks the Flail while the player holds it or Khalim's Will, and frees it when dropped", () => {
    const carried = questState();
    carried.inventory.push({
      uid: "flail", itemId: "khalims_flail", name: "Khalim's Flail",
      gridWidth: 2, gridHeight: 3, isQuestItem: true,
    });
    expect(killAllSuperUniques(carried).map((item) => item.itemId)).not.toContain("khalims_flail");

    const dropped = questState();
    expect(killAllSuperUniques(dropped).map((item) => item.itemId)).toContain("khalims_flail");

    const heldWill = questState();
    heldWill.inventory.push({
      uid: "will", itemId: "khalims_will", name: "Khalim's Will",
      gridWidth: 2, gridHeight: 3, isQuestItem: true,
    });
    expect(killAllSuperUniques(heldWill).map((item) => item.itemId)).not.toContain("khalims_flail");

    const completed = questState();
    completed.khalimsWillStatus = "COMPLETED";
    expect(killAllSuperUniques(completed)).toEqual([]);
  });

  it("forges Khalim's Will from all four relics and gives it zero level and attribute requirements", () => {
    const state = questState();
    for (const area of ["spider_cavern", "flayer_dungeon_3", "kurast_sewers_2"]) {
      state.inventory.push(...onGoldenChestOpened(state, area));
    }
    state.inventory.push(...killAllSuperUniques(state).filter((item) => item.itemId !== "horadric_cube"));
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
    state.inventory.push(...killAllSuperUniques(state).filter((item) => item.itemId !== "horadric_cube"));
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

describe("Council's Khalim's Flail drop for a party", () => {
  let fixtures: ComponentFixture<D2SurvivorsComponent>[] = [];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [D2SurvivorsComponent],
      providers: [{
        provide: D2SurvivorsService,
        useValue: new Proxy({
          lobbyMessage$: new Subject(),
          leaderboardUpdated$: new Subject(),
        }, {
          get: (target, property) => property in target
            ? (target as Record<string | symbol, unknown>)[property]
            : () => Promise.resolve([]),
        }),
      }],
    }).compileComponents();
  });

  afterEach(() => {
    for (const fixture of fixtures) fixture.destroy();
    fixtures = [];
  });

  function guestPlayer(connectionId: string, quests: string[]): any {
    return {
      connectionId, name: connectionId, classId: "amazon", level: 30,
      x: 0, y: 0, worldX: 0, worldY: 0, facingX: 0, facingY: 1, hpFraction: 1,
      animation: "idle", zone: "A3:Travincal", quests, seenAt: Date.now(),
    };
  }

  function createPlayer(quests: string[]): any {
    const fixture = TestBed.createComponent(D2SurvivorsComponent);
    fixtures.push(fixture);
    const coop = fixture.componentInstance as any;
    coop.currentAct = 3;
    coop.currentAreaIndex = coop.currentActDetails.areas
      .findIndex((area: { name: string }) => area.name === "Travincal");
    coop.difficulty = "normal";
    coop.inventory = Array.from({ length: coop.inventoryColumns * coop.inventoryRows }, () => null);
    coop.stash = Array.from({ length: coop.stashColumns * coop.stashRows }, () => null);
    coop.cube = Array.from({ length: coop.cubeSlotCount }, () => null);
    coop.itemDrops = [];
    coop.enemies = [];
    coop.coopZone = "A3:Travincal";
    coop.coopIsHost = true;
    coop.saveCharacterProfile();
    const key = coop.characterProfileKey(coop.selectedClass);
    coop.characterProfiles[key] = { ...coop.characterProfiles[key], quests: { normal: quests } };
    spyOn(coop, "persistRunProgress");
    return coop;
  }

  function flailDrops(coop: any): any[] {
    return coop.itemDrops.filter((drop: any) => drop.item?.name === "Khalim's Flail");
  }

  it("drops one Flail for each eligible player when one already holds it", () => {
    // The host already holds a Flail. The guest still needs it, so the Council pays out one Flail.
    const host = createPlayer([]);
    host.inventory[0] = host.createKhalimsFlail();
    host.coopPlayers = [guestPlayer("guest-needs", [])];
    host.handleCouncilMemberKilled({ x: 80, y: 80, miniBoss: true, customName: "Geleb Flamefinger" });
    expect(flailDrops(host).length).toBe(1);

    // The other way round: the host still needs it, the guest already owns it.
    const otherHost = createPlayer([]);
    otherHost.coopPlayers = [guestPlayer("guest-done", ["khalim-flail"])];
    otherHost.handleCouncilMemberKilled({ x: 80, y: 80, miniBoss: true, customName: "Geleb Flamefinger" });
    expect(flailDrops(otherHost).length).toBe(1);
  });

  it("refuses a duplicate Flail pickup when the player already holds one, and lets another player take it", () => {
    const guest = createPlayer([]);
    guest.coopIsHost = false;
    guest.inventory[0] = guest.createKhalimsFlail();
    const drop = {
      x: 80, y: 80, item: guest.createKhalimsFlail(),
      bob: 0, life: 45, pickupDelay: 0, notifiedFull: false,
    };
    guest.itemDrops = [drop];

    expect(flailDrops(guest).length).toBe(1);
    guest.collectGroundItem(drop);

    expect(guest.itemDrops).toContain(drop);
    expect(drop.life).toBeGreaterThan(0);
    expect(guest.inventory.filter((item: any) => item?.name === "Khalim's Flail").length).toBe(1);
    expect(guest.inventoryStatus).toContain("already hold");

    // The hero who still needs the Flail can pick the same drop up.
    const host = createPlayer([]);
    host.itemDrops = [drop];
    host.collectGroundItem(drop);
    expect(drop.life).toBe(0);
    expect(host.inventory.some((item: any) => item?.name === "Khalim's Flail")).toBeTrue();
  });

  it("sends the Flail the host drops for a guest who needs it through the coop loot sync", () => {
    const host = createPlayer([]);
    host.inventory[0] = host.createKhalimsFlail();
    host.coopPlayers = [guestPlayer("guest-needs", [])];
    host.handleCouncilMemberKilled({ x: 80, y: 80, miniBoss: true, customName: "Geleb Flamefinger" });
    expect(flailDrops(host).length).toBe(1);
    const hostDrop = flailDrops(host)[0];

    let sent: Array<{ itemId: string; itemJson: string; x: number; y: number }> = [];
    spyOn(host.coopService, "lootAdded").and.callFake((_zone: string, drops: any[]) => { sent = drops; });
    host.coopAnnounceLoot();
    expect(sent.some((entry) => entry.itemId === hostDrop.item.id)).toBeTrue();

    const guest = createPlayer([]);
    guest.coopIsHost = false;
    const taken = spyOn(guest.coopService, "lootTaken");
    guest.onCoopEvent({ type: "lootAdded", drops: sent } as any);
    expect(flailDrops(guest).length).toBe(1);
    const received = flailDrops(guest)[0];
    expect(received.item.id).toBe(hostDrop.item.id);

    guest.collectGroundItem(received);
    expect(received.life).toBe(0);
    guest.updateItemDrops(16);
    expect(flailDrops(guest).length).toBe(0);
    expect(guest.inventory.some((item: any) => item?.name === "Khalim's Flail")).toBeTrue();
    expect(taken).toHaveBeenCalledWith("A3:Travincal", hostDrop.item.id);

    host.onCoopEvent({ type: "lootTaken", itemId: hostDrop.item.id } as any);
    expect(flailDrops(host).length).toBe(0);
  });

  it("refuses a guest who already holds the Flail and lets the host take the drop", () => {
    const host = createPlayer([]);
    host.coopPlayers = [guestPlayer("guest-holds", ["khalim-flail"])];
    host.handleCouncilMemberKilled({ x: 80, y: 80, miniBoss: true, customName: "Geleb Flamefinger" });
    expect(flailDrops(host).length).toBe(1);

    let sent: Array<{ itemId: string; itemJson: string; x: number; y: number }> = [];
    spyOn(host.coopService, "lootAdded").and.callFake((_zone: string, drops: any[]) => { sent = drops; });
    host.coopAnnounceLoot();
    const hostDrop = flailDrops(host)[0];
    expect(sent.some((entry) => entry.itemId === hostDrop.item.id)).toBeTrue();

    const guest = createPlayer([]);
    guest.coopIsHost = false;
    guest.inventory[0] = guest.createKhalimsFlail();
    const taken = spyOn(guest.coopService, "lootTaken");
    guest.onCoopEvent({ type: "lootAdded", drops: sent } as any);
    expect(flailDrops(guest).length).toBe(1);
    const received = flailDrops(guest)[0];

    guest.collectGroundItem(received);
    expect(flailDrops(guest).length).toBe(1);
    expect(received.life).toBeGreaterThan(0);
    expect(guest.inventory.filter((item: any) => item?.name === "Khalim's Flail").length).toBe(1);
    expect(taken).not.toHaveBeenCalled();

    host.collectGroundItem(hostDrop);
    expect(host.inventory.some((item: any) => item?.name === "Khalim's Flail")).toBeTrue();
  });

  it("drops the Flail on the first Super Unique Council kill and not again for later kills", () => {
    const host = createPlayer([]);
    host.coopPlayers = [guestPlayer("guest-needs", [])];
    const geleb = { x: 80, y: 80, miniBoss: true, customName: "Geleb Flamefinger", hp: 100 };
    const toorc = { x: 90, y: 90, miniBoss: true, customName: "Toorc Icefist", hp: 100 };
    host.enemies = [geleb, toorc];

    host.handleCouncilMemberKilled(geleb);
    expect(flailDrops(host).length).toBe(2);

    geleb.hp = 0;
    toorc.hp = 0;
    host.handleCouncilMemberKilled(toorc);
    expect(flailDrops(host).length).toBe(2);
  });

  it("drops no Flail for a player who already has one in the Horadric Cube", () => {
    const host = createPlayer([]);
    host.cube[0] = host.createKhalimsFlail();
    host.coopPlayers = [guestPlayer("guest-needs", [])];
    host.handleCouncilMemberKilled({ x: 80, y: 80, miniBoss: true, customName: "Geleb Flamefinger" });
    expect(flailDrops(host).length).toBe(1);
  });

  it("refuses the Flail while the player has one in the inventory or the Horadric Cube", () => {
    const player = createPlayer([]);
    player.coopIsHost = false;
    const drop = {
      x: 80, y: 80, item: player.createKhalimsFlail(),
      bob: 0, life: 45, pickupDelay: 0, notifiedFull: false,
    };
    player.itemDrops = [drop];

    player.inventory[0] = player.createKhalimsFlail();
    player.collectGroundItem(drop);
    expect(drop.life).toBeGreaterThan(0);
    expect(player.inventory.filter((item: any) => item?.name === "Khalim's Flail").length).toBe(1);

    player.inventory[0] = null;
    player.cube[0] = player.createKhalimsFlail();
    player.collectGroundItem(drop);
    expect(drop.life).toBeGreaterThan(0);
    expect(player.cube.filter((item: any) => item?.name === "Khalim's Flail").length).toBe(1);

    player.cube[0] = null;
    player.collectGroundItem(drop);
    expect(drop.life).toBe(0);
    expect(player.inventory.some((item: any) => item?.name === "Khalim's Flail")).toBeTrue();
  });

  it("drops a golden chest relic for a guest when the completed host opens it, and blocks the host pickup", () => {
    const host = createPlayer([]);
    host.recordQuestCompleted("khalim", "normal");
    host.coopPlayers = [guestPlayer("guest-needs", [])];
    const chest = { x: 80, y: 80, bob: 0, open: false, life: 0, quest: "eye" as const };

    host.openChest(chest);
    const eyeDrops = host.itemDrops.filter((drop: any) => drop.item?.name === "Khalim's Eye");
    expect(eyeDrops.length).toBe(1);
    host.collectGroundItem(eyeDrops[0]);
    expect(eyeDrops[0].life).toBeGreaterThan(0);
    expect(host.inventory.some((item: any) => item?.name === "Khalim's Eye")).toBeFalse();
    expect(host.inventoryStatus).toContain("already completed");
  });

  it("uses every personal container for ownership and ignores the shared stash", () => {
    const player = createPlayer([]);
    const drop = {
      x: 80, y: 80, item: player.createKhalimsEye(),
      bob: 0, life: 45, pickupDelay: 0, notifiedFull: false,
    };
    player.itemDrops = [drop];

    const containers = [
      [player.inventory, 0], [player.equipment, "helmet"], [player.cube, 0], [player.personalStash, 0],
    ] as Array<[any, any]>;
    for (const [container, slot] of containers) {
      container[slot] = player.createKhalimsEye();
      player.collectGroundItem(drop);
      expect(drop.life).toBeGreaterThan(0);
      container[slot] = null;
    }

    player.sharedStash[0] = player.createKhalimsEye();
    player.collectGroundItem(drop);
    expect(drop.life).toBe(0);
    expect(player.inventory.some((item: any) => item?.name === "Khalim's Eye")).toBeTrue();
  });

  it("treats Khalim's Will as owning all four relics and blocks a duplicate Will pickup", () => {
    const player = createPlayer([]);
    player.inventory[0] = player.cubeKhalimsWillItem();
    expect(player.eligibleForKhalimRelic("khalims_eye")).toBeFalse();
    expect(player.eligibleForKhalimRelic("khalims_flail")).toBeFalse();
    expect(player.eligibleForKhalimRelic("khalims_will")).toBeFalse();
    player.itemDrops = [
      { x: 80, y: 80, item: player.createKhalimsEye(), bob: 0, life: 45, pickupDelay: 0, notifiedFull: false },
      { x: 80, y: 80, item: player.cubeKhalimsWillItem(), bob: 0, life: 45, pickupDelay: 0, notifiedFull: false },
    ];
    for (const drop of player.itemDrops) {
      player.collectGroundItem(drop);
      expect(drop.life).toBeGreaterThan(0);
    }
  });

  it("frees ownership when a relic is dropped so the player can re-farm it", () => {
    const player = createPlayer([]);
    player.runActive = true;
    player.activeTab = "run";
    player.inventory[0] = player.createKhalimsEye();
    player.dropKhalimPiece({ x: 80, y: 80 } as any, "Khalim's Eye", () => player.createKhalimsEye(), "KHALIM'S EYE");
    expect(player.itemDrops.length).toBe(0);

    player.dropInventoryItem(0);
    expect(player.inventory[0]).toBeNull();
    expect(player.itemDrops.some((drop: any) => drop.item?.name === "Khalim's Eye")).toBeTrue();

    player.dropKhalimPiece({ x: 80, y: 80 } as any, "Khalim's Eye", () => player.createKhalimsEye(), "KHALIM'S EYE");
    expect(player.itemDrops.filter((drop: any) => drop.item?.name === "Khalim's Eye").length).toBe(2);
    player.collectGroundItem(player.itemDrops[0]);
    expect(player.inventory.some((item: any) => item?.name === "Khalim's Eye")).toBeTrue();
  });

  it("blocks Khalim relics from the shared stash and from vendors", () => {
    const player = createPlayer([]);
    player.inventory[0] = player.createKhalimsFlail();
    spyOn(player, "retargetInventoryHover");
    player.stashTab = "shared";
    player.stashItemFromPack(0, player.inventory[0], { clientX: 0, clientY: 0 } as MouseEvent);
    expect(player.inventory[0]?.name).toBe("Khalim's Flail");
    expect(player.sharedStash.some((item: any) => item?.name === "Khalim's Flail")).toBeFalse();
    expect(player.inventoryStatus).toContain("shared stash");

    player.activeTab = "menu";
    player.menuPanel = "shop";
    player.sellInventoryItem(0);
    expect(player.inventory[0]?.name).toBe("Khalim's Flail");
    expect(player.shopMessage).toContain("cannot be sold");

    player.stashTab = "personal";
    player.stashItemFromPack(0, player.inventory[0], { clientX: 0, clientY: 0 } as MouseEvent);
    expect(player.personalStash.some((item: any) => item?.name === "Khalim's Flail")).toBeTrue();
  });

  it("blocks future drops and pickups only on the difficulty where Khalim's Will is completed", () => {
    const player = createPlayer([]);
    player.recordQuestCompleted("khalim", "normal");
    player.difficulty = "normal";
    const normalDrop = {
      x: 80, y: 80, item: player.createKhalimsEye(),
      bob: 0, life: 45, pickupDelay: 0, notifiedFull: false,
    };
    player.itemDrops = [normalDrop];
    player.collectGroundItem(normalDrop);
    expect(normalDrop.life).toBeGreaterThan(0);
    player.dropKhalimPiece({ x: 80, y: 80 } as any, "Khalim's Eye", () => player.createKhalimsEye(), "KHALIM'S EYE");
    expect(player.itemDrops.length).toBe(1);

    player.difficulty = "nightmare";
    player.dropKhalimPiece({ x: 80, y: 80 } as any, "Khalim's Eye", () => player.createKhalimsEye(), "KHALIM'S EYE");
    expect(player.itemDrops.length).toBe(2);
    const nightmareDrop = player.itemDrops[1];
    player.collectGroundItem(nightmareDrop);
    expect(nightmareDrop.life).toBe(0);
    expect(player.inventory.some((item: any) => item?.name === "Khalim's Eye")).toBeTrue();
  });
});
