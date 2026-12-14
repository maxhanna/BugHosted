import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("Stormtree", () => {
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
    const component = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
    component.currentAct = 3;
    return component;
  }

  it("posts Stormtree as a Thrasher at the Flayer Jungle gate", async () => {
    const coop = await createComponent();
    const guardians = coop.areaSuperUniqueSchedules("Flayer Jungle");
    expect(guardians.map((guardian: any) => guardian.name))
      .toEqual(["Stormtree"]);
    expect(coop.areaSuperUniqueSchedules("Flayer Dungeon Level 3")
      .map((guardian: any) => guardian.name))
      .withContext("Endugu waits on the dungeon's third floor")
      .toEqual(["Witch Doctor Endugu"]);
    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Flayer Jungle",
    );
    expect(coop.areaExitBlocked("Lower Kurast"))
      .withContext("Stormtree holds the road to Lower Kurast")
      .toBeTrue();
    expect(coop.areaExitBlocked("Flayer Dungeon Level 1"))
      .withContext("the dungeon stairs stay open")
      .toBeFalse();

    const stormtree = guardians.find((guardian: any) => guardian.name === "Stormtree");
    expect(stormtree.species).withContext("Thrasher, not Thorned Hulk").toBe("thrasher");
    expect(stormtree.atPortal).withContext("stands at the way into Lower Kurast").toBeTrue();
    expect(stormtree.blocksAreaExit).withContext("the gate waits on his death").toBeTrue();
    expect(stormtree.minions).withContext("comes with a pack").toBeGreaterThan(0);

    expect(coop.areaSuperUniqueSchedules("Lower Kurast"))
      .withContext("Lower Kurast no longer posts him").toEqual([]);
  });

  it("takes the walk-seam gate when the area has no portal", async () => {
    const coop = await createComponent();
    coop.arenaW = 800;
    coop.arenaH = 600;
    spyOn(coop, "campaignDoorHits").and.returnValue([]);
    spyOn(coop, "campaignAreaDoorPoint").and.returnValue({ x: 100, y: 100 });
    spyOn(coop, "worldToArenaPoint").and.returnValue({ x: 400, y: 300 });

    const post = coop.campaignPortalGuardPost();
    expect(post).toBeDefined();
    expect(post.x).withContext("stands beside the gate").toBeLessThan(400);
    expect(post.y).withContext("stands in front of the gate").toBeGreaterThan(300);
  });
});
