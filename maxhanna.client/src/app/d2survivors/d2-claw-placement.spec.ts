import * as THREE from "three";
import { D2SurvivorsComponent } from "./d2survivors.component";
import {
  ATTACK_CLIP_INFO,
  buildCharacterRig,
  gaitForClass,
  heldItemShare,
  isClawWeaponName,
  poseCharacterRig,
} from "./character-animation";

describe("Assassin claw placement", () => {
  it("recognises every claw base by name without catching non-claw items", () => {
    for (const name of [
      "Katar", "Wrist Blade", "Hatchet Hands", "Cestus", "Claws", "Blade Talons",
      "Scissors Katar", "Quhab", "Wrist Spike", "Fascia", "Hand Scythe",
      "Greater Talons", "Scissors Quhab", "Suwayyah", "Wrist Sword", "War Fist",
      "Battle Cestus", "Feral Claws", "Runic Talons", "Scissors Suwayyah",
      "Katar Katar", "Claws of the Wolf", "Jade Talon",
    ]) {
      expect(isClawWeaponName(name)).withContext(name).toBeTrue();
    }
    for (const name of [
      "Short Sword", "Kris", "Hand Axe", "Crossbow", "Grimoire",
      "Long Bow Raven Claw", "Raven Claw", "Cleglaw's Claw", "Short Bow",
    ]) {
      expect(isClawWeaponName(name)).withContext(name).toBeFalse();
    }
    expect(heldItemShare({ name: "Jade Talon", kind: "weapon" } as never)).toBeCloseTo(0.2, 5);
    expect(heldItemShare({ name: "Long Bow Raven Claw", kind: "weapon" } as never)).toBeCloseTo(0.72, 5);
  });

  it("mounts claw meshes with the blade along local Y and the grip origin on the handle", async () => {
    const component = Object.create(D2SurvivorsComponent.prototype) as any;
    component.heldItemMeshes = new Map();
    const cases = [
      { id: "katar", name: "Katar", size: [0.0756, 0.4364, 1.3903], offset: [0, 0, 0.3048], back: 0.3903 },
      { id: "claws", name: "Claws", size: [0.2644, 0.4722, 1.4439], offset: [-0.022, 0, 0.278], back: 0.4439 },
    ];
    for (const entry of cases) {
      const geometry = new THREE.BoxGeometry(entry.size[0], entry.size[1], entry.size[2]);
      geometry.translate(entry.offset[0], entry.offset[1], entry.offset[2]);
      const template = new THREE.Group();
      template.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
      component.heldItemMeshes.set(entry.id, Promise.resolve({ mesh: template, height: entry.size[2] }));
      const parent = new THREE.Group();
      const visual = new THREE.Group();
      parent.add(visual);
      const item = {
        id: `claw-${entry.id}`, name: entry.name, baseName: entry.name, slot: "weapon", equipmentType: "claw",
      } as any;
      component.attachHeldItemMesh(visual, item, { id: entry.id }, "weapon");
      await Promise.resolve();
      await Promise.resolve();
      expect(visual.children).withContext(entry.id).toHaveSize(1);
      const scene = visual.children[0] as THREE.Group;
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      expect(scene.rotation.x).withContext(entry.id).toBeCloseTo(-Math.PI / 2, 5);
      expect(Math.abs(scene.rotation.y)).withContext(entry.id).toBeLessThan(1e-6);
      expect(Math.abs(scene.rotation.z)).withContext(entry.id).toBeLessThan(1e-6);
      expect(size.y).withContext(entry.id).toBeCloseTo(entry.size[2], 3);
      expect(size.x).withContext(entry.id).toBeCloseTo(entry.size[0], 3);
      expect(size.z).withContext(entry.id).toBeCloseTo(entry.size[1], 3);
      expect(center.x).withContext(entry.id).toBeCloseTo(0, 3);
      expect(center.z).withContext(entry.id).toBeCloseTo(0, 3);
      expect(box.min.y).withContext(entry.id).toBeCloseTo(-entry.back, 3);
      expect(box.max.y).withContext(entry.id).toBeCloseTo(1, 3);
    }
  });

  it("seats both claws in the assassin's fists through the mount path at idle and mid-strike", async () => {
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
    const fingers: Record<string, string[]> = { R: [], L: [] };
    for (const [prefix, side] of [["R", -1], ["L", 1]] as const) {
      add(`${prefix}_shoulder_bind_jnt`, side * 0.1, 1.34, 0);
      add(`${prefix}_upr_arm_bind_jnt`, side * 0.12, 1.33, 0);
      add(`${prefix}_lwr_arm_bind_jnt`, side * 0.42, 1.33, 0);
      add(`${prefix}_hand_bind_jnt`, side * 0.66, 1.33, 0);
      add(`${prefix}_leg_01_bind_jnt`, side * 0.09, 0.92, 0);
      add(`${prefix}_leg_02_bind_jnt`, side * 0.09, 0.52, 0);
      add(`${prefix}_leg_04_bind_jnt`, side * 0.09, 0.1, 0);
      ["index", "middle", "ring", "pinky"].forEach((digit, index) => {
        const name = `hand_${digit}_01_${prefix}_JNT`;
        add(name, side * 0.70, 1.33, 0.02 - index * 0.0133);
        fingers[prefix].push(name);
      });
    }
    const anchor = new THREE.Group();
    anchor.add(model);
    const rig = buildCharacterRig(model, "assassin");
    expect(rig.hands).toHaveSize(2);

    // Mount the claws through the real attach path so the mesh rotation and
    // the animation placement frame cannot drift apart.
    const component = Object.create(D2SurvivorsComponent.prototype) as any;
    component.heldItemMeshes = new Map();
    const geometry = new THREE.BoxGeometry(0.0756, 0.4364, 1.3903);
    geometry.translate(0, 0, 0.3048);
    const template = new THREE.Group();
    template.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
    component.heldItemMeshes.set("katar", Promise.resolve({ mesh: template, height: 1.3903 }));
    const claws: { side: -1 | 1; visual: THREE.Group; scene: THREE.Group }[] = [];
    for (const [prefix, side, kind] of [["R", -1, "weapon"], ["L", 1, "offhand"]] as const) {
      const visual = new THREE.Group();
      visual.name = `equipped_${kind}_claw`;
      visual.userData["d2sHeldItem"] = { kind, name: "Katar Katar" };
      model.getObjectByName(`${prefix}_hand_bind_jnt`)!.add(visual);
      const item = { id: "katar", name: "Katar", baseName: "Katar", slot: "weapon", equipmentType: "claw" } as any;
      component.attachHeldItemMesh(visual, item, { id: "katar" }, "weapon");
    }
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    for (const [prefix, side] of [["R", -1], ["L", 1]] as const) {
      const visual = model.getObjectByName(`${prefix}_hand_bind_jnt`)!.children
        .find((child) => child.name === `equipped_${side < 0 ? "weapon" : "offhand"}_claw`) as THREE.Group;
      expect(visual.children).withContext(prefix).toHaveSize(1);
      claws.push({ side, visual, scene: visual.children[0] as THREE.Group });
    }

    const states = [
      {
        label: "idle",
        idle: true,
        state: {
          time: 0, walkPhase: 0, walk: 0, attackTime: Number.POSITIVE_INFINITY, attackSide: -1 as const,
          gait: gaitForClass("assassin"),
        },
      },
      {
        label: "clawFlurry",
        idle: false,
        state: {
          time: 0, walkPhase: 0, walk: 0, attackStyle: "clawFlurry" as const,
          attackTime: ATTACK_CLIP_INFO.clawFlurry.duration * 0.45, attackSide: -1 as const,
          gait: gaitForClass("assassin"),
        },
      },
    ];
    for (const { label, idle, state } of states) {
      poseCharacterRig(rig, state);
      model.updateMatrixWorld(true);
      for (const { side, visual, scene } of claws) {
        const prefix = `${side < 0 ? "R" : "L"} ${label}`;
        const hand = rig.hands.find((entry) => entry.side === side)!;
        const forearm = rig.forearms.find((entry) => entry.side === side)!;
        const wrist = hand.bone.getWorldPosition(new THREE.Vector3());
        const elbow = forearm.bone.getWorldPosition(new THREE.Vector3());
        const rootCenter = new THREE.Vector3();
        for (const name of fingers[side < 0 ? "R" : "L"]) {
          rootCenter.add(model.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()));
        }
        rootCenter.divideScalar(4);
        const finger = rootCenter.clone().sub(wrist);
        const handLength = finger.length();
        finger.normalize();
        const index = model.getObjectByName(`hand_index_01_${side < 0 ? "R" : "L"}_JNT`)!
          .getWorldPosition(new THREE.Vector3());
        const pinky = model.getObjectByName(`hand_pinky_01_${side < 0 ? "R" : "L"}_JNT`)!
          .getWorldPosition(new THREE.Vector3());
        const across = pinky.clone().sub(index).normalize();
        const gripAxis = across.clone().negate();
        const forearmDir = wrist.clone().sub(elbow).normalize();
        // The raw mesh runs its blade along +Z and its crossbar across Y; the
        // mount rotation lays those onto the posed hand frame.
        const blade = new THREE.Vector3(0, 0, 1).transformDirection(scene.matrixWorld).normalize();
        const crossbar = new THREE.Vector3(0, 1, 0).transformDirection(scene.matrixWorld).normalize();
        expect(blade.dot(finger)).withContext(prefix).toBeGreaterThan(0.99);
        expect(crossbar.dot(gripAxis)).withContext(prefix).toBeGreaterThan(0.99);
        expect(Math.abs(blade.dot(crossbar))).withContext(prefix).toBeLessThan(0.02);
        // The wrist continues the forearm naturally instead of bending backwards.
        expect(finger.dot(forearmDir)).withContext(prefix).toBeGreaterThan(0.9);
        if (idle) {
          // Blades lead forward and down out of the knuckles in the idle stance.
          expect(blade.z).withContext(prefix).toBeGreaterThan(0.5);
          expect(blade.y).withContext(prefix).toBeLessThan(0);
        }
        // The grip origin sits in the palm between wrist and knuckles, not off the hand.
        const gripOffset = visual.getWorldPosition(new THREE.Vector3()).sub(wrist);
        const along = gripOffset.dot(finger);
        expect(along / handLength).withContext(prefix).toBeGreaterThan(0.25);
        expect(along / handLength).withContext(prefix).toBeLessThan(0.65);
        expect(gripOffset.clone().addScaledVector(finger, -along).length()).withContext(prefix)
          .toBeLessThan(handLength * 0.05);
      }
    }
  });

  it("seats a Barbarian's off-hand Hand Scythe upright in the closed off fist", () => {
    const makeModel = (withOffhand: boolean) => {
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
        add(`${prefix}_leg_04_bind_jnt`, side * 0.09, 0.1, 0);
        for (const [digit, finger] of ["A", "B", "C", "D"].entries()) {
          for (const [segment, letter] of ["A", "B", "C"].entries()) {
            add(`${prefix}_finger_${finger}_${letter}`, side * (0.70 + segment * 0.02), 1.33, -0.015 + digit * 0.01);
          }
        }
      }
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.44, 0.24), new THREE.MeshStandardMaterial());
      body.position.set(0, 0.82, 0);
      model.add(body);
      model.scale.setScalar(88 / 1.44);
      const rig = buildCharacterRig(model, "barbarian");
      const hands: Record<string, THREE.Bone> = {};
      model.traverse((node) => { if (node.name.endsWith("_hand_bind_jnt")) hands[node.name] = node as THREE.Bone; });
      const main = new THREE.Group();
      main.name = "equipped_weapon_weapon";
      main.userData["d2sHeldItem"] = { kind: "weapon", name: "Hand Axe Hand Axe", celHeight: 111 };
      hands["R_hand_bind_jnt"].add(main);
      if (withOffhand) {
        const offhand = new THREE.Group();
        offhand.name = "equipped_weapon_offhand_weapon";
        offhand.userData["d2sHeldItem"] = { kind: "offhand", name: "Hand Scythe Hand Scythe", celHeight: 111 };
        hands["L_hand_bind_jnt"].add(offhand);
      }
      const anchor = new THREE.Group();
      anchor.add(model);
      poseCharacterRig(rig, {
        time: 0, walkPhase: 0, walk: 0, attackTime: Number.POSITIVE_INFINITY,
        attackSide: -1, gait: gaitForClass("barbarian"), offhandHeld: true,
      });
      anchor.updateMatrixWorld(true);
      return { model, rig, anchor };
    };
    const armed = makeModel(true);
    const empty = makeModel(false);
    const scythe = armed.model.getObjectByName("equipped_weapon_offhand_weapon")!;
    const axe = armed.model.getObjectByName("equipped_weapon_weapon")!;
    const up = (visual: THREE.Object3D) => new THREE.Vector3(0, 1, 0)
      .applyQuaternion(visual.getWorldQuaternion(new THREE.Quaternion())).normalize();
    const scytheUp = up(scythe);
    const axeUp = up(axe);
    // The off-hand scythe aims up and forward like the main-hand weapon, not
    // down the fingers like an Assassin's punch blade.
    expect(scytheUp.y).toBeGreaterThan(0.4);
    expect(scytheUp.z).toBeGreaterThan(0.3);
    expect(scytheUp.angleTo(axeUp)).toBeLessThan(0.35);
    // Its grip sits on the left fist, not off the hand.
    const offHand = armed.rig.hands.find((hand) => hand.side === 1)!;
    const fist = offHand.bone.getWorldPosition(new THREE.Vector3());
    const grip = scythe.getWorldPosition(new THREE.Vector3());
    const bodyHeight = armed.rig.worldHeight ?? armed.rig.bindHeight;
    expect(grip.distanceTo(fist)).toBeLessThan(bodyHeight * 0.08);
    // The off hand closes into a fist around the grip.
    for (const finger of ["A", "B", "C", "D"]) {
      const name = `L_finger_${finger}_B`;
      const bent = armed.model.getObjectByName(name)!;
      const relaxed = empty.model.getObjectByName(name)!;
      expect(bent.quaternion.angleTo(relaxed.quaternion)).withContext(finger).toBeGreaterThan(0.5);
    }
  });
});
