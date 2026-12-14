import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent, GIDBINN_ALTAR_WORLD } from "./d2survivors.component";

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

  function standAtAltar(coop: any): void {
    coop.currentAct = 3;
    coop.currentAreaIndex = coop.currentActDetails.areas.findIndex(
      (area: { name: string }) => area.name === "Flayer Jungle",
    );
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
    spyOn(coop, "projectArenaPoint").and.callFake((x: number, y: number) => ({ x, y }));
    spyOn(coop, "draw");
  }

  it("stands at the supplied Flayer Jungle point and nowhere else", async () => {
    const coop = await createComponent();
    standAtAltar(coop);

    expect(GIDBINN_ALTAR_WORLD).toEqual({ x: 1702, y: -8358 });
    expect(coop.gidbinnAltarPoint()).toEqual({ x: 250, y: 250 });
    expect(coop.gidbinnAltarAtClientPoint(250, 240)).withContext("click on the stone").toBeTrue();
    expect(coop.gidbinnAltarAtClientPoint(60, 240)).withContext("click beside the stone").toBeFalse();

    coop.currentChunkCoordX = 0;
    expect(coop.gidbinnAltarPoint()).toBeNull();
  });

  it("starts flames and a five-champion flayer pack exactly once", async () => {
    const coop = await createComponent();
    standAtAltar(coop);
    spyOn(coop, "persistRunProgress");
    coop.enemies = [];

    coop.useGidbinnAltar();

    expect(coop.gidbinnAltarUsed).toBeTrue();
    expect(coop.gidbinnAltarFlameUntil).toBeGreaterThan(performance.now());
    expect(coop.enemies.length).toBe(5);
    expect(coop.enemies.every((enemy: any) => enemy.kind === "champion")).toBeTrue();
    expect(coop.enemies.every((enemy: any) => enemy.species === "fetish")).toBeTrue();
    expect(coop.enemies.filter((enemy: any) => enemy.gidbinnCarrier).length).toBe(1);

    coop.useGidbinnAltar();
    expect(coop.enemies.length).withContext("the altar pays once").toBe(5);
  });

  it("names the altar under the cursor in its current state", async () => {
    const coop = await createComponent();
    standAtAltar(coop);

    coop.updateHoveredDoorTooltip({ clientX: 250, clientY: 240 } as PointerEvent);
    expect(coop.hoveredDoorTooltip?.name).toBe("The Gidbinn Altar · click to take the blade");

    coop.gidbinnAltarUsed = true;
    coop.updateHoveredDoorTooltip({ clientX: 250, clientY: 240 } as PointerEvent);
    expect(coop.hoveredDoorTooltip?.name).toBe("The Gidbinn Altar · the blade is gone");
  });
});
