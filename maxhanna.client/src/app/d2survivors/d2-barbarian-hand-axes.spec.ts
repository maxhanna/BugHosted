import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { D2SurvivorsComponent } from "./d2survivors.component";
import {
  ATTACK_CLIP_INFO,
  CharacterRig,
  buildCharacterRig,
  gaitForClass,
  heldItemShare,
  isHandAxeName,
  poseCharacterRig,
} from "./character-animation";

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** A barbarian-shaped rig with non-bone weapon_attach groups under each wrist. */
function buildBarbarianDummy(): THREE.Group {
  const model = new THREE.Group();
  const add = (name: string, x: number, y: number, z: number, parent: THREE.Object3D = model): THREE.Bone => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    parent.add(bone);
    return bone;
  };
  add("Pelvis", 0, 0.95, 0);
  add("Spine_01", 0, 1.08, 0);
  add("Spine_02", 0, 1.24, 0);
  add("Neck", 0, 1.38, 0);
  add("Head", 0, 1.44, 0);
  for (const [prefix, side] of [["R", -1], ["L", 1]] as const) {
    add(`${prefix}_Shoulder`, side * 0.09, 1.34, 0);
    add(`${prefix}_UpperArm`, side * 0.2, 1.33, 0);
    add(`${prefix}_ForeArm`, side * 0.42, 1.33, 0);
    const wrist = add(`${prefix}_Wrist`, side * 0.58, 1.33, 0);
    add(`${prefix}_Leg_01`, side * 0.09, 0.92, 0);
    add(`${prefix}_Leg_02`, side * 0.09, 0.52, 0);
    add(`${prefix}_Leg_03`, side * 0.09, 0.08, 0);
    // The stock-free glTF parent nodes stay non-bone groups under the wrist.
    const attach = new THREE.Group();
    attach.name = `${prefix}_weapon_attach`;
    wrist.add(attach);
    // Fanned finger chains: root at the knuckles, middle and tip extending out.
    ["A", "B", "C", "D"].forEach((digit, index) => {
      const root = add(`${prefix}_finger_${digit}_A`, side * 0.08, 0, 0.018 - index * 0.012, wrist);
      const middle = add(`${prefix}_finger_${digit}_B`, side * 0.03, 0, 0, root);
      add(`${prefix}_finger_${digit}_C`, side * 0.02, 0, 0, middle);
    });
  }
  return model;
}

function createComponent(): any {
  const component = Object.create(D2SurvivorsComponent.prototype) as any;
  component.heldItemMeshes = new Map();
  component.heldItemMeshTextures = new Map();
  component.equippedItemArtTextures = new Map();
  component.equippedItemArtRequests = new Map();
  component.weaponHandRestQuaternions = new Map();
  return component;
}

function seedFakeHandAxe(component: any): void {
  const geometry = new THREE.BoxGeometry(0.106, 1.159, 0.442);
  geometry.translate(0, 0, 0.148);
  const template = new THREE.Group();
  template.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
  component.heldItemMeshes.set("hand_axe", Promise.resolve({ mesh: template, height: 1.159 }));
}

function mountFakeAxe(component: any, attach: THREE.Object3D, kind: "weapon" | "offhand"): THREE.Group {
  const visual = new THREE.Group();
  visual.name = `equipped_${kind}_axe`;
  visual.userData["d2sHeldItem"] = { kind, name: "Hand Axe Hand Axe" };
  attach.add(visual);
  const item = {
    id: `hand-axe-${kind}`, name: "Hand Axe", baseName: "Hand Axe", slot: "weapon", equipmentType: "weapon",
  } as any;
  component.attachHeldItemMesh(visual, item, { id: "hand_axe" }, "weapon");
  return visual;
}

