import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent, QUEST_ITEM_RULES } from "./d2survivors.component";

describe("Global quest item rules", () => {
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
    const coop = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
    coop.runActive = true;
    coop.activeTab = "run";
    coop.inventory = Array.from({ length: 40 }, () => null);
    coop.personalStash = [];
    coop.sharedStash = [];
    coop.cube = [];
    coop.equipment = {};
    coop.itemDrops = [];
    coop.coopPlayers = [];
    coop.saveCharacterProfile();
    const key = coop.characterProfileKey(coop.selectedClass);
    coop.characterProfiles[key] = { ...coop.characterProfiles[key], quests: {}, toolsOfTrade: {} };
    spyOn(coop, "persistRunProgress");
    return coop;
  }

  it("enforces one copy across all personal containers and ignores the shared stash", async () => {
    const coop = await createComponent();
    const rule = { id: "the_gidbinn", name: "The Gidbinn", baseName: "The Gidbinn", rarity: "unique", slot: "charm", width: 1, height: 1, stats: {} };
    expect(coop.canHoldQuestItem("the_gidbinn")).toBeTrue();
    coop.sharedStash[0] = { ...rule, id: "shared" };
    expect(coop.canHoldQuestItem("the_gidbinn")).withContext("shared stash does not count").toBeTrue();
    coop.cube[0] = { ...rule, id: "cube" };
    expect(coop.canHoldQuestItem("the_gidbinn")).withContext("cube copy counts").toBeFalse();
    coop.cube[0] = null;
    coop.equipment.weapon = { ...rule, id: "equipped" } as any;
    expect(coop.canHoldQuestItem("the_gidbinn")).withContext("equipped copy counts").toBeFalse();
    coop.equipment = {};
    coop.personalStash[0] = { ...rule, id: "stash" } as any;
    expect(coop.canHoldQuestItem("the_gidbinn")).withContext("personal stash copy counts").toBeFalse();
  });

  it("blocks acts 1-5 items after quest completion on the active difficulty only", async () => {
    const coop = await createComponent();
    const cases: Array<[string, string]> = [
      ["scroll_of_inifuss", "the_search_for_cain"],
      ["horadric_malus", "tools_of_the_trade"],
      ["horadric_scroll", "the_horadric_staff"],
      ["staff_of_kings", "the_horadric_staff"],
      ["amulet_of_the_viper", "the_horadric_staff"],
      ["horadric_staff", "the_seven_tombs"],
      ["jade_figurine", "the_golden_bird"],
      ["the_gidbinn", "blade_of_the_old_religion"],
      ["lam_esens_tome", "lam_esens_tome"],
      ["mephistos_soulstone", "hells_forge"],
      ["hellforge_hammer", "hells_forge"],
      ["malahs_potion", "prison_of_ice"],
      ["scroll_of_resistance", "prison_of_ice"],
    ];
    for (const [itemId, questId] of cases) {
      coop.difficulty = "normal";
      coop.characterProfiles[coop.characterProfileKey(coop.selectedClass)].quests = { normal: [questId] };
      expect(coop.canHoldQuestItem(itemId)).withContext(itemId).toBeFalse();
      coop.difficulty = "nightmare";
      expect(coop.canHoldQuestItem(itemId)).withContext(`${itemId} on nightmare`).toBeTrue();
    }
  });

  it("keeps the Horadric Cube pickable across difficulties after the staff quest", async () => {
    const coop = await createComponent();
    coop.recordQuestCompleted("the_horadric_staff");
    expect(coop.canHoldQuestItem("horadric_cube")).toBeTrue();
    coop.inventory[0] = coop.createHoradricCube();
    expect(coop.canHoldQuestItem("horadric_cube")).toBeFalse();
  });

  it("blocks jade and staff pieces while their chain owner is carried", async () => {
    const coop = await createComponent();
    coop.inventory[0] = coop.createGoldenBird();
    expect(coop.canHoldQuestItem("jade_figurine")).toBeFalse();
    coop.inventory[0] = { id: "staff", name: "Horadric Staff", baseName: "Horadric Staff", rarity: "unique", slot: "weapon", width: 1, height: 4, stats: {} };
    expect(coop.canHoldQuestItem("staff_of_kings")).toBeFalse();
    expect(coop.canHoldQuestItem("amulet_of_the_viper")).toBeFalse();
  });

  it("spawns boss quest drops for eligible party members when the killer is completed", async () => {
    const coop = await createComponent();
    coop.coopZone = coop.coopZoneId();
    coop.coopIsHost = true;
    coop.recordQuestCompleted("the_horadric_staff");
    coop.coopPlayers = [{ connectionId: "guest", zone: coop.coopZone, quests: [] }] as any;
    const spawn = spyOn(coop, "spawnItemDrop");
    coop.dropStaffOfKings({ x: 100, y: 100 });
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(coop.canHoldQuestItem("staff_of_kings")).toBeFalse();
  });

  it("blocks hellforge drops and Cain fallback only on the completed difficulty", async () => {
    const coop = await createComponent();
    coop.currentAct = 4;
    coop.difficulty = "normal";
    coop.recordQuestCompleted("hells_forge");
    expect(coop.cainOffersSoulstone).toBeFalse();
    const spawn = spyOn(coop, "spawnItemDrop");
    coop.dropMephistoSoulstone({ x: 100, y: 100 });
    coop.dropHellforgeItems({ x: 100, y: 100 });
    expect(spawn).not.toHaveBeenCalled();
    coop.difficulty = "nightmare";
    expect(coop.cainOffersSoulstone).toBeTrue();
    coop.dropMephistoSoulstone({ x: 100, y: 100 });
    expect(spawn).toHaveBeenCalled();
  });

  it("reissues Malah's potion after a drop while Prison of Ice is incomplete", async () => {
    const coop = await createComponent();
    coop.currentAct = 5;
    expect(coop.malahOffersPotion).toBeTrue();
    expect(coop.askMalahForPotion()).toBeTrue();
    const potionSlot = coop.inventory.findIndex((item: any) => item && coop.questItemIdForItem(item) === "malahs_potion");
    expect(potionSlot).toBeGreaterThanOrEqual(0);
    expect(coop.malahOffersPotion).toBeFalse();
    coop.dropInventoryItem(potionSlot);
    expect(coop.malahOffersPotion).withContext("dropping the potion frees the grant again").toBeTrue();
    expect(coop.askMalahForPotion()).toBeTrue();
    expect(coop.useMalahsPotion()).toBeTrue();
    expect(coop.malahOffersPotion).withContext("the used potion is not reissued").toBeFalse();
    expect(coop.useScrollOfResistance()).toBeTrue();
    expect(coop.questCompletedInDifficulty("prison")).toBeTrue();
    expect(coop.malahOffersScrollOfResistance).toBeFalse();
  });

  it("registers every ticket quest item", async () => {
    const expected = [
      "scroll_of_inifuss", "horadric_malus", "horadric_scroll", "horadric_cube",
      "staff_of_kings", "amulet_of_the_viper", "horadric_staff", "jade_figurine",
      "golden_bird", "the_gidbinn", "lam_esens_tome", "mephistos_soulstone",
      "hellforge_hammer", "malahs_potion", "scroll_of_resistance",
    ];
    for (const id of expected) expect((QUEST_ITEM_RULES as any)[id]).withContext(id).toBeDefined();
  });
});
