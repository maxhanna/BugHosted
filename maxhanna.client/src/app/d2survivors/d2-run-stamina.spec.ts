import { ComponentFixture, TestBed } from "@angular/core/testing";
import * as THREE from "three";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import {
  CLASS_GAIT,
  CLASS_RUN_GAIT,
  blendedGait,
  buildCharacterRig,
  gaitForClass,
  poseCharacterRig,
  runGaitForClass,
} from "./character-animation";

describe("D2 running gait and stamina", () => {
  async function createFixture(): Promise<ComponentFixture<any>> {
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
    const fixture = TestBed.createComponent(D2SurvivorsComponent);
    const component = fixture.componentInstance as any;
    spyOn(component, "loadGameOptions").and.resolveTo();
    fixture.detectChanges();
    component.activeTab = "run";
    component.runActive = true;
    fixture.detectChanges();
    return fixture;
  }

  function setPool(component: any, maxPoints: number, currentPoints = maxPoints): void {
    component.maxStaminaUnits = maxPoints * 256;
    component.currentStaminaUnits = Math.round(currentPoints * 256);
    component.inTown = false;
    component.infiniteStaminaTimer = 0;
    component.isExhaustedLock = false;
    component.isRunToggled = true;
    component.isMoving = false;
    component.slowerStaminaDrainPct = 0;
    component.healStaminaPlusPct = 0;
    component.playerAttackLockRemaining = 0;
    component.playerLeapRemaining = 0;
    component.playerChargeRemaining = 0;
    component.whirlwindOverlayRemaining = 0;
    component.whirlwindDashRemaining = 0;
    component.whirlwindDashTarget = null;
    (component as any).teleportMovementRemaining = 0;
  }

  function bodyArmor(baseName: string, stats: Record<string, number> = {}): any {
    return {
      id: `test-armor-${baseName}`,
      name: baseName,
      baseName,
      rarity: "normal",
      slot: "armor",
      equipmentType: "body",
      desc: "Test body armor.",
      stats: { armor: 20, ...stats },
    };
  }

  it("adds a distinct run gait to every class and keeps walking unchanged", () => {
    for (const classId of Object.keys(CLASS_GAIT)) {
      const walk = gaitForClass(classId);
      const run = runGaitForClass(classId);
      expect(run.stride).withContext(classId).toBeGreaterThan(0);
      expect(run.elbow).withContext(classId).toBeGreaterThan(20);
      expect(blendedGait(classId, 0)).toBe(walk);
      const fullRun = blendedGait(classId, 1);
      expect(fullRun.walkCadence).toBeCloseTo(walk.walkCadence + run.cadence, 5);
      expect(fullRun.walkCadence).withContext(classId).toBeGreaterThan(walk.walkCadence * 1.3);
      // A run takes a longer step than a walk, but the thigh swing stays in a
      // range a grounded run can reach instead of an airborne split.
      expect(fullRun.stride).withContext(classId).toBeGreaterThan(walk.stride * 1.15);
      expect(fullRun.knee).withContext(classId).toBeGreaterThan(walk.knee * 1.4);
      expect(fullRun.elbow).withContext(classId).toBeGreaterThan(walk.elbow + 40);
      expect(fullRun.armSwing).withContext(classId).toBeGreaterThan(walk.armSwing * 1.8);
      expect(fullRun.lean).withContext(classId).toBeGreaterThan(walk.lean);
      expect(fullRun.bob).withContext(classId).toBeGreaterThan(walk.bob);
      expect(blendedGait(classId, 0.5).stride).toBeCloseTo((walk.stride + fullRun.stride) / 2, 5);
    }
    expect(blendedGait("barbarian", 1).stride).toBeGreaterThan(blendedGait("sorceress", 1).stride);
    expect(blendedGait("barbarian", 1).lean).toBeGreaterThan(blendedGait("sorceress", 1).lean);
    expect(runGaitForClass("warlock")).toBe(CLASS_RUN_GAIT["paladin"]);
  });

  it("changes the posed skeleton when the run blend is on", () => {
    const model = new THREE.Group();
    const add = (name: string, x: number, y: number, z: number): THREE.Bone => {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.position.set(x, y, z);
      model.add(bone);
      return bone;
    };
    add("pelvis_bind_jnt", 0, 0.95, 0);
    add("spine_01_bind_jnt", 0, 1.08, 0);
    add("spine_02_bind_jnt", 0, 1.24, 0);
    add("neck_bind_jnt", 0, 1.38, 0);
    add("head_bind_jnt", 0, 1.44, 0);
    for (const [prefix, side] of [["R", -1], ["L", 1]] as const) {
      add(`${prefix}_shoulder_bind_jnt`, side * 0.1, 1.34, 0);
      add(`${prefix}_upr_arm_bind_jnt`, side * 0.12, 1.33, 0);
      add(`${prefix}_lwr_arm_bind_jnt`, side * 0.42, 1.33, 0);
      add(`${prefix}_hand_bind_jnt`, side * 0.66, 1.33, 0);
      add(`${prefix}_leg_01_bind_jnt`, side * 0.09, 0.92, 0);
      add(`${prefix}_leg_02_bind_jnt`, side * 0.09, 0.52, 0);
      add(`${prefix}_leg_03_bind_jnt`, side * 0.09, 0.1, 0);
      add(`${prefix}_leg_04_bind_jnt`, side * 0.09, 0.08, 0.12);
    }
    const rig = buildCharacterRig(model, "paladin");
    const sample = (run?: number) => {
      const result = poseCharacterRig(rig, {
        time: 0,
        walkPhase: Math.PI / 4,
        walk: 1,
        ...(run === undefined ? {} : { run }),
        attackTime: Number.POSITIVE_INFINITY,
        attackSide: 1,
        gait: gaitForClass("paladin"),
      });
      return {
        result,
        thigh: rig.thighs.find((thigh) => thigh.side > 0)!.bone.quaternion.clone(),
        spine: rig.spine!.bone.quaternion.clone(),
      };
    };
    const walking = sample();
    const walkingExplicit = sample(0);
    const running = sample(1);
    expect(walkingExplicit.result.bodyZ).toBeCloseTo(walking.result.bodyZ, 6);
    expect(walkingExplicit.thigh.equals(walking.thigh)).toBeTrue();
    expect(walkingExplicit.spine.equals(walking.spine)).toBeTrue();
    expect(running.result.bodyZ).toBeGreaterThan(walking.result.bodyZ);
    // The grounded run adds a smaller thigh swing than the old airborne split,
    // so check a clear but realistic difference at this phase.
    expect(running.thigh.angleTo(walking.thigh)).withContext("thigh swing").toBeGreaterThan(0.04);
    expect(running.spine.angleTo(walking.spine)).withContext("forward lean").toBeGreaterThan(0.05);
  });

  it("calculates the stamina pool from class, level, vitality and flat items in 256-unit steps", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    expect(component.staminaPerLevel).toBe(1);
    expect(component.staminaPerVitality).toBe(1);
    // Amazon: 84 base, level 1, 20 vitality, no items.
    expect(component.maxStamina).toBe(104);
    expect(component.maxStaminaUnits).toBe(104 * 256);
    expect(component.hudStaminaMax).toBe(104);
    expect(component.hudStamina).toBe(104);

    // Assassin gains 1.25 stamina per Vitality and floors the result.
    component.selectedClass = "assassin";
    component.playerLevel = 10;
    component.spentAttributes = [0, 0, 20, 0];
    component.equipment.body = bodyArmor("Leather Armor", { maxStamina: 20 });
    expect(component.staminaPerVitality).toBe(1.25);
    // 95 base + 9 levels + floor(40 * 1.25) + 20 flat = 174.
    expect(component.maxStamina).toBe(174);
    expect(component.maxStaminaUnits).toBe(174 * 256);

    component.playerLevel = 1;
    component.spentAttributes = [0, 0, 1, 0];
    component.equipment.body = null;
    // 95 base + floor(21 * 1.25) = 95 + 26 = 121.
    expect(component.maxStamina).toBe(121);

    component.selectedClass = "barbarian";
    component.spentAttributes = [0, 0, 0, 0];
    component.playerLevel = 1;
    component.skillLevels = { "Increased Stamina": 5 };
    // Base 92 + round(92 * 0.9) = 175, plus 25 Vitality = 200.
    expect(component.maxStamina).toBe(200);

    component.hudStamina = 3;
    component.isRunToggled = false;
    component.isExhaustedLock = true;
    component.infiniteStaminaTimer = 750;
    component.playerRunBlend = 0.7;
    component.playerStaminaExhausted = true;
    component.resetPlayerStamina();
    expect(component.hudStaminaMax).toBe(200);
    expect(component.hudStamina).toBe(200);
    expect(component.currentStaminaUnits).toBe(200 * 256);
    expect(component.hudStaminaFill).toBe(1);
    expect(component.isRunToggled).toBeTrue();
    expect(component.playerRunEnabled).toBeTrue();
    expect(component.isExhaustedLock).toBeFalse();
    expect(component.infiniteStaminaTimer).toBe(0);
    expect(component.playerRunBlend).toBe(0);
  });

  it("uses RUNNING only when toggled, moving, fuelled, unlocked and no movement skill is active", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    const press = (key: string) => component.onGlobalAttackKey({
      key, repeat: false, target: {}, preventDefault: () => undefined,
    } as any);
    setPool(component, 100);
    expect(component.isRunToggled).toBeTrue();
    expect(component.isMoving).toBeFalse();
    expect(component.isRunning).toBeFalse();
    component.isMoving = true;
    expect(component.isRunning).toBeTrue();
    press("r");
    expect(component.isRunToggled).toBeFalse();
    expect(component.playerRunEnabled).toBeFalse();
    expect(component.playerCanRun).toBeFalse();
    expect(component.isRunning).toBeFalse();
    press("r");
    expect(component.isRunToggled).toBeTrue();
    expect(component.isRunning).toBeTrue();

    component.currentStaminaUnits = 0;
    expect(component.isRunning).toBeFalse();
    component.currentStaminaUnits = 256;
    component.isExhaustedLock = true;
    expect(component.isRunning).toBeFalse();
    component.isExhaustedLock = false;
    expect(component.isRunning).toBeTrue();

    component.playerChargeRemaining = 1;
    expect(component.movementSkillActive).toBeTrue();
    expect(component.isRunning).toBeFalse();
    component.playerChargeRemaining = 0;
    component.playerLeapRemaining = 1;
    expect(component.isRunning).toBeFalse();
    component.playerLeapRemaining = 0;
    component.whirlwindOverlayRemaining = 1;
    expect(component.isRunning).toBeFalse();
    component.whirlwindOverlayRemaining = 0;
    component.teleportMovementRemaining = 0.08;
    expect(component.isRunning).toBeFalse();
    component.teleportMovementRemaining = 0;
    expect(component.isRunning).toBeTrue();
  });

  it("drains 40 units per 40 ms tick, scales by body armor and slower drain, and ignores shields", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    setPool(component, 100);
    component.equipment.body = null;
    component.equipment.shield = bodyArmor("Full Plate Mail");
    component.isRunToggled = true;
    component.isMoving = true;
    expect(component.armorPenalty).toBe(0);
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256 - 40);

    component.equipment.shield = null;
    component.equipment.body = bodyArmor("Leather Armor");
    expect(component.armorPenalty).toBe(0);
    component.currentStaminaUnits = 100 * 256;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256 - 40);

    component.equipment.body = bodyArmor("Chain Mail");
    expect(component.armorPenalty).toBe(5);
    component.currentStaminaUnits = 100 * 256;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256 - 60);

    component.equipment.body = bodyArmor("Full Plate Mail");
    expect(component.armorPenalty).toBe(10);
    component.currentStaminaUnits = 100 * 256;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256 - 80);

    component.slowerStaminaDrainPct = 25;
    component.currentStaminaUnits = 100 * 256;
    component.tickStamina();
    // floor(40 * 2 * 75 / 100) = 60.
    expect(component.currentStaminaUnits).toBe(100 * 256 - 60);

    component.slowerStaminaDrainPct = 100;
    component.currentStaminaUnits = 100 * 256;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256 - 1);

    component.equipment.body = bodyArmor("Light Plate");
    expect(component.armorPenalty).toBe(5);
    component.equipment.body = bodyArmor("Ancient Armor");
    expect(component.armorPenalty).toBe(10);
  });

  it("runs a deterministic accumulator of whole 40 ms frames", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    setPool(component, 100);
    component.equipment.body = null;
    component.isRunToggled = true;
    component.isMoving = true;

    component.updatePlayerStamina(39);
    expect(component.currentStaminaUnits).toBe(100 * 256);
    component.updatePlayerStamina(1);
    expect(component.currentStaminaUnits).toBe(100 * 256 - 40);
    component.updatePlayerStamina(100);
    // 100 ms holds two whole frames (80 ms) and keeps 20 ms in the accumulator.
    expect(component.currentStaminaUnits).toBe(100 * 256 - 120);
    component.updatePlayerStamina(20);
    expect(component.currentStaminaUnits).toBe(100 * 256 - 160);
    component.updatePlayerStamina(0);
    component.updatePlayerStamina(Number.NaN);
    expect(component.currentStaminaUnits).toBe(100 * 256 - 160);
  });

  it("empties into an exhaustion lock, forces walking, and clears the lock only after standing still", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    setPool(component, 1, 0.1);
    component.isRunToggled = true;
    component.isMoving = true;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(0);
    expect(component.isRunToggled).toBeFalse();
    expect(component.isExhaustedLock).toBeTrue();
    expect(component.playerCanRun).toBeFalse();
    expect(component.isRunning).toBeFalse();
    expect(component.hudStamina).toBe(0);
    expect(component.staminaBarColor).toBe("red");

    component.togglePlayerRunMode();
    expect(component.isRunToggled).toBeTrue();
    expect(component.playerCanRun).toBeFalse();
    expect(component.isRunning).toBeFalse();
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(0);
    expect(component.isExhaustedLock).toBeTrue();

    component.isMoving = false;
    component.tickStamina();
    // Standing clears the lock and adds floor(maxUnits / 256) = 1 unit here.
    expect(component.isExhaustedLock).toBeFalse();
    expect(component.currentStaminaUnits).toBe(1);
    expect(component.hudStamina).toBe(0);
    component.isMoving = true;
    expect(component.isRunning).toBeTrue();
  });

  it("regenerates at the standing and walking rates, pauses for attacks, and clears locks on stop", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    setPool(component, 100, 10);
    component.isRunToggled = false;
    component.isExhaustedLock = true;
    component.isMoving = false;
    component.healStaminaPlusPct = 25;
    component.tickStamina();
    // Standing: floor((25600 / 256) * 1.25) = 125 units; lock clears on stop.
    expect(component.isExhaustedLock).toBeFalse();
    expect(component.currentStaminaUnits).toBe(10 * 256 + 125);

    component.isMoving = true;
    component.isExhaustedLock = true;
    component.currentStaminaUnits = 1000;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(1000);
    expect(component.isExhaustedLock).toBeTrue();

    component.isExhaustedLock = false;
    component.healStaminaPlusPct = 50;
    component.currentStaminaUnits = 1000;
    component.tickStamina();
    // Walking: floor((25600 / 512) * 1.5) = 75 units.
    expect(component.currentStaminaUnits).toBe(1075);
    expect(component.isExhaustedLock).toBeFalse();

    component.isMoving = false;
    component.healStaminaPlusPct = 0;
    component.playerAttackLockRemaining = 0.2;
    component.currentStaminaUnits = 1000;
    component.isExhaustedLock = true;
    component.tickStamina();
    expect(component.isExhaustedLock).toBeFalse();
    expect(component.currentStaminaUnits).toBe(1000);
    component.playerAttackLockRemaining = 0;

    component.currentStaminaUnits = 25580;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(25600);
  });

  it("does not drain in town, but still applies walking regeneration and exhaustion lock rules", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    setPool(component, 100, 50);
    component.inTown = true;
    component.isMoving = true;
    component.isRunToggled = true;
    component.healStaminaPlusPct = 0;
    component.tickStamina();
    // No drain; walking regen adds floor(25600 / 512) = 50 units.
    expect(component.currentStaminaUnits).toBe(50 * 256 + 50);
    expect(component.isExhaustedLock).toBeFalse();

    component.currentStaminaUnits = 1000;
    component.isExhaustedLock = true;
    component.isRunToggled = false;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(1000);
    component.isMoving = false;
    component.tickStamina();
    expect(component.isExhaustedLock).toBeFalse();
    expect(component.currentStaminaUnits).toBe(1100);
  });

  it("handles stamina potions, stacking infinite timers, and blue, red and yellow bar colors", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    setPool(component, 100, 26);
    expect(component.staminaBarColor).toBe("yellow");
    component.currentStaminaUnits = 25 * 256;
    expect(component.staminaBarColor).toBe("red");
    component.currentStaminaUnits = 100 * 256;
    component.isExhaustedLock = true;
    expect(component.staminaBarColor).toBe("red");
    component.isExhaustedLock = false;
    component.infiniteStaminaTimer = 1;
    expect(component.staminaBarColor).toBe("blue");
    component.infiniteStaminaTimer = 0;

    setPool(component, 100, 1);
    spyOn(component, "playPotionDrinkSound");
    spyOn(component, "persistRunProgress");
    component.beltSlots[0] = { kind: "stamina" };
    component.drinkBeltPotion(0);
    expect(component.beltSlots[0].kind).toBeNull();
    expect(component.infiniteStaminaTimer).toBe(750);
    expect(component.currentStaminaUnits).toBe(100 * 256);
    expect(component.isExhaustedLock).toBeFalse();
    expect(component.staminaBarColor).toBe("blue");
    expect(component.hudStamina).toBe(100);

    component.beltSlots[0] = { kind: "stamina" };
    component.drinkBeltPotion(0);
    expect(component.infiniteStaminaTimer).toBe(1500);
    expect(component.currentStaminaUnits).toBe(100 * 256);

    component.currentStaminaUnits = 1;
    component.isRunToggled = true;
    component.isMoving = true;
    component.isExhaustedLock = true;
    component.tickStamina();
    expect(component.infiniteStaminaTimer).toBe(1499);
    expect(component.currentStaminaUnits).toBe(100 * 256);
    expect(component.isExhaustedLock).toBeFalse();
    expect(component.staminaBarColor).toBe("blue");

    component.infiniteStaminaTimer = 1;
    component.currentStaminaUnits = 128;
    component.isExhaustedLock = true;
    component.tickStamina();
    expect(component.infiniteStaminaTimer).toBe(0);
    expect(component.currentStaminaUnits).toBe(100 * 256);
    expect(component.isExhaustedLock).toBeFalse();
    expect(component.staminaBarColor).toBe("yellow");
  });

  it("applies the running defense and block penalty but not during movement skills or walking", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    setPool(component, 100);
    component.equipment.body = bodyArmor("Chain Mail", { armor: 80 });
    component.baseBlockChance = 60;
    expect(component.playerDefense).toBe(80);
    expect(component.baseBlockChance).toBe(60);
    expect(component.effectiveDefense).toBe(80);
    expect(component.effectiveBlockChance).toBe(60);

    component.isMoving = true;
    component.isRunToggled = true;
    expect(component.isRunning).toBeTrue();
    expect(component.effectiveDefense).toBe(0);
    expect(component.effectiveBlockChance).toBe(20);
    component.baseBlockChance = 90;
    expect(component.baseBlockChance).toBe(75);
    expect(component.effectiveBlockChance).toBe(25);

    component.playerChargeRemaining = 1;
    expect(component.isRunning).toBeFalse();
    expect(component.effectiveDefense).toBe(80);
    expect(component.effectiveBlockChance).toBe(75);
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256);
    component.playerChargeRemaining = 0;

    component.playerLeapRemaining = 1;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256);
    expect(component.effectiveDefense).toBe(80);
    component.playerLeapRemaining = 0;

    component.whirlwindOverlayRemaining = 1;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256);
    expect(component.effectiveDefense).toBe(80);
    component.whirlwindOverlayRemaining = 0;

    component.teleportMovementRemaining = 0.08;
    component.tickStamina();
    expect(component.currentStaminaUnits).toBe(100 * 256);
    expect(component.effectiveDefense).toBe(80);
    component.teleportMovementRemaining = 0;

    component.baseBlockChance = 60;
    component.isRunToggled = false;
    expect(component.effectiveDefense).toBe(80);
    expect(component.effectiveBlockChance).toBe(60);
  });
});
