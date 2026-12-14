import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("Khalim's Brain golden chest", () => {
  async function createComponent(areaName = "Flayer Dungeon Level 3"): Promise<any> {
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
    const component = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
    component.currentAct = 3;
    component.currentAreaIndex = component.currentActDetails.areas
      .findIndex((area: { name: string }) => area.name === areaName);
    component.arenaW = 800;
    component.arenaH = 600;
    component.chests = [];
    return component;
  }

  it("lays one golden chest at Endugu's corner on the third floor while the Brain is owed", async () => {
    const coop = await createComponent();
    spyOn(coop, "currentWorldEntry").and.returnValue({ slug: "a3-flayer-dungeon-level-3" });
    spyOn(coop, "farthestGuardPostFrom").and.returnValue({ x: 400, y: 300 });
    spyOn(coop, "carriesNamedItem").and.returnValue(false);
    spyOn(coop, "questCompletedInDifficulty").and.returnValue(false);

    coop.ensureKhalimBrainChest();
    expect(coop.chests.length).toBe(1);
    expect(coop.chests[0].quest).toBe("brain");
    expect(coop.chests[0].x).withContext("beside Endugu, not on him").toBeGreaterThan(400);
    expect(coop.chests[0].y).withContext("beside Endugu, not on him").toBeGreaterThan(300);

    coop.ensureKhalimBrainChest();
    expect(coop.chests.length).withContext("one chest, not two").toBe(1);
  });

  it("keeps the golden chest out of the open Flayer Jungle", async () => {
    const coop = await createComponent("Flayer Jungle");

    coop.ensureKhalimBrainChest();

    expect(coop.chests).toHaveSize(0);
  });

  it("pays the Brain when the golden chest opens", async () => {
    const coop = await createComponent();
    spyOn(coop, "dropQuestItemForParty");
    spyOn(coop, "persistRunProgress");
    const chest = { x: 200, y: 200, bob: 0, open: false, life: 0, quest: "brain" as const };

    coop.openChest(chest);

    expect(chest.open).toBeTrue();
    expect(coop.dropQuestItemForParty).toHaveBeenCalled();
  });
});