async function flushMeshMounts(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function waitFor(check: () => boolean, timeoutMs = 8000): Promise<void> {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > timeoutMs) throw new Error("Timed out waiting for held-item meshes");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function captureBindSegments(model: THREE.Group, prefixes: Array<"R" | "L">): Map<string, number> {
  const bind = new Map<string, number>();
  for (const prefix of prefixes) {
    for (const digit of ["A", "B", "C", "D"]) {
      for (const [from, to] of [["A", "B"], ["B", "C"]]) {
        const start = model.getObjectByName(`${prefix}_finger_${digit}_${from}`)!.getWorldPosition(new THREE.Vector3());
        const end = model.getObjectByName(`${prefix}_finger_${digit}_${to}`)!.getWorldPosition(new THREE.Vector3());
        bind.set(`${prefix}_${digit}_${from}${to}`, start.distanceTo(end));
      }
    }
  }
  return bind;
}

function fingerFold(
  model: THREE.Group, prefix: "R" | "L", side: -1 | 1, wrist: THREE.Vector3, handUnits: number, yaw: number,
): { fingerDir: THREE.Vector3; palmDir: THREE.Vector3; foldAlong: number; foldTowardPalm: number } {
  const rootCenter = new THREE.Vector3();
  const tipCenter = new THREE.Vector3();
  for (const digit of ["A", "B", "C", "D"]) {
    rootCenter.add(model.getObjectByName(`${prefix}_finger_${digit}_A`)!.getWorldPosition(new THREE.Vector3()));
    tipCenter.add(model.getObjectByName(`${prefix}_finger_${digit}_C`)!.getWorldPosition(new THREE.Vector3()));
  }
  rootCenter.divideScalar(4);
  tipCenter.divideScalar(4);
  const fingerDir = rootCenter.clone().sub(wrist).normalize();
  const palmDir = new THREE.Vector3(-side, 0, 0).applyAxisAngle(Y_AXIS, yaw);
  const folded = tipCenter.clone().sub(rootCenter);
  return {
    fingerDir,
    palmDir,
    foldAlong: folded.dot(fingerDir) / handUnits,
    foldTowardPalm: folded.dot(palmDir) / handUnits,
  };
}

interface SeatedVisual {
  prefix: "R" | "L";
  side: -1 | 1;
  kind: "weapon" | "offhand";
  visual: THREE.Group;
}

function assertAxesSeated(
  model: THREE.Group, rig: CharacterRig, bindSegments: Map<string, number>,
  visuals: SeatedVisual[], yaw: number, baseLabel: string,
): void {
  const states = [
    {
      name: "idle",
      state: {
        time: 0, walkPhase: 0, walk: 0, attackTime: Number.POSITIVE_INFINITY, attackSide: -1 as const,
        gait: gaitForClass("barbarian"), offhandHeld: true, weaponless: false,
      },
    },
    {
      name: "barbarianCleave",
      state: {
        time: 0, walkPhase: 0, walk: 0, attackStyle: "barbarianCleave" as const,
        attackTime: ATTACK_CLIP_INFO.barbarianCleave.duration * 0.34, attackSide: -1 as const,
        gait: gaitForClass("barbarian"), offhandHeld: true, weaponless: false,
      },
    },
  ];
  const forward = new THREE.Vector3(0, 0, 1).applyAxisAngle(Y_AXIS, yaw);
  for (const { name: stateName, state } of states) {
    poseCharacterRig(rig, state);
    model.updateMatrixWorld(true);
    for (const { prefix, side, kind, visual } of visuals) {
      const label = `${baseLabel} ${prefix} ${kind} ${stateName}`;
      const hand = rig.hands.find((entry) => entry.side === side)!;
      const wrist = model.getObjectByName(`${prefix}_Wrist`)!.getWorldPosition(new THREE.Vector3());
      const otherWrist = model.getObjectByName(`${prefix === "R" ? "L" : "R"}_Wrist`)!
        .getWorldPosition(new THREE.Vector3());
      const handUnits = hand.handLength! * rig.unitScale;
      const { fingerDir, palmDir, foldAlong, foldTowardPalm } =
        fingerFold(model, prefix, side, wrist, handUnits, yaw);
      const origin = visual.getWorldPosition(new THREE.Vector3());
      const offset = origin.clone().sub(wrist);
      const along = offset.dot(fingerDir) / handUnits;
      const towardPalm = offset.dot(palmDir) / handUnits;
      const sideways = offset.clone()
        .addScaledVector(fingerDir, -offset.dot(fingerDir))
        .addScaledVector(palmDir, -offset.dot(palmDir))
        .length() / handUnits;
      // The grip sits at the knuckles on the palm side of the fist, not at
      // the wrist axis and not out beside the hand.
      expect(along).withContext(`${label} along fingers`).toBeGreaterThan(0.75);
      expect(along).withContext(`${label} along fingers`).toBeLessThan(1.25);
      expect(towardPalm).withContext(`${label} palm side`).toBeGreaterThan(0.15);
      expect(towardPalm).withContext(`${label} palm side`).toBeLessThan(0.45);
      expect(sideways).withContext(`${label} off grip axis`).toBeLessThan(0.12);
      expect(origin.distanceTo(wrist)).withContext(`${label} near own fist`).toBeLessThan(handUnits * 1.7);
      expect(origin.distanceTo(otherWrist)).withContext(`${label} not on the other hand`)
        .toBeGreaterThan(origin.distanceTo(wrist) * 1.4);

      // The fingers fold into a fist around the haft instead of extending
      // splayed past the wrist; every finger segment keeps its length.
      expect(foldTowardPalm).withContext(`${label} fingers curl into palm`).toBeGreaterThan(0.25);
      expect(foldAlong).withContext(`${label} fingers do not stay straight`).toBeLessThan(0.55);
      for (const digit of ["A", "B", "C", "D"]) {
        for (const [from, to] of [["A", "B"], ["B", "C"]]) {
          const start = model.getObjectByName(`${prefix}_finger_${digit}_${from}`)!.getWorldPosition(new THREE.Vector3());
          const end = model.getObjectByName(`${prefix}_finger_${digit}_${to}`)!.getWorldPosition(new THREE.Vector3());
          expect(start.distanceTo(end)).withContext(`${label} ${prefix}_${digit}_${from}${to}`)
            .toBeCloseTo(bindSegments.get(`${prefix}_${digit}_${from}${to}`)!, 3);
        }
      }

      const axeMesh = visual.children[0] as THREE.Mesh;
      expect(axeMesh).withContext(`${label} axe mesh`).toBeTruthy();
      const bladeAxis = new THREE.Vector3(0, 1, 0).transformDirection(axeMesh.matrixWorld).normalize();
      expect(Math.abs(bladeAxis.dot(palmDir))).withContext(`${label} haft across palm`).toBeLessThan(0.25);
      expect(Math.abs(bladeAxis.dot(fingerDir))).withContext(`${label} haft across fingers`).toBeLessThan(0.3);
      expect(bladeAxis.dot(forward)).withContext(`${label} axe faces forward`).toBeGreaterThan(0.4);
      // The axe head sits on the mesh's local +Z, which the mount aims at the
      // enemy instead of out to the side of the hero.
      const headAxis = new THREE.Vector3(0, 0, 1).transformDirection(axeMesh.matrixWorld).normalize();
      // At rest the head leads forward; at cleave contact, where the haft points
      // straight at the enemy, it chops down instead of flipping out sideways.
      const headLead = Math.max(headAxis.dot(forward), -headAxis.y);
      expect(headLead).withContext(`${label} axe head leads the strike`).toBeGreaterThan(0.55);
      expect(Math.abs(headAxis.dot(palmDir))).withContext(`${label} axe head across palm`).toBeLessThan(0.4);
    }
  }
}

describe("Barbarian dual hand axes", () => {
  it("recognises hand axes without confusing the Hatchet Hands claw with an axe", () => {
    for (const name of [
      "Hand Axe", "Hand Axe Hand Axe", "Hand Axe of Fury", "Hatchet", "Rune Hatchet", "Tomahawk",
      "Ethereal Tomahawk", "The Gnasher Hand Axe",
    ]) {
      expect(isHandAxeName(name)).withContext(name).toBeTrue();
    }
    for (const name of ["Hatchet Hands", "Short Sword", "Battle Axe", "War Axe", "Shield", "Buckler", "Claws"]) {
      expect(isHandAxeName(name)).withContext(name).toBeFalse();
    }
    expect(heldItemShare({ name: "Hand Axe", kind: "weapon" } as never)).toBeCloseTo(0.3, 5);
    expect(heldItemShare({ name: "Hand Axe", kind: "offhand" } as never)).toBeCloseTo(0.255, 5);
    expect(heldItemShare({ name: "Tomahawk", kind: "weapon" } as never)).toBeCloseTo(0.3, 5);
    expect(heldItemShare({ name: "Hatchet Hands", kind: "weapon" } as never)).toBeCloseTo(0.2, 5);
  });

  it("seats both hand axes in closed fists through idle and the barbarian cleave", async () => {
    const model = buildBarbarianDummy();
    const rig = buildCharacterRig(model, "barbarian");
    expect(rig.hands).toHaveSize(2);
    model.updateMatrixWorld(true);
    const bindSegments = captureBindSegments(model, ["R", "L"]);

    // Mount through the real component mesh path, with hand-axe proportions.
    const component = createComponent();
    seedFakeHandAxe(component);
    const visuals: SeatedVisual[] = [];
    for (const [prefix, side, kind] of [["R", -1, "weapon"], ["L", 1, "offhand"]] as const) {
      const attach = model.getObjectByName(`${prefix}_weapon_attach`)!;
      expect(attach).withContext(`${prefix} attach group`).toBeDefined();
      const visual = mountFakeAxe(component, attach, kind);
      visuals.push({ prefix, side, kind, visual });
    }
    await flushMeshMounts();
    for (const { kind, visual } of visuals) {
      expect(visual.children.length).withContext(`${kind} axe mesh`).toBe(1);
      // Head-forward axes keep their blade on local +Z, so no side turn.
      expect(visual.children[0].rotation.y).toBeCloseTo(0, 5);
    }
    assertAxesSeated(model, rig, bindSegments, visuals, 0, "synthetic");
  });

  it("seats hand axes mounted before rig build at normalized scale and hero yaw", async () => {
    const model = buildBarbarianDummy();
    const component = createComponent();
    seedFakeHandAxe(component);
    // Menu/class preview mounts visuals before the model is normalized and rigged.
    const pending: SeatedVisual[] = [];
    for (const [prefix, side, kind] of [["R", -1, "weapon"], ["L", 1, "offhand"]] as const) {
      const visual = mountFakeAxe(component, model.getObjectByName(`${prefix}_weapon_attach`)!, kind);
      pending.push({ prefix, side, kind, visual });
    }
    model.scale.setScalar(54);
    model.position.set(0, 12, 0);
    model.updateMatrixWorld(true);
    const rig = buildCharacterRig(model, "barbarian");
    rig.worldHeight = rig.bindHeight * 54;
    await flushMeshMounts();
    for (const { visual } of pending) expect(visual.children).toHaveSize(1);
    const anchor = new THREE.Group();
    anchor.rotation.y = -0.6;
    anchor.add(model);
    model.updateMatrixWorld(true);
    const bindSegments = captureBindSegments(model, ["R", "L"]);
    assertAxesSeated(model, rig, bindSegments, pending, -0.6, "pre-rig");
  });

  it("closes only the hand that holds a single hand axe", async () => {
    const model = buildBarbarianDummy();
    const rig = buildCharacterRig(model, "barbarian");
    const component = createComponent();
    seedFakeHandAxe(component);
    mountFakeAxe(component, model.getObjectByName("R_weapon_attach")!, "weapon");
    await flushMeshMounts();
    poseCharacterRig(rig, {
      time: 0, walkPhase: 0, walk: 0, attackTime: Number.POSITIVE_INFINITY, attackSide: -1,
      gait: gaitForClass("barbarian"), offhandHeld: false, weaponless: false,
    });
    model.updateMatrixWorld(true);
    expect(model.getObjectByName("equipped_offhand_axe")).toBeUndefined();
    const hold = rig.hands.find((entry) => entry.side === -1)!;
    const free = rig.hands.find((entry) => entry.side === 1)!;
    const holdWrist = model.getObjectByName("R_Wrist")!.getWorldPosition(new THREE.Vector3());
    const freeWrist = model.getObjectByName("L_Wrist")!.getWorldPosition(new THREE.Vector3());
    const held = fingerFold(model, "R", -1, holdWrist, hold.handLength! * rig.unitScale, 0);
    const open = fingerFold(model, "L", 1, freeWrist, free.handLength! * rig.unitScale, 0);
    expect(held.foldTowardPalm).toBeGreaterThan(0.25);
    expect(held.foldAlong).toBeLessThan(0.55);
    expect(open.foldAlong).toBeGreaterThan(0.58);
  });

  it("seats the real barbarian's stock hand axes through the component mount flow", async () => {
    const component = createComponent();
    const gltf = await new GLTFLoader().loadAsync("assets/d2survivors/models/barbarian/barbarian.glb");
    const model = gltf.scene as THREE.Group;
    component.applyLeaderboardHeroLoadout(model, "barbarian", null);
    component.normalizeCharacterModel(model, 88);
    const rig = buildCharacterRig(model, "barbarian");
    component.attachBarbarianShoulderPads(model, "barbarian", rig);
    expect(rig.hands.map((hand) => hand.bone.name).sort()).toEqual(["L_Wrist", "R_Wrist"]);
    const offhandHeld = component.attachLeaderboardHeroStockGear(model, "barbarian");
    expect(offhandHeld).toBeTrue();
    const main = model.getObjectByName("equipped_weapon_weapon") as THREE.Group | undefined;
    const off = model.getObjectByName("equipped_weapon_offhand_weapon") as THREE.Group | undefined;
    expect(main).withContext("main hand axe visual").toBeTruthy();
    expect(off).withContext("offhand hand axe visual").toBeTruthy();
    await waitFor(() => main!.children.length > 0 && off!.children.length > 0);
    const anchor = new THREE.Group();
    anchor.rotation.y = 0.7;
    anchor.add(model);
    model.updateMatrixWorld(true);
    const bindSegments = captureBindSegments(model, ["R", "L"]);
    assertAxesSeated(model, rig, bindSegments, [
      { prefix: "R", side: -1, kind: "weapon", visual: main! },
      { prefix: "L", side: 1, kind: "offhand", visual: off! },
    ], 0.7, "real");
  });
});
