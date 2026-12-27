import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import { D2_ARCANE_TOME_ART } from "./d2-arcane-tome-assets.generated";

describe("Moldy Tome", () => {
  let coop: any;
  let now: number;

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
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.towerQuestRead = false;
    now = 1000;
    spyOn(performance, "now").and.callFake(() => now);
    spyOn(coop, "persistRunProgress");
  });

  it("holds its first page until a click turns the pages", () => {
    expect(coop.moldyTomeFrame()).toBe(0);
    now = 50000;
    expect(coop.moldyTomeFrame()).toBe(0);

    coop.readMoldyTome();
    expect(coop.moldyTomeFrame()).toBe(0);

    now += 250;
    expect(coop.moldyTomeFrame()).toBe(1);
    now += 2000;
    expect(coop.moldyTomeFrame()).toBe(3);
    expect(coop.moldyTomeFrame()).toBe(3);
  });

  it("holds the Summoner's tome shut until clicked, then flips it open once", () => {
    coop.enemies = [];
    coop.arcaneTomeOpen = false;
    expect(coop.arcaneTomeFrame()).toBe(0);
    now = 50000;
    expect(coop.arcaneTomeFrame()).toBe(0);

    coop.readArcaneTome();
    expect(coop.arcaneTomeOpen).toBeTrue();
    expect(coop.arcaneTomeFrame()).toBe(0);

    now += 250;
    expect(coop.arcaneTomeFrame()).toBe(1);
    now += 2000;
    expect(coop.arcaneTomeFrame()).toBe(3);
    expect(coop.arcaneTomeFrame()).toBe(3);

    // A second click while it is already open must not start the flip again.
    now += 5000;
    coop.readArcaneTome();
    expect(coop.arcaneTomeFrame()).toBe(3);
  });

  it("draws the Stony Field stand at half the Summoner's scale", () => {
    coop.worldZoom = 1;
    coop.projectionDpr = 1;
    spyOn(coop, "objectArtImage").and.returnValue({ complete: true, naturalWidth: 1 } as HTMLImageElement);
    spyOn(coop, "drawGroundShadow");
    const drawImage = jasmine.createSpy("drawImage");
    const context = {
      save: () => undefined,
      restore: () => undefined,
      drawImage,
    } as unknown as CanvasRenderingContext2D;

    const size = coop.drawArcaneTome(context, { x: 100, y: 100 }, false, 0.5, 0);

    expect(size.width).toBeCloseTo(D2_ARCANE_TOME_ART.frameWidth * 1.6 * 0.5, 5);
    expect(size.height).toBeCloseTo(D2_ARCANE_TOME_ART.frameHeight * 1.6 * 0.5, 5);
  });

  it("opens the reading box and speaks the Countess's story", () => {
    const speech = coop.textToSpeech;
    const speak = spyOn(speech, "speakMessage");
    const stop = spyOn(speech, "stopSpeaking");

    coop.readMoldyTome();

    expect(coop.moldyTomeDialogOpen).toBeTrue();
    expect(coop.towerQuestRead).toBeTrue();
    expect(coop.moldyTomeLines).toHaveSize(2);
    expect(coop.moldyTomeLines[0]).toContain("the Countess");
    expect(coop.moldyTomeLines[1]).toContain("rotting skulls");
    expect(speak).toHaveBeenCalledTimes(1);
    const [line, options] = speak.calls.mostRecent().args as [string, any];
    expect(line).toBe(coop.moldyTomeLines.join(" "));
    expect(options.speaker).toBe("moldy-tome");
    expect(options.pitch).toBe(0.78);
    expect(options.rate).toBe(0.86);
    expect(coop.persistRunProgress).toHaveBeenCalledTimes(1);

    // Reading it again speaks it again without opening a second quest.
    coop.readMoldyTome();
    expect(speak).toHaveBeenCalledTimes(2);
    expect(coop.persistRunProgress).toHaveBeenCalledTimes(1);

    coop.closeMoldyTomeDialog();
    expect(coop.moldyTomeDialogOpen).toBeFalse();
    expect(stop).toHaveBeenCalled();
  });
});
