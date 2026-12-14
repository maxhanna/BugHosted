import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import { D2_LEECH_GLOW_ART } from "./d2-leech-glow.generated";

describe("Leech glow", () => {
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
    component.runActive = true;
    component.activeTab = "run";
    component.rafId = 1;
    return component;
  }

  it("plays the original life and mana overlays when a blow steals both", async () => {
    const coop = await createComponent();
    spyOnProperty(coop, "equippedLifeStealPercent", "get").and.returnValue(10);
    spyOnProperty(coop, "equippedManaStealPercent", "get").and.returnValue(10);
    spyOnProperty(coop, "effectivePlayerMaxHp", "get").and.returnValue(100);
    spyOnProperty(coop, "effectivePlayerMaxMana", "get").and.returnValue(100);
    coop.playerHp = 50;
    coop.playerMana = 50;
    const show = spyOn(coop, "showLeechGlow");

    coop.applyMeleeLeech(100);

    expect(coop.playerHp).toBe(60);
    expect(coop.playerMana).toBe(60);
    expect(show).toHaveBeenCalledWith("life");
    expect(show).toHaveBeenCalledWith("mana");
  });

  it("shows only the red overlay when only life is stolen", async () => {
    const coop = await createComponent();
    spyOnProperty(coop, "equippedLifeStealPercent", "get").and.returnValue(10);
    spyOnProperty(coop, "equippedManaStealPercent", "get").and.returnValue(0);
    spyOnProperty(coop, "effectivePlayerMaxHp", "get").and.returnValue(100);
    coop.playerHp = 50;
    const show = spyOn(coop, "showLeechGlow");

    coop.applyMeleeLeech(100);

    expect(show).toHaveBeenCalledOnceWith("life");
  });

  it("draws both overlays over the hero at the same moment", async () => {
    const coop = await createComponent();
    coop.playerX = 400;
    coop.playerY = 300;
    spyOn(coop, "projectArenaPoint").and.returnValue({ x: 450, y: 350 });
    spyOn(coop, "leechGlowImage").and.returnValue({ complete: true, naturalWidth: 1 } as HTMLImageElement);
    const draw = jasmine.createSpy("drawImage");
    const context = {
      save: () => undefined,
      restore: () => undefined,
      drawImage: draw,
    } as unknown as CanvasRenderingContext2D;
    coop.leechGlowStartedAt.life = performance.now();
    coop.leechGlowStartedAt.mana = performance.now();

    coop.drawLeechGlow(context);

    expect(draw).toHaveBeenCalledTimes(2);
    expect(D2_LEECH_GLOW_ART.life.columns).toBe(8);
    expect(D2_LEECH_GLOW_ART.mana.columns).toBe(13);
  });
});
