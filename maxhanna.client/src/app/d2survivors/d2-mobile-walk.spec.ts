import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("A phone's walk", () => {
  let coop: any;
  let arena: HTMLCanvasElement;
  let walk: jasmine.Spy;

  function press(clientX: number, clientY = 250, pointerId = 7): PointerEvent {
    return {
      pointerType: "touch", pointerId, button: 0,
      clientX, clientY, target: arena,
      preventDefault: jasmine.createSpy("preventDefault"),
    } as unknown as PointerEvent;
  }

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
    coop.activeTab = "run";
    coop.runActive = true;
    coop.playerX = 100;
    coop.playerY = 250;
    coop.enemies = [];
    arena = document.createElement("canvas");
    arena.width = 500;
    arena.height = 500;
    spyOn(arena, "getBoundingClientRect").and.returnValue({
      left: 0, top: 0, right: 500, bottom: 500, width: 500, height: 500, x: 0, y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    coop.arenaRef = { nativeElement: arena };
    spyOn(coop, "updateHoveredEnemy").and.callFake(() => { coop.hoveredEnemy = null; });
    coop.hoveredEnemy = null;
    spyOn(coop, "groundPickupAt").and.returnValue(null);
    spyOn(coop, "clickedMonasteryGate").and.returnValue(false);
    spyOn(coop, "clickedCampaignDoor").and.returnValue(null);
    spyOn(coop, "clickedPortalPoint").and.returnValue(null);
    spyOn(coop, "healerAtClientPoint").and.returnValue(false);
    spyOn(coop, "blacksmithAtClientPoint").and.returnValue(false);
    spyOn(coop, "cainAtClientPoint").and.returnValue(false);
    spyOn(coop, "atmaAtClientPoint").and.returnValue(false);
    spyOn(coop, "arenaWorldPointAt").and.returnValue({ x: 350, y: 250 });
    spyOn(coop, "draw");
    walk = spyOn(coop, "startClickGroundMove").and.returnValue(true);
  });

  it("paths to the ground the finger presses, on the press itself", () => {
    coop.onArenaPointerDown(press(350));

    expect(walk).toHaveBeenCalledOnceWith(350, 250, false);
    expect(coop.draw).withContext("the next animation frame paints the press").not.toHaveBeenCalled();
    // The joystick is there for a finger that wants to steer instead.
    expect(coop.virtualJoystickVisible).toBeTrue();
  });

  it("steers with the joystick once the finger drags, and drops that walk", () => {
    const drop = spyOn(coop, "clearClickGroundMove");
    const down = press(350);

    coop.onArenaPointerDown(down);
    expect(walk).toHaveBeenCalledOnceWith(350, 250, false);

    coop.onArenaPointerMove({ ...down, clientX: 380 } as PointerEvent);

    expect(drop).withContext("the steering takes over from the walk").toHaveBeenCalled();
    expect(coop.keysDown.has("d")).withContext("the stick points right").toBeTrue();

    coop.onArenaPointerEnd(down);
    expect(coop.keysDown.size).withContext("the stick lets go").toBe(0);
    expect(coop.virtualJoystickVisible).toBeFalse();
    expect(walk).toHaveBeenCalledTimes(1);
  });

  it("walks on a short drag inside the stick's dead zone", () => {
    const down = press(350);

    coop.onArenaPointerDown(down);
    coop.onArenaPointerMove({ ...down, clientX: 356 } as PointerEvent);
    coop.onArenaPointerEnd(down);

    expect(walk).toHaveBeenCalledOnceWith(350, 250, false);
    expect(coop.keysDown.size).withContext("a nudge is no direction").toBe(0);
  });

  it("moves at full speed along the exact joystick angle", () => {
    spyOn(coop, "campaignTerrainBlocks").and.returnValue(false);
    spyOn(coop, "boneWallBlocksPlayer").and.returnValue(false);
    spyOn(coop, "enemyBodyBlocksStep").and.returnValue(false);
    spyOn(coop, "shiftWorldBy");
    const down = press(350);

    coop.onArenaPointerDown(down);
    coop.onArenaPointerMove({ ...down, clientX: 390, clientY: 280 } as PointerEvent);

    expect(coop.joystickMoveX).toBeCloseTo(0.8, 5);
    expect(coop.joystickMoveY).toBeCloseTo(0.6, 5);
    coop.movePlayer(100);
    const speed = 220 * coop.playerMovementSpeedMultiplier()
      * (coop.playerCanRun ? 1 : 2 / 3) / coop.worldZoom;
    expect(Math.hypot(coop.playerMoveX, coop.playerMoveY)).toBeCloseTo(speed * 0.1, 3);
    expect(coop.playerMoveY / coop.playerMoveX).toBeCloseTo(0.2, 4);

    coop.onArenaPointerEnd(down);
    expect(coop.joystickMoveX).toBe(0);
    expect(coop.joystickMoveY).toBe(0);
  });

  it("keeps a full ninety millisecond frame of walking time", () => {
    spyOn(coop, "update");
    spyOn(coop, "renderCharacter");
    spyOn(coop, "drawSkillVisualEffects");
    spyOn(coop, "drawMinimap");
    spyOn(window, "requestAnimationFrame").and.returnValue(11);
    coop.lastTime = 1000;

    coop.loop(1090);

    expect(coop.update).toHaveBeenCalledWith(90);
  });

  it("runs again as soon as a touch player has stamina", () => {
    coop.mobileSkillButtonsEnabled = true;
    coop.maxStaminaUnits = 1000;
    coop.currentStaminaUnits = 1000;
    coop.isRunToggled = false;
    coop.isExhaustedLock = true;
    coop.isPlayerMoving = false;

    coop.tickStamina();

    expect(coop.isExhaustedLock).toBeFalse();
    expect(coop.playerCanRun).toBeTrue();
  });
});
