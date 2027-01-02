import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import {
  D2SurvivorsComponent,
  GIDBINN_ALTAR_WORLD,
  GIDBINN_REWARD_ILVL,
} from "./d2survivors.component";

describe("Gidbinn altar", () => {
  async function createComponent(): Promise<any> {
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
    return TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
  }

  function flayerAreaIndex(coop: any): number {
    return coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Flayer Jungle",
    );
  }

  function standAtAltar(coop: any): void {
    coop.currentAct = 3;
    coop.currentAreaIndex = flayerAreaIndex(coop);
    coop.runActive = true;
    coop.arenaW = 500;
    coop.arenaH = 500;
    coop.playerX = 250;
    coop.playerY = 250;
    coop.currentChunkCoordX = 2;
    coop.currentChunkCoordY = -18;
    coop.currentChunkLocalX = 262;
    coop.currentChunkLocalY = 282;
    coop.projectionDpr = 1;
    coop.arenaRef = {
      nativeElement: {
        width: 500, height: 500, clientWidth: 500, clientHeight: 500,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
      },
    };
    spyOn(coop, "campaignImagePointToWorldFor").and.returnValue({ x: 10, y: 20 });
    spyOn(coop, "worldToArenaPoint").and.returnValue({ x: 250, y: 250 });
    spyOn(coop, "projectArenaPoint").and.callFake((x: number, y: number) => ({ x, y }));
    spyOn(coop, "campaignClearSpawnPoint").and.callFake((x: number, y: number) => ({ x, y }));
    spyOn(coop, "draw");
  }

  it("stands at the supplied Flayer Jungle point and nowhere else", async () => {
    const coop = await createComponent();
    standAtAltar(coop);

    expect(GIDBINN_ALTAR_WORLD).toEqual({ x: -2761.5, y: -22575 });
    expect(coop.gidbinnAltarPoint()).toEqual({ x: 250, y: 250 });
    expect(coop.gidbinnAltarAtClientPoint(250, 240)).withContext("click on the stone").toBeTrue();
    expect(coop.gidbinnAltarAtClientPoint(60, 240)).withContext("click beside the stone").toBeFalse();

    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Kurast Docks",
    );
    expect(coop.gidbinnAltarPoint()).toBeNull();
  });

  it("ignites, locks repeat use, and spawns a delayed Rat Man guardian pack", async () => {
    const coop = await createComponent();
    standAtAltar(coop);
    spyOn(coop, "persistRunProgress");
    coop.enemies = [];

    coop.useGidbinnAltar();

    expect(coop.gidbinnAltarUsed).toBeTrue();
    expect(coop.gidbinnAltarState).toBe("IGNITED_WAITING_SPAWN");
    expect(coop.gidbinnGuardianSpawnRemaining).toBeGreaterThan(0);
    expect(coop.gidbinnAltarFlameUntil).toBeGreaterThan(performance.now());
    expect(coop.enemies.length).withContext("guardian waits for the timer").toBe(0);

    coop.useGidbinnAltar();
    expect(coop.gidbinnAltarState).toBe("IGNITED_WAITING_SPAWN");
    expect(coop.gidbinnGuardianSpawnRemaining).toBeGreaterThan(0);

    coop.tickGidbinnAltar(1);
    expect(coop.gidbinnAltarState).toBe("IGNITED_WAITING_SPAWN");
    expect(coop.enemies.length).toBe(0);

    coop.tickGidbinnAltar(2);
    expect(coop.gidbinnAltarState).toBe("GUARDIAN_ACTIVE");
    const carriers = coop.enemies.filter((enemy: any) => enemy.gidbinnCarrier);
    expect(carriers.length).toBe(1);
    expect(["boss", "champion"]).toContain(carriers[0].kind);
    expect(carriers[0].species).toBe("fetish");
    expect(carriers[0].gidbinnGuardian).toBeTrue();
    const minions = coop.enemies.filter((enemy: any) => !enemy.gidbinnCarrier);
    expect(minions.length).toBeGreaterThan(0);
    expect(minions.length).toBeLessThanOrEqual(3);
    expect(minions.every((enemy: any) => enemy.species === "fetish")).toBeTrue();
  });

  it("keeps the pending timer through a trip to town and respawns the guardian on return", async () => {
    const coop = await createComponent();
    standAtAltar(coop);
    spyOn(coop, "persistRunProgress");
    coop.enemies = [];
    coop.useGidbinnAltar();

    const flayerIndex = coop.currentAreaIndex;
    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Kurast Docks",
    );
    coop.tickGidbinnAltar(2.5);
    expect(coop.gidbinnAltarState).toBe("GUARDIAN_ACTIVE");
    expect(coop.enemies.length).withContext("no spawn while the player is in town").toBe(0);

    coop.currentAreaIndex = flayerIndex;
    coop.tickGidbinnAltar(0.1);
    expect(coop.enemies.filter((enemy: any) => enemy.gidbinnCarrier).length).toBe(1);
  });

  it("names the altar under the cursor in its current state", async () => {
    const coop = await createComponent();
    standAtAltar(coop);

    coop.updateHoveredDoorTooltip({ clientX: 250, clientY: 240 } as PointerEvent);
    expect(coop.hoveredDoorTooltip?.name).toBe("The Gidbinn Altar · click to take the blade");

    coop.gidbinnAltarUsed = true;
    coop.gidbinnAltarState = "COMPLETED";
    coop.updateHoveredDoorTooltip({ clientX: 250, clientY: 240 } as PointerEvent);
    expect(coop.hoveredDoorTooltip?.name).toBe("The Gidbinn Altar · the blade is gone");
  });

  it("runs the Ormus to Asheara to Ormus turn-in with a free Iron Wolf and rare ring", async () => {
    const coop = await createComponent();
    standAtAltar(coop);
    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Kurast Docks",
    );
    coop.playerHp = coop.effectivePlayerMaxHp;
    spyOn(coop, "persistRunProgress");
    coop.saveCharacterProfile();
    const key = coop.characterProfileKey(coop.selectedClass);
    coop.characterProfiles[key] = { ...coop.characterProfiles[key], quests: {}, gidbinnSteps: undefined };
    coop.inventory = Array.from(
      { length: coop.inventoryColumns * coop.inventoryRows },
      () => null,
    );
    coop.inventory[0] = coop.createGidbinn();
    coop.activeMercenary = null;

    expect(GIDBINN_REWARD_ILVL).toEqual({ normal: 21, nightmare: 35, hell: 75 });

    coop.turnInAct3Quest("blade");
    expect(coop.inventory.some((item: any) => item?.name === "The Gidbinn")).toBeFalse();
    expect(coop.gidbinnQuestStep()).toBe("TALK_TO_ASHEARA");
    expect(coop.activeMercenary).toBeNull();

    coop.advanceAshearaGidbinnTurnIn();
    expect(coop.activeMercenary?.name).toBe("Iron Wolf");
    expect(coop.gidbinnQuestStep()).toBe("RETURN_TO_ORMUS");

    coop.turnInAct3Quest("blade");
    expect(coop.questCompletedInDifficulty("blade")).toBeTrue();
    expect(coop.questCompletedInDifficulty("blade_of_the_old_religion")).toBeTrue();
    const rings = coop.inventory.filter(
      (item: any) => item?.rarity === "rare" && item?.slot === "ring",
    );
    expect(rings.length).toBe(1);
    expect(rings[0].ilvl).toBe(GIDBINN_REWARD_ILVL.normal);
  });

  it("does not replace an existing living or dead mercenary at Asheara", async () => {
    const coop = await createComponent();
    standAtAltar(coop);
    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Kurast Docks",
    );
    spyOn(coop, "persistRunProgress");
    coop.saveCharacterProfile();
    const key = coop.characterProfileKey(coop.selectedClass);
    coop.characterProfiles[key] = { ...coop.characterProfiles[key], quests: {}, gidbinnSteps: undefined };
    coop.inventory = Array.from(
      { length: coop.inventoryColumns * coop.inventoryRows },
      () => null,
    );
    coop.inventory[0] = coop.createGidbinn();
    const existing = { name: "Azrael", alive: false, reviveCost: 500 };
    coop.activeMercenary = existing;

    coop.turnInAct3Quest("blade");
    coop.advanceAshearaGidbinnTurnIn();
    expect(coop.activeMercenary).toBe(existing);
    expect(coop.gidbinnQuestStep()).toBe("RETURN_TO_ORMUS");
  });
});
