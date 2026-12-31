import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2_SCROLL_OF_INIFUSS_ART } from "./d2-scroll-of-inifuss-assets.generated";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("Tree of Inifuss and Scroll of Inifuss", () => {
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

  function standInDarkWood(coop: any): void {
    coop.currentAct = 1;
    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Dark Wood",
    );
    coop.runActive = true;
    coop.activeTab = "run";
    coop.arenaW = 500;
    coop.arenaH = 500;
    coop.playerX = 250;
    coop.playerY = 250;
    coop.projectionDpr = 1;
    coop.arenaRef = {
      nativeElement: {
        width: 500, height: 500, clientWidth: 500, clientHeight: 500,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
      },
    };
    spyOn(coop, "projectArenaPoint").and.callFake((x: number, y: number) => ({ x, y }));
  }

  function quietGround(coop: any): void {
    coop.inventory = Array.from({ length: 40 }, () => null);
    coop.stash = [];
    coop.cube = [];
    coop.equipment = {};
    coop.itemDrops = [];
    spyOn(coop, "recordQuestCompleted");
    spyOn(coop, "persistRunProgress");
    spyOn(coop, "campaignImagePointToWorldFor").and.callFake(
      (_entry: unknown, x: number, y: number) => ({ x, y }),
    );
    spyOn(coop, "worldToArenaPoint").and.callFake(
      (x: number, y: number) => ({ x: x / 10, y: y / 10 }),
    );
    spyOn(coop, "campaignClearSpawnPoint").and.callFake(
      (x: number, y: number) => ({ x, y }),
    );
  }

  it("hangs the tree tooltip over the authored Dark Wood clearing, trunk foot included", async () => {
    const coop = await createComponent();
    standInDarkWood(coop);
    spyOn(coop, "questCompletedInDifficulty").and.returnValue(false);
    spyOn(coop, "campaignImagePointToWorldFor").and.returnValue({ x: 700, y: 900 });
    spyOn(coop, "worldToArenaPoint").and.returnValue({ x: 250, y: 300 });
    spyOn(coop, "minimapDoorAtClientPoint").and.returnValue(null);
    spyOn(coop, "updateHoveredEnemy");
    spyOn(coop, "updateHoveredGroundPickup");
    spyOn(coop, "updateHoveredPortalTooltip");
    spyOn(coop, "updateHoveredChestTooltip");
    spyOn(coop, "updateHoveredDoorTooltip");
    spyOn(coop, "updateHoveredNpcTooltip");
    spyOn(coop, "arenaWorldPointAt").and.returnValue(null);

    // The tree sprite is drawn at the world atlas scale, not at raw worldZoom.
    const treeScale = coop.inifussTreeRenderScale();
    expect(treeScale).toBeCloseTo(2.1 * 60 * Math.SQRT2 / 160, 5);

    coop.onArenaPointerMove({ pointerType: "mouse", clientX: 250, clientY: 230 } as PointerEvent);

    expect(coop.campaignImagePointToWorldFor)
      .toHaveBeenCalledWith(jasmine.anything(), 3120, 4128);
    expect(coop.hoveredInifussTooltip?.name).toBe("The Tree of Inifuss · click to cut the bark");
    expect(coop.hoveredInifussTooltip?.x).toBe(250);
    expect(coop.hoveredInifussTooltip?.y).toBeLessThan(300);

    coop.onArenaPointerMove({
      pointerType: "mouse", clientX: 250, clientY: 300 + 35 * treeScale,
    } as PointerEvent);
    expect(coop.hoveredInifussTooltip).withContext("the foot of the trunk is clickable").not.toBeNull();

    coop.onArenaPointerMove({
      pointerType: "mouse", clientX: 250, clientY: 300 + 40 * treeScale,
    } as PointerEvent);
    expect(coop.hoveredInifussTooltip).withContext("ground below the trunk foot").toBeNull();

    coop.onArenaPointerMove({
      pointerType: "mouse", clientX: 250, clientY: 300 - 210 * treeScale,
    } as PointerEvent);
    expect(coop.hoveredInifussTooltip).withContext("air above the tree crown").toBeNull();

    coop.onArenaPointerMove({ pointerType: "mouse", clientX: 10, clientY: 230 } as PointerEvent);
    expect(coop.hoveredInifussTooltip).withContext("empty ground beside the tree").toBeNull();

    coop.onArenaPointerMove({ pointerType: "mouse", clientX: 250, clientY: 230 } as PointerEvent);
    coop.onArenaPointerLeave();
    expect(coop.hoveredInifussTooltip).toBeNull();

    coop.questCompletedInDifficulty.and.returnValue(true);
    coop.updateHoveredInifussTooltip({ pointerType: "mouse", clientX: 250, clientY: 230 } as PointerEvent);
    expect(coop.hoveredInifussTooltip?.name).toBe("The Tree of Inifuss · the bark is taken");
  });

  it("walks up to the tree when far, then cuts the bark at its real image point", async () => {
    const coop = await createComponent();
    standInDarkWood(coop);
    quietGround(coop);
    coop.playerX = 100;
    coop.playerY = 100;
    spyOn(coop, "questCompletedInDifficulty").and.returnValue(false);
    const startMove = spyOn(coop, "startClickGroundMove");

    coop.beginInifussTreeApproach();

    expect(startMove).toHaveBeenCalledWith(312, 430.8);
    expect(coop.inifussTreeApproachPending).toBeTrue();

    coop.playerX = 312;
    coop.playerY = 430;
    coop.settleInifussTreeApproach();

    expect(coop.inifussTreeApproachPending).toBeFalse();
    expect(coop.itemDrops.length).toBe(1);
    expect(coop.itemDrops[0].item.name).toBe("Scroll of Inifuss");
    expect(coop.campaignImagePointToWorldFor)
      .toHaveBeenCalledWith(jasmine.anything(), 3120, 4128);
    expect(coop.itemDrops[0].x).toBe(312);
    expect(coop.itemDrops[0].y).toBe(432.8);
  });

  it("picks up the Scroll of Inifuss with the HD icon and opens the scroll panel", async () => {
    const coop = await createComponent();
    standInDarkWood(coop);
    quietGround(coop);
    spyOn(coop, "questCompletedInDifficulty").and.returnValue(false);

    coop.takeInifussScroll();
    const drop = coop.itemDrops[0];
    expect(drop.item.art).toBe(D2_SCROLL_OF_INIFUSS_ART.icons.scroll);
    expect(coop.inifussScrollOpen).toBeFalse();

    coop.collectGroundItem(drop);

    expect(coop.inifussScrollOpen).toBeTrue();
    expect(coop.recordQuestCompleted).toHaveBeenCalledWith("inifuss");
    expect(coop.inventory.some((item: any) => item?.name === "Scroll of Inifuss")).toBeTrue();
    expect(drop.life).toBe(0);
  });

  it("uses both HD icons and lays the run's rune order on the original D2R scroll art", async () => {
    const coop = await createComponent();
    spyOn(coop, "cairnStoneOrder").and.returnValue([2, 0, 4, 1, 3]);
    spyOn(coop, "questCompletedInDifficulty").and.returnValue(false);
    coop.inventory = [];
    coop.stash = [];
    coop.cube = [];
    coop.equipment = {};

    const scroll = coop.createInifussScroll();
    const key = coop.createCairnKey();
    expect(scroll.art).toBe(D2_SCROLL_OF_INIFUSS_ART.icons.scroll);
    expect(key.art).toBe(D2_SCROLL_OF_INIFUSS_ART.icons.key);

    const slots = coop.inifussScrollSlots;
    expect(slots.length).toBe(5);
    expect(slots.map((slot: any) => slot.symbolStyle.backgroundPosition)).toEqual([
      "50.0000% 0%", "0.0000% 0%", "100.0000% 0%", "25.0000% 0%", "75.0000% 0%",
    ]);
    expect(slots.map((slot: any) => slot.numberStyle.backgroundPosition)).toEqual([
      "0.0000% 0%", "25.0000% 0%", "50.0000% 0%", "75.0000% 0%", "100.0000% 0%",
    ]);
    expect(slots[0].symbolStyle.backgroundImage).toContain(D2_SCROLL_OF_INIFUSS_ART.symbols.path);
    expect(slots[0].symbolStyle.backgroundSize).toBe("500% 100%");
    expect(slots[0].symbolStyle.left).toBe(`${(694 / 1162 * 100).toFixed(4)}%`);
    expect(slots[0].symbolStyle.top).toBe(`${(541 / 1507 * 100).toFixed(4)}%`);

    const sparkles = coop.inifussScrollSparkles;
    expect(sparkles.map((sparkle: any) => sparkle.delay)).toEqual([
      "0.00s", "1.00s", "2.00s", "3.00s", "4.00s",
    ]);
    expect(sparkles[0].frameStyle.backgroundImage).toContain(D2_SCROLL_OF_INIFUSS_ART.sparkles.path);
    expect(sparkles[0].frameStyle.backgroundSize).toBe("1700% 100%");
    expect(sparkles[0].boxStyle.left).toBe(`${(623 / 1162 * 100).toFixed(4)}%`);

    expect(coop.inifussScrollCloseStyle.backgroundImage).toContain(D2_SCROLL_OF_INIFUSS_ART.close.path);
    expect(coop.inifussScrollCloseStyle.width).toBe(`${(83 / 1162 * 100).toFixed(4)}%`);
    expect(coop.inifussScrollCloseStyle.height).toBe(`${(84 / 1507 * 100).toFixed(4)}%`);

    expect(coop.cairnScrollHint).toBe("The cuts wait for Akara to read them.");
    coop.inventory = [scroll];
    expect(coop.cairnScrollHint).toBe("Take the Scroll of Inifuss to Akara in the Rogue Encampment.");
    coop.questCompletedInDifficulty.and.callFake((id: string) => id === "cairn");
    expect(coop.cairnScrollHint).toBe("The portal to Tristram is open.");
  });

  it("opens the panel by hand, pauses play, and closes it with Escape before other keys", async () => {
    const coop = await createComponent();
    coop.runActive = true;
    coop.activeTab = "run";
    coop.inventoryOpen = false;
    coop.escapeMenuOpen = false;

    coop.openInifussScroll();
    expect(coop.inifussScrollOpen).toBeTrue();
    expect(coop.menuOwnsScreen).toBeTrue();

    const preventDefault = jasmine.createSpy("preventDefault");
    coop.onGlobalAttackKey({ key: "Escape", repeat: false, target: null, preventDefault } as any);
    expect(coop.inifussScrollOpen).toBeFalse();
    expect(preventDefault).toHaveBeenCalled();
    expect(coop.escapeMenuOpen).withContext("Escape closes the scroll, not into the pause menu").toBeFalse();

    coop.openInifussScroll();
    coop.onGlobalAttackKey({
      key: "i", repeat: false, target: null, preventDefault: () => undefined,
    } as any);
    expect(coop.inventoryOpen).withContext("pack cannot open behind the scroll").toBeFalse();
    expect(coop.inifussScrollOpen).toBeTrue();
    coop.closeInifussScroll();

    coop.openInifussScroll();
    const attack = spyOn(coop, "attackNearestEnemy");
    const prevented = jasmine.createSpy("prevented");
    coop.onKeyDown({ key: " ", preventDefault: prevented } as unknown as KeyboardEvent);
    expect(attack).withContext("Space cannot attack behind the scroll").not.toHaveBeenCalled();
    expect(prevented).not.toHaveBeenCalled();
    coop.onKeyDown({ key: "w", preventDefault: prevented } as unknown as KeyboardEvent);
    expect(coop.keysDown.size).withContext("movement keys stay idle behind the scroll").toBe(0);
    coop.closeInifussScroll();

    coop.inifussScrollOpen = true;
    coop.inifussScrollOpen = false;
    coop.runActive = false;
    coop.openInifussScroll();
    expect(coop.inifussScrollOpen).withContext("no scroll panel outside a live run").toBeFalse();
  });

  it("removes the Scroll from the pack when Akara reads it and points to the Cairn Stones", async () => {
    const coop = await createComponent();
    coop.currentAct = 1;
    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Rogue Encampment",
    );
    coop.runActive = true;
    coop.activeTab = "run";
    quietGround(coop);
    spyOn(coop.textToSpeech, "speakMessage");
    coop.saveCharacterProfile();
    const key = coop.characterProfileKey(coop.selectedClass);
    coop.characterProfiles[key] = { ...coop.characterProfiles[key], quests: {} };
    coop.recordQuestCompleted.and.callFake((id: string, difficulty = coop.difficulty) => {
      const profile = coop.characterProfiles[coop.characterProfileKey(coop.selectedClass)];
      const quests = profile.quests ?? (profile.quests = {});
      const finished = quests[difficulty] ?? (quests[difficulty] = []);
      if (!finished.includes(id)) finished.push(id);
    });

    const scroll = coop.createInifussScroll();
    coop.inventory[0] = scroll;
    coop.rebuildInventoryGrid();
    expect(coop.inventoryGrid[0].item.name).toBe("Scroll of Inifuss");
    coop.selectedItem = scroll;
    coop.selectedSlotIndex = 0;

    coop.translateInifussScroll();
    expect(coop.inventory[0]).toBeNull();
    expect(coop.inventoryGrid[0].item).withContext("the read Scroll leaves the pack grid")
      .toBeUndefined();
    expect(coop.selectedItem).toBeNull();
    expect(coop.recordQuestCompleted).toHaveBeenCalledWith("scroll");
    expect(coop.recordQuestCompleted).not.toHaveBeenCalledWith("cairn");
    expect(coop.questCompletedInDifficulty("scroll")).toBeTrue();
    expect(coop.questCompletedInDifficulty("cairn")).toBeFalse();
    expect(coop.cairnStonesLit.size).toBe(0);
    expect(coop.cairnScrollHint).toBe("Light the five Cairn Stones in the Stony Field in the order shown.");
    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Stony Field",
    );
    expect(coop.campaignPortalShows({ area: "Tristram" } as any)).toBeFalse();
    if (coop.healerSpeechTimer !== null) window.clearTimeout(coop.healerSpeechTimer);
  });

  it("ships the painted Inifuss tree at the scroll's image point in Dark Wood", async () => {
    let layout: any = null;
    for (const root of ["assets/", "/assets/", "base/assets/", "/base/assets/"]) {
      try {
        const response = await fetch(`${root}d2survivors/maps/worlds/a1-dark-wood-walls.json`);
        if (response.ok) {
          layout = await response.json();
          break;
        }
      } catch {
        // try the next asset root
      }
    }
    expect(layout).not.toBeNull();
    const trees = (layout.instances as Array<{ x: number; y: number; w: number; h: number }>)
      .filter((instance) => instance.w === 183 && instance.h === 242);
    expect(trees.length).withContext("one authored Tree of Inifuss sprite").toBe(1);
    expect(trees[0]).toEqual(jasmine.objectContaining({ x: 3001, y: 3922 }));
    expect(trees[0].x + 119).withContext("anchor x matches INIFUSS_TREE").toBe(3120);
    expect(trees[0].y + 206).withContext("anchor y matches INIFUSS_TREE").toBe(4128);
  });
});
