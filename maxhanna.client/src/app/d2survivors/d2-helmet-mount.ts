import * as THREE from "three";
import type { D2HelmetVisual } from "./d2-helmet-visuals.generated";

/**
 * Seat offset from the head joint to the helmet's bounding-box centre. D2R
 * helmet meshes are authored Y-up/+Z-forward, but several class rigs (notably
 * Necromancer, Barbarian, Sorceress and Assassin) bind the head with a
 * quarter-turn so the bone's local Y points forward. Expressing the seat in
 * that bind basis keeps the lift vertical on those rigs.
 *
 * ``seatScale`` is the helmet's own head fit (see ``helmetSeatScale``).  Every
 * lift is authored against a reference head bone (the paladin's 3182 at a
 * 72-unit body), but the rigs bind the head anywhere from ~3100 to ~4200, so a
 * bare head-local lift moved the same hat by a different world distance on each
 * class: the great helm rode ~30% high on the sorceress and sat right on the
 * druid.  Scaling the lift with the helmet's fit keeps that seat on every head.
 */
export function helmetSeatOffset(
  visual: Pick<D2HelmetVisual, "lift" | "hair">,
  headBindQuat: THREE.Quaternion,
  seatScale = 1,
  forward = 0,
): THREE.Vector3 {
  const hairForward = visual.hair === "none" ? 0 : 0.0003;
  return new THREE.Vector3(0, visual.lift * seatScale, (hairForward + forward) * seatScale)
    .applyQuaternion(headBindQuat.clone().invert());
}

/**
 * How much bigger or smaller this class's head makes the helmet than the
 * reference head every ``lift`` in the table was authored against.  The mount
 * already scales the mesh by the same factor, so applying it to the seat keeps
 * the rim on the skull instead of leaving it riding above the crown.
 */
export function helmetSeatScale(headFit: number, classScale: number): number {
  return headFit * classScale;
}

/** Head bone world scale of the paladin rig at the 72-unit hero height. */
const REFERENCE_HEAD_SCALE = 3182;

/**
 * Where each class's skull actually is, in head-local units relative to its head
 * bone: the skull's top and its height, measured from the vertices bound to that
 * rig's head joint at the 72-unit hero height.
 *
 * The head bone sits two thirds to three quarters of a skull below its top, and
 * that fraction differs per rig, so one authored lift cannot seat a band the
 * same way on every class — on the assassin's skull the shared lift left the
 * circlet on the crown, on the necromancer's it cut across the eyes.
 */
export const D2_SKULL_SEAT: Record<string, { top: number; height: number }> = {
  amazon: { top: 0.0023423, height: 0.0031250 },
  assassin: { top: 0.0020703, height: 0.0024413 },
  barbarian: { top: 0.0018841, height: 0.0028986 },
  druid: { top: 0.0023841, height: 0.0029027 },
  necromancer: { top: 0.0020340, height: 0.0030439 },
  paladin: { top: 0.0022212, height: 0.0028402 },
  sorceress: { top: 0.0017843, height: 0.0023846 },
};

/**
 * The lift that puts a piece's rim `brow` of the skull's height below the skull's
 * top on this class, in the same head-local units the table's lifts are written
 * in (the seat multiplies it back up by the seat scale).
 *
 * ``rimLocal`` is the piece's rim — its bounding box bottom, or its band for a
 * thin piece — already scaled into head-local units. ``fallbackLift`` stands in
 * for a class with no measured skull.
 */
export function browSeatLift(
  classId: string,
  brow: number,
  rimLocal: number,
  seatScale: number,
  fallbackLift: number,
): number {
  const skull = D2_SKULL_SEAT[classId];
  if (!skull || !(seatScale > 0)) return fallbackLift;
  return (skull.top - brow * skull.height - rimLocal) / seatScale;
}

/** A piece's brow on this class: its per-class override, else the shared `brow`. */
export function helmetBrowForClass(
  visual: Pick<D2HelmetVisual, "brow" | "classBrow">,
  classId: string,
): number | undefined {
  return visual.classBrow?.[classId] ?? visual.brow;
}

/** A piece's extra size multiplier on this class; 1 when it has no override. */
export function helmetClassSize(
  visual: Pick<D2HelmetVisual, "classSize">,
  classId: string,
): number {
  return visual.classSize?.[classId] ?? 1;
}

/** A piece's forward (+) or backward (-) shift on this class; 0 when it has no override. */
export function helmetForwardForClass(
  visual: Pick<D2HelmetVisual, "classForward">,
  classId: string,
): number {
  return visual.classForward?.[classId] ?? 0;
}

/**
 * Scale a helmet mesh to the head it sits on.
 *
 * Both arguments must be measured at the same scale: a body height in world
 * units against a head bone in world units.  Mixing a model-local height with a
 * world head scale takes the whole model's scale into the ratio, which is how
 * the previews ended up with helmets a few thousand times too large or small.
 * The ratio itself is scale free, so an arena-scaled hero and a menu portrait
 * of the same class get the same helmet.
 */
export function helmetHeadFit(bodyHeightWorld: number, headWorldScale: number): number {
  if (!(bodyHeightWorld > 0) || !(headWorldScale > 0)) return 1;
  return (REFERENCE_HEAD_SCALE * (bodyHeightWorld / 72)) / headWorldScale;
}

export { REFERENCE_HEAD_SCALE };

/**
 * Head-bone-local rotation for the helmet group: cancel the head's bind basis
 * so the authored Y-up mesh stands upright in the model, then apply any
 * per-piece source-axis correction.
 */
export function helmetMountQuaternion(
  headBindQuat: THREE.Quaternion,
  visualRotation: readonly [number, number, number] = [0, 0, 0],
): THREE.Quaternion {
  const [x, y, z] = visualRotation;
  return headBindQuat.clone().invert()
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
}
