import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("D2Survivors held cast input", () => {
  let fixture: ComponentFixture<D2SurvivorsComponent>;
  let component: D2SurvivorsComponent;
  let arena: HTMLCanvasElement;
  let cursor: { x: number; y: number };

  beforeEach(async () => {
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
    fixture = TestBed.createComponent(D2SurvivorsComponent);
    component = fixture.componentInstance;
    component.activeTab = "run";
    component.runActive = true;
    component.playerMaxMana = 1000;
    component.playerMana = 1000;
    component.playerX = 250;
    component.playerY = 250;
    component.enemies = [];
    (component as any).accuracyRoll = () => 0;
    (component as any).blockRoll = () => 99;
    (component as any).attackCooldown = 0;
    (component as any).castState = null;
    (component as any).skillCastCooldowns = {};
    arena = document.createElement("canvas");
    arena.className = "d2s-arena";
    (component as any).arenaRef = { nativeElement: arena };
    cursor = { x: 300, y: 250 };
    (component as any).cursorWorldPoint = { ...cursor };
    spyOn(component as any, "arenaWorldPointAt").and.callFake(() => ({ ...cursor }));
    spyOn(component as any, "playSkillSound");
    spyOn(component as any, "speakHeroVoice");
  });

  afterEach(() => fixture.destroy());

  function rightClickAt(x: number, y: number): void {
    cursor = { x, y };
    (component as any).cursorWorldPoint = { ...cursor };
    const event = new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: x, clientY: y,
    });
    Object.defineProperty(event, "target", { value: arena });
    component.onArenaContextMenu(event);
  }

  it("repeats Teleport every 8 ticks at 105% FCR and updates the live cursor", () => {
    const coop = component as any;
    component.selectedClass = "sorceress";
    component.ownedSkills = ["Teleport"];
    component.skillLevels = { Teleport: 1 };
    component.selectAttackSpellForSlot("secondary", "Teleport");
    component.equipment.helmet = {
      id: "fcr-helm", name: "Helm of Speed", baseName: "Helm", rarity: "magic",
      slot: "armor", equipmentType: "helmet", desc: "", stats: { fasterCastPercent: 105 },
    } as any;
    const teleports: Array<{ x: number; y: number; tick: number }> = [];
    spyOn(coop, "castActiveTeleport").and.callFake((point: { x: number; y: number } | undefined) => {
      if (point) teleports.push({ x: point.x, y: point.y, tick: coop.simulationTick });
    });

    rightClickAt(300, 250);
    expect(component.heldSkillId).toBe("Teleport");
    expect(coop.castState.totalFrames).toBe(8);

    for (let tick = 1; tick <= 21; tick += 1) {
      if (tick === 6) {
        cursor = { x: 360, y: 280 };
        (component as any).cursorWorldPoint = { ...cursor };
      }
      coop.updateCastState(40);
    }

    expect(teleports.length).toBeGreaterThanOrEqual(3);
    expect(teleports[0].tick).toBe(5);
    expect(teleports[1].tick - teleports[0].tick).toBe(8);
    expect(teleports[2].tick - teleports[1].tick).toBe(8);
    expect(teleports[0].x).toBeCloseTo(300, 5);
    expect(teleports[1].x).toBeCloseTo(360, 5);
    expect(teleports[1].y).toBeCloseTo(280, 5);
  });

  it("holds Blizzard for its 45-frame casting delay and auto-starts on expiry", () => {
    const coop = component as any;
    const starts: Array<{ tick: number; actionFrame: number }> = [];
    const realTry = coop.tryAttackSlotSpell.bind(coop);
    spyOn(coop, "tryAttackSlotSpell").and.callFake((...args: any[]) => {
      const ok = realTry(...args);
      if (ok && coop.castState) {
        starts.push({ tick: coop.simulationTick, actionFrame: coop.castState.actionFrame });
      }
      return ok;
    });
    for (const fcr of [0, 105]) {
      coop.clearHeldCastInput();
      coop.castState = null;
      coop.skillCastCooldowns = {};
      coop.attackCooldown = 0;
      coop.heldCastDelayFrames.clear();
      coop.simulationTick = 0;
      starts.length = 0;
      component.playerMana = 1000;
      component.selectedClass = "sorceress";
      component.ownedSkills = ["Blizzard"];
      component.skillLevels = { Blizzard: 1 };
      component.equipment.helmet = fcr > 0 ? {
        id: "fcr-helm", name: "Helm of Speed", baseName: "Helm", rarity: "magic",
        slot: "armor", equipmentType: "helmet", desc: "", stats: { fasterCastPercent: fcr },
      } as any : (null as any);
      component.selectAttackSpellForSlot("secondary", "Blizzard");
      rightClickAt(400, 300);
      const first = starts[0];
      expect(first.tick).toBe(0);
      expect(coop.castState.totalFrames).toBe(fcr === 0 ? 13 : 8);
      expect(coop.skillCastCooldowns["Blizzard"] ?? 0).withContext("not committed on frame 0").toBe(0);
      coop.updateCastState(first.actionFrame * 40);
      expect(coop.skillCastCooldowns["Blizzard"]).withContext("delay starts on the action frame").toBeCloseTo(1.8, 5);
      for (let tick = first.actionFrame + 1; tick <= first.actionFrame + 51; tick += 1) {
        coop.updateCastState(40);
      }
      expect(starts.length).toBeGreaterThanOrEqual(2);
      expect(starts[1].tick - (first.tick + first.actionFrame))
        .withContext(`45-frame delay at ${fcr}% FCR`).toBe(45);
    }
  });

  it("pauses on low mana without dropping heldSkillId and resumes when mana returns", () => {
    const coop = component as any;
    component.selectedClass = "sorceress";
    component.ownedSkills = ["Teleport"];
    component.skillLevels = { Teleport: 1 };
    component.selectAttackSpellForSlot("secondary", "Teleport");
    const teleportCost = coop.skillManaCost("Teleport");
    component.playerMana = teleportCost;
    rightClickAt(300, 250);
    coop.updateCastState(13 * 40);
    expect(component.playerMana).toBe(0);
    expect(component.heldSkillId).toBe("Teleport");
    expect(coop.castState).toBeNull();
    const startsBefore = coop.simulationTick;
    for (let tick = 1; tick <= 15; tick += 1) coop.updateCastState(40);
    expect(coop.simulationTick).toBe(startsBefore + 15);
    expect(coop.castState).toBeNull();
    expect(component.heldSkillId).toBe("Teleport");
    component.playerMana = teleportCost;
    expect(coop.canStartCast("Teleport", coop.aimPoint)).toBeTrue();
    coop.updateCastState(40);
    expect(coop.castState).not.toBeNull();
    expect(component.heldSkillId).toBe("Teleport");
  });

  it("aborts an uncommitted cast on FHR and resumes after recovery", () => {
    const coop = component as any;
    component.selectedClass = "sorceress";
    component.ownedSkills = ["Blizzard"];
    component.skillLevels = { Blizzard: 1 };
    component.selectAttackSpellForSlot("secondary", "Blizzard");
    component.playerMana = 1000;
    rightClickAt(400, 300);
    expect(coop.castState).not.toBeNull();
    coop.updateCastState(2 * 40);
    expect(coop.castState.elapsedTicks).toBe(2);
    coop.applyPlayerHitRecovery();
    expect(coop.castState).toBeNull();
    expect(component.playerMana).toBe(1000);
    expect(coop.skillCastCooldowns["Blizzard"] ?? 0).toBe(0);
    expect(component.heldSkillId).toBe("Blizzard");
    coop.playerHitRecoveryRemaining = 0;
    coop.updateCastState(40);
    expect(coop.castState).not.toBeNull();
    expect(coop.castState.elapsedTicks).toBe(0);
    expect(component.heldSkillId).toBe("Blizzard");
  });

  it("fires the bow on a left-click enemy when the left slot holds Throw weapon", () => {
    const coop = component as any;
    component.selectedClass = "amazon";
    component.basicAttackName = "Attack";
    component.ownedSkills = ["Attack"];
    component.basicAttackSpell = "Throw weapon";
    component.playerX = 100;
    component.playerY = 100;
    component.equipment.weapon = { name: "Short Bow", baseName: "Short Bow", slot: "weapon" } as any;
    const arrows = coop.createUtilityItem("arrows");
    component.equipment.shield = arrows;
    const target = {
      kind: "normal", species: "fallen", spriteFrame: 0, x: 450, y: 100,
      hp: 100, maxHp: 100, speed: 0, r: 12, dmg: 0,
    } as any;
    component.enemies = [target];
    component.attackProjectiles = [];
    coop.attackCooldown = 0;
    coop.updateHoveredEnemy = () => { coop.hoveredEnemy = target; };
    component.onArenaPointerDown({
      pointerType: "mouse", button: 0, clientX: 450, clientY: 100,
      target: arena, pointerId: 1, shiftKey: false,
      preventDefault: () => undefined,
    } as any);
    expect(coop.clickedTargetStopDistance(target)).toBeGreaterThan(500);
    expect(coop.heldAttackTarget?.enemy).toBe(target);
    expect(coop.clickMoveTarget).toBe(target);
    for (let frame = 0; frame < 120 && !component.attackProjectiles.length; frame += 1) {
      component.movePlayer(16);
      coop.updateBasicAttack();
      coop.updateCastState(16);
    }
    expect(component.attackProjectiles.length).withContext("fires an arrow").toBeGreaterThan(0);
    expect(component.attackProjectiles[0].missileId).toBe("d2-arrow");
    expect(component.attackProjectiles[0].thrownWeapon).toBeUndefined();
    expect(target.hp).toBe(100);
    expect((coop.attackAnimationStyle as string)).toBe("bowShot");
  });

  it("fires an arrow at the ground point on shift-click with Throw weapon and a bow", () => {
    const coop = component as any;
    component.selectedClass = "amazon";
    component.basicAttackName = "Attack";
    component.ownedSkills = ["Attack"];
    component.basicAttackSpell = "Throw weapon";
    component.playerX = 100;
    component.playerY = 100;
    component.equipment.weapon = { name: "Short Bow", baseName: "Short Bow", slot: "weapon" } as any;
    const arrows = coop.createUtilityItem("arrows");
    component.equipment.shield = arrows;
    component.enemies = [{
      kind: "normal", species: "fallen", spriteFrame: 0, x: 120, y: 250,
      hp: 100, maxHp: 100, speed: 0, r: 12, dmg: 0,
    } as any];
    component.attackProjectiles = [];
    coop.attackCooldown = 0;
    cursor = { x: 350, y: 300 };
    (component as any).cursorWorldPoint = { ...cursor };
    component.onArenaPointerDown({
      pointerType: "mouse", button: 0, clientX: 350, clientY: 300,
      target: arena, pointerId: 1, shiftKey: true,
      preventDefault: () => undefined,
    } as any);
    expect(component.attackProjectiles.length).withContext("fires one arrow").toBe(1);
    const arrow = component.attackProjectiles[0];
    expect(arrow.missileId).toBe("d2-arrow");
    expect(arrow.target).toBeUndefined();
    expect(arrow.targetX).toBeCloseTo(350, 5);
    expect(arrow.targetY).toBeCloseTo(300, 5);
    expect(arrow.pathHit).toBeTrue();
    expect(arrows.quantity).toBe(349);
    expect((coop.attackAnimationStyle as string)).toBe("bowShot");
  });

  it("covers the missing casting-delay entries", () => {
    for (const [skill, seconds] of [
      ["Shock Web", 0.6], ["Werewolf", 1], ["Werebear", 1], ["Fissure", 2], ["Hydra", 1.6],
    ] as const) {
      expect(component.getSkillCastInterval(skill)).withContext(skill).toBeCloseTo(seconds, 5);
    }
  });
});
