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
      expect(fullRun.stride).withContext(classId).toBeGreaterThan(walk.stride * 1.45);
      expect(fullRun.knee).withContext(classId).toBeGreaterThan(walk.knee * 1.4);
      expect(fullRun.elbow).withContext(classId).toBeGreaterThan(walk.elbow + 40);
      expect(fullRun.armSwing).withContext(classId).toBeGreaterThan(walk.armSwing * 1.8);
      expect(fullRun.lean).withContext(classId).toBeGreaterThan(walk.lean);
      expect(fullRun.bob).withContext(classId).toBeGreaterThan(walk.bob);
      expect(blendedGait(classId, 0.5).stride).toBeCloseTo((walk.stride + fullRun.stride) / 2, 5);
    }
    // Heavier builds drive wider and lean harder than the light casters.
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
    // Omitting run keeps the old walk pose exactly.
    expect(walkingExplicit.result.bodyZ).toBeCloseTo(walking.result.bodyZ, 6);
    expect(walkingExplicit.thigh.equals(walking.thigh)).toBeTrue();
    expect(walkingExplicit.spine.equals(walking.spine)).toBeTrue();
    expect(running.result.bodyZ).toBeGreaterThan(walking.result.bodyZ);
    expect(running.thigh.angleTo(walking.thigh)).withContext("thigh swing").toBeGreaterThan(0.15);
    expect(running.spine.angleTo(walking.spine)).withContext("forward lean").toBeGreaterThan(0.05);
  });

  it("lets the R key toggle running and walking during a run", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    const press = (key: string) => component.onGlobalAttackKey({
      key, repeat: false, target: {}, preventDefault: () => undefined,
    } as any);
    expect(component.playerRunEnabled).toBeTrue();
    press("r");
    expect(component.playerRunEnabled).toBeFalse();
    expect(component.playerCanRun).toBeFalse();
    expect(component.keysDown.has("r")).toBeFalse();
    press("r");
    expect(component.playerRunEnabled).toBeTrue();
    expect(component.playerCanRun).toBeTrue();
  });

  it("drains stamina while running, forces a walk at empty, and recovers", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    component.playerX = 250;
    component.playerY = 250;
    component.keysDown.add("d");
    const frame = (ms: number) => {
      component.movePlayer(ms);
      (component as any).updatePlayerStamina(ms / 1000);
    };
    const max = component.hudStaminaMax;
    frame(100);
    const runStep = component.playerMoveX as number;
    expect(runStep).toBeGreaterThan(0);
    expect(component.hudStamina).toBeLessThan(max);
    expect(component.hudStaminaFill).toBeLessThan(1);
    let frames = 0;
    while (component.playerCanRun && frames < 400) {
      frame(100);
      frames += 1;
    }
    expect(frames).withContext("stamina lasts several seconds of running").toBeGreaterThan(30);
    expect(component.hudStamina).toBe(0);
    expect(component.hudStaminaFill).toBe(0);
    expect((component as any).playerStaminaExhausted).toBeTrue();
    expect(component.playerCanRun).toBeFalse();
    frame(100);
    const windedStep = component.playerMoveX as number;
    expect(windedStep).withContext("winded heroes walk at two-thirds speed").toBeCloseTo(runStep * (2 / 3), 5);
    // Toggling R cannot bypass exhaustion while the pool is empty.
    component.togglePlayerRunMode();
    component.togglePlayerRunMode();
    expect(component.playerCanRun).toBeFalse();
    // Standing still refills the pool; running returns only after a quarter.
    component.keysDown.clear();
    component.movePlayer(16);
    const resumeAt = max * 0.25;
    (component as any).updatePlayerStamina(resumeAt / 15 - 0.2);
    expect(component.hudStamina).toBeGreaterThan(0);
    expect((component as any).playerStaminaExhausted).toBeTrue();
    expect(component.playerCanRun).toBeFalse();
    (component as any).updatePlayerStamina(0.5);
    expect((component as any).playerStaminaExhausted).toBeFalse();
    expect(component.playerCanRun).toBeTrue();
    (component as any).updatePlayerStamina(100);
    expect(component.hudStamina).toBe(max);
    expect(component.hudStaminaFill).toBe(1);
    // With R off, a full pool still walks.
    component.hudStamina = max;
    component.togglePlayerRunMode();
    expect(component.playerCanRun).toBeFalse();
    component.keysDown.add("d");
    component.movePlayer(100);
    expect(component.playerMoveX as number).toBeCloseTo(runStep * (2 / 3), 5);
    component.keysDown.clear();
  });

  it("uses class and skill stamina for the pool and refills it on reset", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    expect(component.hudStaminaMax).toBe(84);
    expect(component.hudStamina).toBe(84);
    component.selectedClass = "barbarian";
    expect(component.hudStaminaMax).toBe(92);
    component.skillLevels = { "Increased Stamina": 5 };
    expect(component.hudStaminaMax).toBe(92 + Math.round(92 * 0.9));
    component.selectedClass = "sorceress";
    expect(component.hudStaminaMax).toBe(74);
    component.hudStamina = 3;
    component.playerRunEnabled = false;
    (component as any).playerStaminaExhausted = true;
    (component as any).playerRunBlend = 0.7;
    (component as any).resetPlayerStamina();
    expect(component.hudStamina).toBe(74);
    expect(component.hudStaminaFill).toBe(1);
    expect(component.playerRunEnabled).toBeTrue();
    expect(component.playerCanRun).toBeTrue();
    expect((component as any).playerRunBlend).toBe(0);
  });
});
