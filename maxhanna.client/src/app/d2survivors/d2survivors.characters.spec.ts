import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import { D2_WORLDS_BY_AREA } from "./d2-worlds.generated";

describe("D2SurvivorsComponent characters and waypoints", () => {
  let fixture: ComponentFixture<D2SurvivorsComponent>;
  let component: D2SurvivorsComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [D2SurvivorsComponent],
      providers: [{
        provide: D2SurvivorsService,
        useValue: {
          lobbyMessage$: new Subject(),
          leaderboardUpdated$: new Subject(),
          disconnectLobby: () => Promise.resolve(),
        },
      }],
    }).compileComponents();

    fixture = TestBed.createComponent(D2SurvivorsComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    window.localStorage.clear();
  });

  const areaIndex = (name: string): number => component.currentActDetails.areas.findIndex((area) => area.name === name);
  const openAct = (act: number): void => {
    (component as unknown as { currentAct: number }).currentAct = act;
  };

  it("walks every act through all of its areas in Diablo II's order", () => {
    openAct(1);
    expect(component.currentActDetails.areas.map((area) => area.name)).toEqual([
      "Rogue Encampment", "Blood Moor", "Den of Evil", "Cold Plains", "Burial Grounds",
      "The Crypt", "Mausoleum", "The Cave Level 1", "The Cave Level 2", "Stony Field",
      "Tristram", "Underground Passage Level 1", "Underground Passage Level 2", "Dark Wood",
      "The Hole Level 1", "The Hole Level 2", "Black Marsh", "Forgotten Tower",
      "Tower Cellar Level 1", "Tower Cellar Level 2", "Tower Cellar Level 3",
      "Tower Cellar Level 4", "Tower Cellar Level 5", "Tamoe Highland", "Pit Level 1",
      "Pit Level 2", "Monastery Gate", "Outer Cloister", "Barracks", "Jail Level 1",
      "Jail Level 2", "Jail Level 3", "Inner Cloister", "Cathedral", "Catacombs Level 1",
      "Catacombs Level 2", "Catacombs Level 3", "Catacombs Level 4", "Secret Cow Level",
    ]);
    openAct(2);
    expect(component.currentActDetails.areas.map((area) => area.name)).toEqual([
      "Lut Gholein", "Rocky Waste", "Dry Hills", "Halls of the Dead",
      "Halls of the Dead Level 2", "Halls of the Dead Level 3", "Sewers",
      "Sewers Level 2", "Sewers Level 3", "Far Oasis", "Maggot Lair",
      "Maggot Lair Level 2", "Maggot Lair Level 3", "Lost City",
      "Valley of Snakes", "Claw Viper Temple", "Claw Viper Temple Level 2", "Harem",
      "Palace Cellar", "Palace Cellar Level 2", "Palace Cellar Level 3",
      "Arcane Sanctuary", "Canyon of the Magi", "Tal Rasha's Tomb", "Tal Rasha's Chamber",
    ]);
  });

  it("gives every area the hero walks through a built world to leave", () => {
    for (const act of [1, 2, 3, 4, 5]) {
      openAct(act);
      const areas = component.currentActDetails.areas ?? [];
      for (const [index, area] of areas.entries()) {
        // The last area ends at the act boss and the town has no way on.
        if (area.safe || index === areas.length - 1) continue;
        expect(D2_WORLDS_BY_AREA[area.name]).withContext(`${act}: ${area.name}`).toBeDefined();
      }
    }
  });


  const savedPayload = (): {
    characters: Array<{ id: string; name: string; level: number; run: { playerLevel?: number; discoveredWaypoints?: string[] } | null }>;
    activeCharacterId: string | null;
  } => {
    // Progress is only written to the account row now: the newest payload
    // waiting for the upload beat is what a reload would read back.
    const raw = (component as unknown as { pendingSavePayload: string | null }).pendingSavePayload;
    return JSON.parse(raw ?? "{}");
  };

  it("creates a named character and refuses a duplicate name", () => {
    component.newCharacterName = "Ari";
    component.newCharacterClassId = "amazon";
    component.createCharacter();

    expect(component.characters.length).toBe(1);
    expect(component.activeCharacter?.name).toBe("Ari");
    expect(component.activeCharacter?.classId).toBe("amazon");

    expect(component.characterNameProblem("ari")).toContain("already carries that name");
    component.newCharacterName = "ARI";
    component.createCharacter();
    expect(component.characters.length).toBe(1);
    expect(component.newCharacterNameError).toContain("already carries that name");

    component.newCharacterName = "X";
    component.createCharacter();
    expect(component.characters.length).toBe(1);
  });

  it("lets any class be created and stops at fifteen characters", () => {
    for (let index = 0; index < component.maxCharacters; index += 1) {
      component.newCharacterName = `Hero${String.fromCharCode(65 + index)}`;
      component.newCharacterClassId = component.classes[index % component.classes.length].id;
      component.createCharacter();
    }

    expect(component.characters.length).toBe(15);
    expect(component.characterSlotsLeft).toBe(0);

    component.newCharacterName = "OneMore";
    component.createCharacter();
    expect(component.characters.length).toBe(15);
    expect(component.newCharacterNameError).toContain("slots");
  });

  it("keeps every hero's level and attributes in their own saved run", () => {
    component.newCharacterName = "Ari";
    component.newCharacterClassId = "barbarian";
    component.createCharacter();

    component.playerLevel = 9;
    (component as unknown as { runActive: boolean }).runActive = true;
    (component as unknown as { hasSavedRun: boolean }).hasSavedRun = true;
    component.discoveredWaypoints = ["Cold Plains"];
    (component as unknown as { persistRunProgress(quiet: boolean): void }).persistRunProgress(true);

    const save = savedPayload();
    expect(save.characters.length).toBe(1);
    expect(save.characters[0].name).toBe("Ari");
    expect(save.characters[0].level).toBe(9);
    expect(save.characters[0].run?.playerLevel).toBe(9);
    expect(save.characters[0].run?.discoveredWaypoints).toContain("Cold Plains");
    expect(save.activeCharacterId).toBe(save.characters[0].id);
  });

  it("restores a hero's own level when the roster switches back to them", () => {
    component.newCharacterName = "Ari";
    component.createCharacter();
    component.playerLevel = 9;
    (component as unknown as { runActive: boolean }).runActive = true;
    (component as unknown as { hasSavedRun: boolean }).hasSavedRun = true;
    (component as unknown as { persistRunProgress(quiet: boolean): void }).persistRunProgress(true);
    const ariId = component.activeCharacterId ?? "";

    component.newCharacterName = "Bel";
    component.newCharacterClassId = "paladin";
    component.createCharacter();
    expect(component.playerLevel).toBe(1);
    expect(component.selectedClass).toBe("paladin");

    component.selectCharacter(ariId);
    expect(component.playerLevel).toBe(9);
    expect(component.selectedClass).toBe("amazon");
    expect(component.activeCharacter?.name).toBe("Ari");
  });

  it("keeps every hero's equipped gear across a page reload", () => {
    const axe = { id: "hero-axe", name: "Hand Axe", baseName: "Hand Axe", rarity: "normal", slot: "weapon", desc: "An axe." } as any;
    const sword = { id: "hero-sword", name: "Short Sword", baseName: "Short Sword", rarity: "normal", slot: "weapon", desc: "A blade." } as any;

    component.newCharacterName = "Ari";
    component.newCharacterClassId = "barbarian";
    component.createCharacter();
    const ariId = component.activeCharacterId ?? "";
    component.equipment.weapon = axe;
    (component as unknown as { runActive: boolean }).runActive = true;
    (component as unknown as { hasSavedRun: boolean }).hasSavedRun = true;
    (component as unknown as { persistRunProgress(quiet: boolean): void }).persistRunProgress(true);

    component.newCharacterName = "Bel";
    component.newCharacterClassId = "paladin";
    component.createCharacter();
    const belId = component.activeCharacterId ?? "";
    component.equipment.weapon = sword;
    (component as unknown as { runActive: boolean }).runActive = true;
    (component as unknown as { hasSavedRun: boolean }).hasSavedRun = true;
    (component as unknown as { persistRunProgress(quiet: boolean): void }).persistRunProgress(true);

    const saved = savedPayload() as unknown as {
      characterProfiles: Record<string, { equipment?: Record<string, { id?: string } | null> }>;
    };
    // A profile written before the roster (keyed by class) may still be there too.
    expect(Object.keys(saved.characterProfiles)).toContain(ariId);
    expect(Object.keys(saved.characterProfiles)).toContain(belId);
    expect(saved.characterProfiles[ariId]?.equipment?.["weapon"]?.id).toBe("hero-axe");
    expect(saved.characterProfiles[belId]?.equipment?.["weapon"]?.id).toBe("hero-sword");

    // A refresh: live state is gone, so everything comes back from the account
    // payload, which is the only copy there is.
    const accountPayload = (component as unknown as { pendingSavePayload: string | null }).pendingSavePayload;
    (component as unknown as { applySavePayload(raw: string): void }).applySavePayload(accountPayload ?? "{}");

    expect(component.activeCharacter?.name).toBe("Bel");
    expect(component.equipment.weapon?.id).toBe("hero-sword");

    component.selectCharacter(ariId);
    expect(component.activeCharacter?.name).toBe("Ari");
    expect(component.equipment.weapon?.id).toBe("hero-axe");
  });

  it("repreviews the hero whose roster slot is clicked", () => {
    component.newCharacterName = "Ari";
    component.newCharacterClassId = "amazon";
    component.createCharacter();
    const ariId = component.activeCharacterId ?? "";
    component.newCharacterName = "Bel";
    component.newCharacterClassId = "paladin";
    component.createCharacter();

    const coop = component as any;
    coop.menuPanel = "characters";
    // The preview is still wearing the hero that was picked when the panel opened.
    coop.previewModelClass = "paladin";
    const reload = spyOn(coop, "loadPreviewModel");

    component.selectCharacter(ariId);

    expect(component.selectedClass).toBe("amazon");
    expect(coop.previewAttackPending).toBeTrue();
    expect(reload).toHaveBeenCalled();

    // A second hero of the same class can carry different gear, which the preview
    // wears, so that switch rebuilds the model as well.
    component.newCharacterName = "Cyn";
    component.newCharacterClassId = "amazon";
    component.createCharacter();
    const cynId = component.activeCharacterId ?? "";
    coop.previewModelClass = "amazon";
    reload.calls.reset();

    component.selectCharacter(ariId);

    expect(component.activeCharacter?.name).toBe("Ari");
    expect(reload).toHaveBeenCalled();
    expect(cynId).not.toBe(ariId);
  });

  it("lights a waypoint on the first click and keeps it lit", () => {
    (component as unknown as { runActive: boolean }).runActive = true;
    component.currentAct = 1;
    component.currentAreaIndex = areaIndex("Cold Plains");

    expect(component.currentWaypointLabel).toBe("Cold Plains");
    expect(component.waypointDiscovered()).toBe(false);

    component.interactWithWaypoint();
    expect(component.waypointDiscovered()).toBe(true);
    expect(component.waypointPanelOpen).toBe(true);
    expect(component.discoveredWaypointsInAct.map((entry) => entry.label)).toEqual(["Cold Plains"]);
    expect((component as unknown as { waypointIgniteRemaining: number }).waypointIgniteRemaining).toBeGreaterThan(0);

    component.closeWaypointPanel();
    component.interactWithWaypoint();
    expect(component.discoveredWaypoints.filter((area) => area === "Cold Plains").length).toBe(1);
  });

  it("carries a waypoint in the wilds and in town, not only where D2 puts one", () => {
    component.currentAct = 1;
    // Every area of the campaign stands a stone, so the wilds and the town are
    // both usable instead of only the areas the original waypoint list names.
    for (const area of ["Blood Moor", "Rogue Encampment"]) {
      component.currentAreaIndex = areaIndex(area);
      component.discoveredWaypoints = [];
      component.waypointPanelOpen = false;

      expect(component.currentWaypointLabel).toBe(area);
      expect(component.currentWaypointArtKey).toBeTruthy();
      component.interactWithWaypoint();
      expect(component.waypointDiscovered()).toBe(true);
      expect(component.waypointPanelOpen).toBe(true);
      expect(component.discoveredWaypoints).toEqual([area]);
    }
  });

  it("leaves Jail Level 1 without a waypoint", () => {
    component.currentAct = 1;
    component.currentAreaIndex = areaIndex("Jail Level 1");
    expect(component.currentArea.name).toBe("Jail Level 1");
    expect(component.currentWaypointLabel).toBeNull();
  });

  it("travels to another lit waypoint of the same act", () => {
    (component as unknown as { runActive: boolean }).runActive = true;
    component.currentAct = 1;
    component.currentAreaIndex = areaIndex("Cold Plains");
    component.discoveredWaypoints = ["Cold Plains", "Stony Field"];
    const switchWorld = spyOn(component as unknown as { switchCampaignWorld(): void }, "switchCampaignWorld");
    spyOn(component as unknown as { centerPlayerOnCampaignWorld(): void }, "centerPlayerOnCampaignWorld");
    spyOn(component as unknown as { resetAreaGarrison(): void }, "resetAreaGarrison");
    spyOn(component as unknown as { draw(): void }, "draw");
    component.waypointPanelOpen = true;

    component.travelToWaypoint("Stony Field");

    expect(component.currentArea.name).toBe("Stony Field");
    expect(component.waypointPanelOpen).toBe(false);
    expect(switchWorld).toHaveBeenCalled();
  });

  it("refuses to travel to a waypoint that was never lit", () => {
    component.currentAct = 1;
    component.currentAreaIndex = areaIndex("Cold Plains");
    const origin = component.currentArea.name;

    component.travelToWaypoint("Dark Wood");

    expect(component.currentArea.name).toBe(origin);
  });

  it("gives every waypoint area the object art of its own act", () => {
    const areas = [
      "Cold Plains", "Catacombs Level 1", "Sewers", "Dry Hills", "Arcane Sanctuary", "Tal Rasha's Tomb",
      "Spider Forest", "Travincal", "Durance of Hate", "City of the Damned",
      "Bloody Foothills", "Crystalline Passage", "Worldstone Keep",
    ];
    const art = new Map<string, string>();
    for (const area of areas) {
      const icon = component.waypointIconFor(area);
      expect(icon).toContain("/waypoints/");
      expect(icon).toContain("-unlit.png");
      art.set(area, icon);
    }

    expect(art.get("Cold Plains")).not.toBe(art.get("Catacombs Level 1"));
    expect(art.get("Sewers")).not.toBe(art.get("Dry Hills"));
    expect(art.get("Arcane Sanctuary")).not.toBe(art.get("Dry Hills"));
    expect(art.get("Spider Forest")).not.toBe(art.get("Travincal"));
    expect(art.get("Bloody Foothills")).not.toBe(art.get("Crystalline Passage"));
    expect(art.get("Crystalline Passage")).not.toBe(art.get("Worldstone Keep"));
    // An area the level list does not name shows its act's own stone.
    expect(component.waypointIconFor("Blood Moor")).toContain("/waypoints/a1-wn-unlit.png");
  });

  it("uses the act's own crest from the waypoint menu", () => {
    component.currentAct = 3;
    expect(component.waypointActIcon).toContain("waypoints/act3.png");
    component.currentAct = 5;
    expect(component.waypointActIcon).toContain("waypoints/act5.png");
  });

  it("keeps every hero's lit waypoints to themselves", () => {
    component.newCharacterName = "Ari";
    component.createCharacter();
    component.currentAct = 1;
    component.currentAreaIndex = areaIndex("Cold Plains");
    (component as unknown as { runActive: boolean }).runActive = true;
    (component as unknown as { hasSavedRun: boolean }).hasSavedRun = true;
    component.discoveredWaypoints = ["Cold Plains"];
    (component as unknown as { persistRunProgress(quiet: boolean): void }).persistRunProgress(true);
    const ariId = component.activeCharacterId ?? "";

    component.newCharacterName = "Bel";
    component.newCharacterClassId = "paladin";
    component.createCharacter();
    const belId = component.activeCharacterId ?? "";
    expect(component.discoveredWaypoints).toEqual([]);

    // Ari's stone is hers alone, and Bel must not inherit it on the way back.
    component.selectCharacter(ariId);
    expect(component.discoveredWaypoints).toContain("Cold Plains");
    component.selectCharacter(belId);
    expect(component.discoveredWaypoints).toEqual([]);
  });

  it("starts a fresh run on nothing but that act's town stone", () => {
    component.inputtedParentRef = {
      user: { id: 5, username: "tester" }, isSessionExpired: false,
      getSessionToken: () => Promise.resolve("token"),
    } as any;
    const coop = component as any;
    spyOn(coop, "persistRunProgress");
    spyOn(coop, "switchCampaignWorld");
    spyOn(coop, "resetAreaGarrison");
    spyOn(coop, "draw");
    coop.progressRestored = true;
    // A previous run's chart must not follow a hero into a new run.
    component.discoveredWaypoints = ["Cold Plains", "Stony Field"];

    component.startRun();

    expect(component.discoveredWaypoints).toEqual(["Rogue Encampment"]);
  });

  it("restores the lit waypoints of a saved run, town stone included", () => {
    component.discoveredWaypoints = [];
    (component as unknown as { restoreRunState(run: unknown): void })
      .restoreRunState({ selectedClass: "amazon", runId: "waypoint-run", discoveredWaypoints: ["Stony Field", "not an area"] });

    // Saves drop names that are not areas, and the act's town stone is lit on
    // arrival, so a run saved before town stones were lit still has its way home.
    expect(component.discoveredWaypoints).toEqual(["Stony Field", "Rogue Encampment"]);
  });
});
