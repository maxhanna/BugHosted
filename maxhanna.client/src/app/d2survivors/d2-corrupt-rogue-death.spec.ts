import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { clearCorruptRogueSoulAura, D2SurvivorsComponent } from "./d2survivors.component";

describe("Corrupt Rogue death", () => {
  let coop: any;
  let drawImage: jasmine.Spy;
  let context: CanvasRenderingContext2D;
  let corpse: any;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [D2SurvivorsComponent],
      providers: [{
        provide: D2SurvivorsService,
        useValue: new Proxy({ lobbyMessage$: new Subject(), leaderboardUpdated$: new Subject() }, {
          get: (target, property) => property in target
            ? (target as Record<string | symbol, unknown>)[property]
            : () => Promise.resolve([]),
        }),
      }],
    }).compileComponents();
    coop = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
    coop.worldZoom = 1;
    coop.enemySprites.corruptRogue = {
      columns: 25,
      rows: 32,
      animated: true,
      contentHeight: 180,
      footFraction: 0.78,
      frames: Array.from({ length: 32 }, () =>
        Array.from({ length: 25 }, () => ({ width: 114, height: 180 }))),
    };
    drawImage = jasmine.createSpy("drawImage");
    context = {
      save: () => undefined,
      restore: () => undefined,
      drawImage,
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;
    spyOn(coop, "tintedEnemyFrame").and.returnValue(document.createElement("canvas"));
    corpse = { species: "corruptRogue", height: 112, facingX: 0, facingY: 1 };
  });

  function frameAt(age: number): number {
    coop.drawCorpseSprite(context, corpse, { x: 100, y: 100 }, age, 1);
    return (coop.tintedEnemyFrame as jasmine.Spy).calls.mostRecent().args[2];
  }

  it("clears the near-black aura around the rising spirit but keeps the spirit and the body", () => {
    const rgba = new Uint8ClampedArray([
      10, 8, 8, 253,       // black aura
      0, 0, 0, 255,         // pure black aura
      120, 200, 235, 255,   // blue spirit
      35, 27, 20, 252,      // brown body
      24, 24, 17, 253,      // neutral dark aura
    ]);
    clearCorruptRogueSoulAura(rgba);
    expect(rgba[3]).withContext("black aura cleared").toBe(0);
    expect(rgba[7]).toBe(0);
    expect(rgba[11]).withContext("blue spirit kept").toBe(255);
    expect(rgba[15]).withContext("brown body kept").toBe(252);
    expect(rgba[19]).toBe(0);
  });
  it("plays the twenty-four spirit cels and the dead corpse cel over the death clip", () => {
    expect(frameAt(0)).toBe(0);
    expect(frameAt(0.95)).toBeLessThan(24);
    expect(frameAt(1.38)).toBe(24);
    expect(frameAt(1.45)).toBe(24);
  });

  it("holds the corpse cel without the spirit until the corpse expires", () => {
    expect(coop.drawCorpseSprite(context, corpse, { x: 100, y: 100 }, 1.9, 1)).toBe(true);
    expect((coop.tintedEnemyFrame as jasmine.Spy).calls.mostRecent().args[2]).toBe(24);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(context.globalAlpha).toBe(1);

    expect(coop.drawCorpseSprite(context, corpse, { x: 100, y: 100 }, 9.5, 1)).toBe(true);
    expect(drawImage).toHaveBeenCalledTimes(2);
    expect((coop.tintedEnemyFrame as jasmine.Spy).calls.mostRecent().args[2]).toBe(24);
    // The corpse's own last stretch of life still fades it out.
    coop.drawCorpseSprite(context, corpse, { x: 100, y: 100 }, 9.5, 0.4);
    expect(context.globalAlpha).toBeCloseTo(0.4, 6);
  });
});
