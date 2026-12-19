import * as THREE from "three";
import { readFileSync } from "node:fs";
import { buildCharacterRig, gaitForClass, poseCharacterRig } from "../src/app/d2survivors/character-animation";

const skeleton = JSON.parse(readFileSync("tools/_tmp_barb_skeleton.json", "utf8"));
const points: number[][] = JSON.parse(readFileSync("tools/_tmp_axe_points.json", "utf8"));

function buildModel(): THREE.Group {
  const nodes: any[] = skeleton.nodes;
  const built: THREE.Object3D[] = new Array(nodes.length);
  const make = (index: number): THREE.Object3D => {
    if (built[index]) return built[index];
    const info = nodes[index];
    const object = info.joint ? new THREE.Bone() : new THREE.Group();
    object.name = info.name;
    if (info.matrix) {
      const m = new THREE.Matrix4().fromArray(info.matrix);
      m.decompose(object.position, object.quaternion, object.scale);
    } else {
      if (info.translation) object.position.fromArray(info.translation);
      if (info.rotation) object.quaternion.fromArray(info.rotation);
      if (info.scale) object.scale.fromArray(info.scale);
    }
    built[index] = object;
    for (const child of info.children ?? []) object.add(make(child));
    return object;
  };
  const model = new THREE.Group();
  model.name = "BarbarianModel";
  for (const root of skeleton.roots) model.add(make(root));
  return model;
}

function v(vec: THREE.Vector3): string {
  return `(${vec.x.toFixed(2)}, ${vec.y.toFixed(2)}, ${vec.z.toFixed(2)})`;
}

const mode = process.argv[2] ?? "default";
const model = buildModel();
const rig = buildCharacterRig(model, "barbarian");
console.log("bindHeight", rig.bindHeight.toFixed(5), "unitScale", rig.unitScale, "poseRoot", rig.poseRoot.name);
for (const hand of rig.hands) {
  console.log("HAND", hand.side, hand.bone.name, "bindPos", v(hand.bindPos), "handLength", hand.handLength?.toFixed(6),
    "gripAxis", hand.gripAxis ? v(hand.gripAxis) : "none", "palm", hand.palmNormal ? v(hand.palmNormal) : "none",
    "fingerDir", hand.fingerDir ? v(hand.fingerDir) : "none");
}
console.log("attach satellites", rig.satellites.filter((s) => /attach/.test(s.bone.name)).map((s) => `${s.bone.name}(bone=${s.bone instanceof THREE.Bone} parent=${s.bone.parent?.name}->${s.follow.bone.name})`).join(", "));
for (const name of ["R_weapon_attach", "L_weapon_attach", "shield_attach"]) {
  const o = model.getObjectByName(name);
  console.log("ATTACH", name, "exists", !!o, "type", o?.type, "isBone", o instanceof THREE.Bone, "parent", o?.parent?.name);
}

// Build a hand axe mesh the way attachHeldItemMesh does.
const scene = new THREE.Group();
const geometry = new THREE.BufferGeometry();
const positions = new Float32Array(points.length * 3);
points.forEach((p, i) => positions.set(p, i * 3));
geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
geometry.computeBoundingBox();
scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
const authoredBox = new THREE.Box3().setFromObject(scene);
const authored = authoredBox.getSize(new THREE.Vector3());
console.log("axe authored size", v(authored));
if (authored.z > authored.x * 1.4) scene.rotation.y = Math.PI / 2;
const yLong = authored.y > Math.max(authored.x, authored.z) * 1.4;
if (yLong && authoredBox.getCenter(new THREE.Vector3()).y < 0) scene.rotateX(Math.PI);
scene.updateMatrixWorld(true);
const bounds = new THREE.Box3().setFromObject(scene);
const center = bounds.getCenter(new THREE.Vector3());
scene.position.x -= center.x;
scene.position.z -= center.z;
console.log("mount rotation", scene.rotation.x, scene.rotation.y, "center pre", v(center), "pos", v(scene.position));

