import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("Rabies hit aura", () => {
  let coop: any;
  let target: any;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [D2SurvivorsComponent],
      providers: [{
        provide: D2SurvivorsService,
        useValue: new Proxy({ lobbyMessage$: new Subject(), leaderboardUpdated$: new Subject() }, {
          get: (source, property) => property in source
            ? (source as Record<string | symbol, unknown>)[property]
            : () => Promise.resolve([]),
        }),
      }],
    }).compileComponents();
    coop = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
    coop.runActive = true;
    coop.selectedClass = "druid";
    coop.druidForm = "werewolf";
    coop.rabiesRemaining = 4;
    coop.skillLevels = { Rabies: 1, "Poison Creeper": 0 };
    spyOn(Math, "random").and.returnValue(0.5);
    target = {
      kind: "normal", species: "fallen", spriteFrame: 0,
      x: 266, y: 250, hp: 1_000, maxHp: 1_000, speed: 0, r: 14, dmg: 2,
    };
    coop.enemies = [target];
    coop.rebuildEnemyGrid();
  });

  it("marks each infected target for the length of its poison", () => {
    coop.applyRabiesPoisonOnBlow(target);
    expect(target.poisonRemaining).toBeCloseTo(4, 5);
    expect(target.rabiesRemaining).toBeCloseTo(4, 5);

    coop.updateRabiesContagions(1);
    expect(target.rabiesRemaining).toBeCloseTo(3, 5);
    coop.updateRabiesContagions(5);
    expect(target.rabiesRemaining).toBe(0);
  });

  it("draws the extracted orange-red overlay on an infected target", () => {
    const image = { complete: true, naturalWidth: 1 };
    coop.rabiesHitAuraImage = image;
    coop.runTime = 0;
    coop.worldZoom = 1;
    const drawImage = jasmine.createSpy("drawImage");
    const ctx = { save: () => undefined, restore: () => undefined, drawImage } as any;

    target.rabiesRemaining = 4;
    coop.drawRabiesHitAura(ctx, target, { x: 200, y: 200 });
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(drawImage.calls.mostRecent().args[0]).toBe(image);
    expect(drawImage.calls.mostRecent().args[7]).toBeGreaterThan(0);
    expect(drawImage.calls.mostRecent().args[8]).toBeGreaterThan(0);

    drawImage.calls.reset();
    target.rabiesRemaining = 0;
    coop.drawRabiesHitAura(ctx, target, { x: 200, y: 200 });
    expect(drawImage).not.toHaveBeenCalled();
  });
});
