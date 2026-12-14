import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import lutGholeinWalls from "../../assets/d2survivors/maps/worlds/a2-lut-gholein-walls.json";

describe("Lut Gholein palace roof", () => {
  it("lifts on the real palace stairs and courtyard, and stays up in the street", async () => {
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

    const component = TestBed.createComponent(D2SurvivorsComponent).componentInstance;
    const coop = component as any;
    component.currentAct = 2;
    component.currentAreaIndex = component.currentActDetails.areas
      .findIndex((area) => area.name === "Lut Gholein");
    component.arenaW = 1600;
    component.arenaH = 1200;
    coop.arenaRef = {
      nativeElement: { width: 1600, height: 1200, clientWidth: 1600, clientHeight: 1200 },
    };
    coop.projectionDpr = 1;

    const projectedPoint = { x: 800, y: 600 };
    const geometry = { scale: 1, width: 9120, height: 4816, left: 0, top: 0 };
    spyOn(coop, "projectArenaPoint").and.returnValue(projectedPoint);
    spyOn(coop, "campaignWorldGeometry").and.returnValue(geometry);

    const layout = lutGholeinWalls;
    coop.campaignWorlds.set("a2-lut-gholein", {
      walls: { complete: true, naturalWidth: 1024 },
      layout,
    });

    const liftAt = (x: number, y: number): number | null => {
      geometry.left = projectedPoint.x - x;
      geometry.top = projectedPoint.y - y;
      return coop.campaignWorldRoofedHut(layout, geometry);
    };

    expect(liftAt(3650, 2020)).withContext("palace stairs").toBe(1);
    expect(liftAt(3550, 2070)).withContext("stair foot").toBe(1);
    expect(liftAt(3800, 2200)).withContext("palace courtyard").toBe(1);
    expect(liftAt(4000, 2250)).withContext("courtyard east").toBe(1);
    expect(liftAt(4100, 2400)).withContext("street outside").toBeNull();

    const draws = coop.campaignWorldWallDraws(160) as Array<{ hut?: number; roof?: number }>;
    expect(draws.some((draw) => draw.roof && draw.hut === 1))
      .withContext("palace roof visible from the street").toBeTrue();

    coop.campaignWorlds.delete("a2-lut-gholein");
  });
});