const visuals: { side: number; attachName: string; visual: THREE.Group; scene: THREE.Group }[] = [];
for (const [side, attachName, kind] of [[-1, "R_weapon_attach", "weapon"], [1, "L_weapon_attach", "offhand"]] as const) {
  const attach = model.getObjectByName(attachName)!;
  const visual = new THREE.Group();
  visual.name = `equipped_${kind}_axe`;
  visual.userData["d2sHeldItem"] = { kind, name: "Hand Axe", celHeight: 1.159093 };
  const copy = scene.clone(true);
  visual.add(copy);
  attach.add(visual);
  visuals.push({ side, attachName, visual, scene: copy });
}

const stateName = process.argv[3] ?? "idle";
const state = stateName === "walk"
  ? { time: 0.4, walkPhase: 1.1, walk: 1, attackTime: Number.POSITIVE_INFINITY, attackSide: -1 as const, gait: gaitForClass("barbarian") }
  : stateName === "smash"
    ? { time: 0, walkPhase: 0, walk: 0, attackStyle: "maceSmash" as const, attackTime: 0.2, attackSide: -1 as const, gait: gaitForClass("barbarian") }
    : { time: 0, walkPhase: 0, walk: 0, attackTime: Number.POSITIVE_INFINITY, attackSide: -1 as const, gait: gaitForClass("barbarian") };
poseCharacterRig(rig, state);
model.updateMatrixWorld(true);

const S = 88 / rig.bindHeight;
const vs = (vec: THREE.Vector3): string => v(vec.clone().multiplyScalar(S));
for (const { side, attachName, visual, scene: vscene } of visuals) {
  const hand = rig.hands.find((h) => h.side === side);
  const wristBone = side < 0 ? model.getObjectByName("R_Wrist") : model.getObjectByName("L_Wrist");
  const wrist = wristBone!.getWorldPosition(new THREE.Vector3());
  const attach = model.getObjectByName(attachName)!;
  const attachPos = attach.getWorldPosition(new THREE.Vector3());
  const origin = visual.getWorldPosition(new THREE.Vector3());
  const rootName = side < 0 ? "R" : "L";
  const rootCenter = new THREE.Vector3();
  let n = 0;
  for (const d of ["A", "B", "C", "D"]) {
    const root = model.getObjectByName(`${rootName}_finger_${d}_A`);
    if (root) { rootCenter.add(root.getWorldPosition(new THREE.Vector3())); n += 1; }
  }
  rootCenter.divideScalar(n || 1);
  const total = vscene.matrixWorld.clone().multiply(new THREE.Mesh(geometry).matrix);
  const worldPts = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(total));
  const box = new THREE.Box3();
  worldPts.forEach((p) => box.expandByPoint(p));
  const boxCenter = box.getCenter(new THREE.Vector3());
  const q = visual.getWorldQuaternion(new THREE.Quaternion());
  const up = new THREE.Vector3(0, 1, 0).transformDirection(vscene.matrixWorld).normalize();
  console.log(`\nSIDE ${side} ${attachName} [body 88 units]`);
  console.log(" wrist", vs(wrist), "attach", vs(attachPos), "visual origin", vs(origin), "fingerRootCenter", vs(rootCenter));
  console.log(" origin-wrist", vs(origin.clone().sub(wrist)), "dist", (origin.distanceTo(wrist) * S).toFixed(2),
    "attach-wrist", vs(attachPos.clone().sub(wrist)));
  console.log(" mesh box center", vs(boxCenter), "box min", vs(box.min), "max", vs(box.max));
  console.log(" blade axis", v(up), "visual scale", visual.scale.x.toExponential(3));
  console.log(" hex attachment matrix x", attach.matrixWorld.elements[12].toFixed(6), "origin parent", visual.parent?.name);
}
