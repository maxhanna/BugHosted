import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import {
  AREA_EDGE_CLEARANCE,
  CAMPAIGN_COLLISION_PROBES,
  CAMPAIGN_NO_DOOR_LEGS,
  D2SurvivorsComponent,
} from "./d2survivors.component";
import { D2_WORLDS_BY_AREA } from "./d2-worlds.generated";
import { campaignInteractLinks, campaignWalkOn } from "./d2-campaign-traversal";

/**
 * The walkthrough the game itself does, on the maps the game itself ships.
 *
 * Every other suite checks the shape of the graph. This one loads Act I's real
 * collision masks, lays each seam with the component's own placement code, and
 * then walks the hero's body across it — from where he stands in an area, out
 * through the cut gate, and on the far side from that gate to the way out of
 * the next area. A rim he cannot reach, a gate cut into a wall, a seam laid on
 * the wrong edge: all of them leave him standing at the mouth with nowhere to
 * go, and this suite says so by name.
 */

interface WalkAssets {
  layout: {
    walkable: { x: number; y: number; halfWidth: number; halfHeight: number };
    spawn: { x: number; y: number };
    cellOrigin?: { x: number; y: number };
    ways?: Array<{ x: number; y: number; area: string }>;
    instances: unknown[];
  };
  collision: { width: number; height: number; blocked: Uint8Array };
}

/** How far the harness moves the hero in one step, in map pixels. */
const WALK_STEP = 8;
/** The asset roots the app and the test runner each serve maps from. */
const ASSET_ROOTS = ["assets/", "/assets/", "base/assets/", "/base/assets/"];

interface WalkResult {
  area: string;
  next: string;
  mouth: { x: number; y: number };
  inner: { x: number; y: number };
  out: { reached: boolean; steps: number; route: { x: number; y: number }[]; standing: boolean; clear: boolean };
  through: { reached: boolean; steps: number; clear: boolean };
  doors: { area: string; clear: boolean; reachable: boolean }[];
  mask: { width: number; height: number };
  spawn: { x: number; y: number };
  walkable: { x: number; y: number; halfWidth: number; halfHeight: number };
  endedAt: { x: number; y: number };
  problems: string[];
  seam?: {
    deck: { start: { x: number; y: number }; end: { x: number; y: number }; direction: { x: number; y: number } } | null;
    entry: { x: number; y: number } | null;
    rim: ({ x: number; y: number } | null)[];
    gateShare?: number;
    gateOnFloor?: boolean;
  } | null;
}

const walks: WalkResult[] = [];

function areaIndexFor(component: any, name: string): number {
  return (component.currentActDetails.areas ?? []).findIndex((area: any) => area.name === name);
}

function absolute(relative: string, root: string): string {
  return `${root}${relative.replace(/^assets\//, "")}`;
}

async function fetchJson(relative: string): Promise<unknown> {
  let failure = "";
  for (const root of ASSET_ROOTS) {
    try {
      const response = await fetch(absolute(relative, root));
      if (!response.ok) {
        failure = `HTTP ${response.status}`;
        continue;
      }
      return await response.json();
    } catch (error) {
      failure = String(error);
    }
  }
  throw new Error(`Could not read ${relative} from any asset root (${failure})`);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

async function loadImageFromRoots(relative: string): Promise<HTMLImageElement> {
  let failure = "";
  for (const root of ASSET_ROOTS) {
    try {
      return await loadImage(absolute(relative, root));
    } catch (error) {
      failure = String(error);
    }
  }
  throw new Error(`Could not load ${relative} from any asset root (${failure})`);
}

/** The map's own collision mask, in the packed form the game ships it. */
async function loadPackedCollision(relative: string): Promise<{ width: number; height: number; blocked: Uint8Array }> {
  let failure = "";
  for (const root of ASSET_ROOTS) {
    try {
      const response = await fetch(absolute(relative, root));
      if (!response.ok) {
        failure = `HTTP ${response.status}`;
        continue;
      }
      const bytes = await response.arrayBuffer();
      const header = new DataView(bytes);
      const width = header.getUint32(0, true);
      const height = header.getUint32(4, true);
      const stream = new Blob([bytes.slice(8)]).stream();
      const inflated = await new Response(stream.pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
      const packed = new Uint8Array(inflated);
      const blocked = new Uint8Array(width * height);
      for (let index = 0; index < blocked.length; index += 1) {
        blocked[index] = (packed[index >> 3] & (1 << (index & 7))) !== 0 ? 1 : 0;
      }
      return { width, height, blocked };
    } catch (error) {
      failure = String(error);
    }
  }
  throw new Error(`Could not read ${relative} from any asset root (${failure})`);
}

/** The area's own map, read the way the component reads it: red over 127 is wall. */
async function loadAssets(entry: { slug: string; area: string; layout: string; collision: string }): Promise<WalkAssets> {
  const layout = await fetchJson(entry.layout) as WalkAssets["layout"];
  if (!layout?.walkable || !layout?.spawn) throw new Error(`${entry.area} has no floor to walk on`);
  if (entry.collision.split("?")[0].endsWith(".bin")) {
    return { layout, collision: await loadPackedCollision(entry.collision) };
  }
  const image = await loadImageFromRoots(entry.collision);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error(`${entry.area} has no 2d context to read its mask with`);
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const blocked = new Uint8Array(canvas.width * canvas.height);
  for (let index = 0; index < blocked.length; index += 1) {
    blocked[index] = pixels[index * 4] > 127 ? 1 : 0;
  }
  const collision = { width: canvas.width, height: canvas.height, blocked };
  // The full-size mask is a lot of pixels; the readback and the image both go.
  canvas.width = 0;
  canvas.height = 0;
  image.src = "";
  return { layout, collision };
}

/**
 * The hero's own step: the game's cleared seam ground, or his body clear of the
 * map's timber at the stride the movement caller carries him at.
 */
function floorAt(assets: WalkAssets, x: number, y: number): boolean {
  const mask = assets.collision;
  for (const [offsetX, offsetY] of CAMPAIGN_COLLISION_PROBES) {
    const probeX = Math.round(x + offsetX * AREA_EDGE_CLEARANCE);
    const probeY = Math.round(y + offsetY * AREA_EDGE_CLEARANCE);
    if (probeX < 0 || probeY < 0 || probeX >= mask.width || probeY >= mask.height) return false;
    if (mask.blocked[probeY * mask.width + probeX] === 1) return false;
  }
  return true;
}

/**
 * The hero's own step: cleared seam ground, or his body clear of the map's
 * timber at the stride the movement caller carries him at.
 */
function standable(coop: any, assets: WalkAssets, x: number, y: number): boolean {
  return coop.campaignSeamCorridorAt(x, y) || floorAt(assets, x, y);
}

/**
 * Walks the hero from one place in a map to another, a body's step at a time,
 * over the map's real mask. Returns whether he got there, how far he walked,
 * and the route he took so the crossing can be drawn.
 */
function walk(
  coop: any,
  assets: WalkAssets,
  start: { x: number; y: number },
  goal: { x: number; y: number },
): { reached: boolean; steps: number; route: { x: number; y: number }[]; clear: boolean; standing: boolean } {
  const mask = assets.collision;
  const columns = Math.floor(mask.width / WALK_STEP);
  const rows = Math.floor(mask.height / WALK_STEP);
  const seen = new Uint8Array(columns * rows);
  const depth = new Int32Array(columns * rows).fill(-1);
  const queue = new Int32Array(columns * rows);
  let head = 0;
  let tail = 0;
  const at = (column: number, row: number): number => row * columns + column;
  const open = (column: number, row: number): boolean => standable(
    coop, assets, (column + 0.5) * WALK_STEP, (row + 0.5) * WALK_STEP,
  );
  const startColumn = Math.min(columns - 1, Math.max(0, Math.floor(start.x / WALK_STEP)));
  const startRow = Math.min(rows - 1, Math.max(0, Math.floor(start.y / WALK_STEP)));
  const goalColumn = Math.min(columns - 1, Math.max(0, Math.floor(goal.x / WALK_STEP)));
  const goalRow = Math.min(rows - 1, Math.max(0, Math.floor(goal.y / WALK_STEP)));
  const near = (column: number, row: number): boolean => Math.abs(column - goalColumn) <= 2
    && Math.abs(row - goalRow) <= 2;
  const standing = open(startColumn, startRow);
  const clear = open(goalColumn, goalRow);
  if (standing) {
    seen[at(startColumn, startRow)] = 1;
    depth[at(startColumn, startRow)] = 0;
    queue[tail] = at(startColumn, startRow);
    tail += 1;
  }
  let found = standing && near(startColumn, startRow) ? at(startColumn, startRow) : -1;
  while (head < tail && found < 0) {
    const cell = queue[head];
    head += 1;
    const column = cell % columns;
    const row = (cell - column) / columns;
    for (const [stepX, stepY] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nextColumn = column + stepX;
      const nextRow = row + stepY;
      if (nextColumn < 0 || nextRow < 0 || nextColumn >= columns || nextRow >= rows) continue;
      const next = at(nextColumn, nextRow);
      if (seen[next]) continue;
      if (!open(nextColumn, nextRow)) continue;
      seen[next] = 1;
      depth[next] = depth[cell] + 1;
      queue[tail] = next;
      tail += 1;
      if (near(nextColumn, nextRow)) {
        found = next;
        break;
      }
    }
  }
  const route: { x: number; y: number }[] = [];
  if (found >= 0) {
    // The route is walked back from the mouth, so the picture shows the way he took.
    let cell = found;
    let guard = 0;
    while (cell >= 0 && guard < 100000) {
      const column = cell % columns;
      const row = (cell - column) / columns;
      if (guard % 24 === 0) route.push({ x: (column + 0.5) * WALK_STEP, y: (row + 0.5) * WALK_STEP });
      const parent = depth[cell] - 1;
      guard += 1;
      if (parent < 0) break;
      let nextCell = -1;
      for (const [stepX, stepY] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nextColumn = column + stepX;
        const nextRow = row + stepY;
        if (nextColumn < 0 || nextRow < 0 || nextColumn >= columns || nextRow >= rows) continue;
        if (depth[at(nextColumn, nextRow)] === parent) {
          nextCell = at(nextColumn, nextRow);
          break;
        }
      }
      if (nextCell < 0) break;
      cell = nextCell;
    }
    route.reverse();
  }
  return { reached: found >= 0, steps: found >= 0 ? depth[found] : -1, route, clear, standing };
}

describe("Act I can be walked, area to area", () => {

  let component: D2SurvivorsComponent;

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
    component = TestBed.createComponent(D2SurvivorsComponent).componentInstance;
    component.currentAct = 1;
  });

  afterAll(() => {
    // The report draws Act I from this: every seam, every route he walked.
    console.log(`ACT1_WALK_JSON:${JSON.stringify(walks)}`);
  });

  const chain = (): { from: string; to: string }[] => (component.currentActDetails.areas ?? [])
    .map((area) => ({ from: area.name, to: campaignWalkOn(area.name)?.to ?? "" }))
    .filter((leg) => leg.to.length > 0);

  it("leaves the town over its west road, not a bridge deck", () => {
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const deck = (component as any).campaignBridgeFor(town, {
      layout: { walkable: { x: 3880, y: 1896, halfWidth: 3880, halfHeight: 1960 } },
    });

    // The camp has no river and no crossing: its way out is the road through its
    // west wall, so the seam falls back to the town's own rim.
    expect(deck).withContext("the camp has no bridge deck").toBeNull();
  });

  it("uses the Rogue Encampment's baked waypoint instead of painting a duplicate", () => {
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    component.runActive = true;
    const coop = component as any;
    spyOn(coop, "drawGroundShadow");
    const drawImage = jasmine.createSpy("drawImage");
    const waypointImage = spyOn(coop, "waypointImage").and.callFake(
      (src: string) => ({ src, complete: true, naturalWidth: 640, naturalHeight: 400 }) as any,
    );
    const context = {
      save: () => undefined,
      restore: () => undefined,
      drawImage,
      imageSmoothingEnabled: false,
    } as any;

    // The town paints its own pad under the stone, so no second pad is laid.
    coop.drawWaypointBase(context, { x: 100, y: 80 });
    expect(waypointImage).not.toHaveBeenCalled();
    expect(drawImage).not.toHaveBeenCalled();

    // Its blue flames still stand on that painted pad, always lit. The town's
    // own stone is loaded beside them, to size them to the pad it paints.
    coop.drawWaypoint(context, { x: 100, y: 80 });
    expect(waypointImage.calls.allArgs().map((args) => args[0]).join(" ")).toContain("-lit.png");
    expect(drawImage).toHaveBeenCalledTimes(1);
  });

  it("walks each area's own seam, both ways, on its real map", async () => {
    const coop = component as any;
    const legs = chain();
    expect(legs.length).withContext("Act I's walk chain").toBeGreaterThan(6);
    const problems: string[] = [];
    for (const leg of legs) {
      const from = D2_WORLDS_BY_AREA[leg.from];
      const to = D2_WORLDS_BY_AREA[leg.to];
      expect(from).withContext(`${leg.from} has a map`).toBeTruthy();
      expect(to).withContext(`${leg.to} has a map`).toBeTruthy();
      const assetsFrom = await loadAssets(from);
      const assetsTo = await loadAssets(to);
      coop.campaignWorlds.clear();
      coop.campaignWorldOffsets.clear();
      coop.campaignSeamGates.clear();
      coop.campaignDoorPoints.clear();
      coop.campaignDoorShares.clear();
      coop.campaignReachableFloors.clear();
      coop.campaignSeamCorridors.clear();
      component.currentAreaIndex = areaIndexFor(component, leg.from);
      expect(component.currentArea.name).withContext(leg.from).toBe(leg.from);
      coop.runActive = true;
      coop.campaignVictory = false;
      coop.actTransitionReady = false;
      coop.campaignWorlds.set(from.slug, { ground: new Image(), collision: assetsFrom.collision, layout: assetsFrom.layout });
      coop.campaignWorlds.set(to.slug, { ground: new Image(), collision: assetsTo.collision, layout: assetsTo.layout });
      coop.placeCampaignSeams();

      const gateFrom = coop.campaignSeamGates.get(from.slug);
      const gateTo = coop.campaignSeamGates.get(to.slug);
      const result: WalkResult = {
        area: leg.from,
        next: leg.to,
        mouth: gateFrom?.mouth ?? { x: 0, y: 0 },
        inner: gateTo?.inner ?? { x: 0, y: 0 },
        out: { reached: false, steps: -1, route: [], standing: false, clear: false },
        through: { reached: false, steps: -1, clear: false },
        doors: [],
        mask: { width: assetsFrom.collision.width, height: assetsFrom.collision.height },
        spawn: assetsFrom.layout.spawn,
        walkable: assetsFrom.layout.walkable,
        endedAt: { x: 0, y: 0 },
        problems: [],
        seam: null,
      };
      if (!gateFrom) result.problems.push(`${leg.from}: no gate cut where the hero leaves`);
      if (!gateTo) result.problems.push(`${leg.to}: no gate cut where the hero arrives`);
      if (!coop.campaignWorldOffsets.has(to.slug)) result.problems.push(`${leg.to}: the far map was never laid beside it`);
      // He walks out of where he stands, through the cut gate, onto the seam.
      result.out = walk(coop, assetsFrom, assetsFrom.layout.spawn, result.mouth);
      result.endedAt = result.out.route.length ? result.out.route[result.out.route.length - 1] : result.mouth;
      if (!result.out.standing) result.problems.push(`${leg.from}: he cannot even stand where he arrives`);
      if (!result.out.reached) result.problems.push(`${leg.from}: the way out cannot be walked to`);
      // And on the far map, from the gate he arrives at to the way on of that
      // area. Standing in it, the game cuts that area's own way on too; the
      // map past it is stood in as open ground, because this leg is about the
      // seam he arrived by, not about the one after it.
      component.currentAreaIndex = areaIndexFor(component, leg.to);
      const onward = campaignWalkOn(leg.to);
      const onwardEntry = onward ? D2_WORLDS_BY_AREA[onward.to] : undefined;
      if (onwardEntry) {
        const onwardLayout = await fetchJson(onwardEntry.layout) as WalkAssets["layout"]
          & { imageWidth?: number; imageHeight?: number };
        const onwardWidth = onwardLayout.imageWidth ?? 1;
        const onwardHeight = onwardLayout.imageHeight ?? 1;
        coop.campaignWorlds.set(onwardEntry.slug, {
          ground: new Image(),
          layout: onwardLayout,
          collision: { width: onwardWidth, height: onwardHeight, blocked: new Uint8Array(onwardWidth * onwardHeight) },
        });
        coop.placeCampaignSeams();
      }
      // The way on of the area he has just walked into is the lane it cuts out
      // of itself, which is where he would step out of it in turn.
      const onwardGate = coop.campaignSeamGates.get(to.slug) as { mouth: { x: number; y: number } } | undefined;
      const wayOn = (onwardGate?.mouth ?? coop.campaignAreaDoorPoint()) as { x: number; y: number } | null;
      if (!wayOn) {
        result.problems.push(`${leg.to}: no way on found in the map`);
      } else {
        if (Math.hypot(wayOn.x - assetsTo.layout.spawn.x, wayOn.y - assetsTo.layout.spawn.y) < WALK_STEP * 2) {
          result.problems.push(`${leg.to}: the way on stands where he arrives, so nothing is walked`);
        }
        const through = walk(coop, assetsTo, result.inner, wayOn);
        result.through = { reached: through.reached, steps: through.steps, clear: through.clear };
        if (!through.reached) result.problems.push(`${leg.to}: the way on cannot be walked to from the gate he arrives at`);
        result.through.clear = result.through.clear && through.clear;
      }
      // The join in one frame: the far map's floor and rim as this map's
      // picture shows them, so the picture can be drawn where it is made.
      const farInThis = (x: number, y: number): { x: number; y: number } | null => {
        const world = coop.campaignImagePointToWorldFor(to, x, y);
        return world ? coop.campaignWorldPointToImageFor(from, world.x, world.y) : null;
      };
      const deck = coop.campaignBridgeFor(from, coop.campaignWorlds.get(from.slug));
      const farWalkable = assetsTo.layout.walkable;
      result.seam = {
        deck: deck ?? null,
        entry: farInThis(result.inner.x, result.inner.y),
        rim: [
          { x: farWalkable.x + farWalkable.halfWidth * 0.995, y: farWalkable.y },
          { x: farWalkable.x, y: farWalkable.y - farWalkable.halfHeight * 0.995 },
          { x: farWalkable.x - farWalkable.halfWidth * 0.995, y: farWalkable.y },
          { x: farWalkable.x, y: farWalkable.y + farWalkable.halfHeight * 0.995 },
        ].map((point) => farInThis(point.x, point.y)),
      };
      // The join's gate must open on the far map's own floor, in that map's
      // frame: a lane cut into the timber around its rim is a wall to stand
      // in, not a way in, and the deck's end would land in the trees.
      const farGate = coop.campaignSeamGates.get(to.slug) as { inner: { x: number; y: number } } | undefined;
      if (result.seam.deck && farGate) {
        const walkable = assetsTo.layout.walkable;
        const share = Math.abs(farGate.inner.x - walkable.x) / walkable.halfWidth
          + Math.abs(farGate.inner.y - walkable.y) / walkable.halfHeight;
        result.seam.gateShare = share;
        result.seam.gateOnFloor = floorAt(assetsTo, farGate.inner.x, farGate.inner.y);
        if (!result.seam.gateOnFloor || share > 0.95) {
          result.problems.push(`${leg.to}: the gate he arrives by opens in the rim's timber, not on its floor`);
        }
      }
      walks.push(result);
      problems.push(...result.problems);
      // Release the two masks before the next pair takes two more.
      coop.campaignWorlds.clear();
      coop.campaignWorldOffsets.clear();
      coop.campaignSeamGates.clear();
      assetsFrom.collision.blocked = new Uint8Array(0);
      assetsTo.collision.blocked = new Uint8Array(0);
    }
    expect(problems).toEqual([]);
  }, 240000);

  it("joins the Inner Cloister and Cathedral door to door, with its seam at the stair", async () => {
    const coop = component as any;
    const cloister = D2_WORLDS_BY_AREA["Inner Cloister"];
    const cathedral = D2_WORLDS_BY_AREA["Cathedral"];
    const cloisterAssets = await loadAssets(cloister);
    const cathedralAssets = await loadAssets(cathedral);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Cathedral");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(cloister.slug, { ground: new Image(), collision: cloisterAssets.collision, layout: cloisterAssets.layout });
    coop.campaignWorlds.set(cathedral.slug, { ground: new Image(), collision: cathedralAssets.collision, layout: cathedralAssets.layout });
    coop.placeCampaignSeams();
    const cathedralShift = coop.campaignWorldOffset(cathedral.slug) ?? { x: 0, y: 0 };
    const cloisterShift = coop.campaignWorldOffset(cloister.slug);
    expect(cloisterShift).withContext("the Inner Cloister is laid").toBeTruthy();
    const cloisterDoor = cloisterAssets.layout.ways!
      .find((way: { area: string }) => way.area === "Cathedral")!;
    const cathedralDoor = cathedralAssets.layout.ways!
      .find((way: { area: string }) => way.area === "Inner Cloister")!;
    const cloisterDoorWorld = coop.campaignImagePointToWorldFor(cloister, cloisterDoor.x, cloisterDoor.y);
    const cathedralDoorWorld = coop.campaignImagePointToWorldFor(cathedral, cathedralDoor.x, cathedralDoor.y);
    expect(cathedralShift).toBeTruthy();
    expect(cloisterDoorWorld.x)
      .withContext("the two doorways meet on the same ground")
      .toBeCloseTo(cathedralDoorWorld.x, 3);
    expect(cloisterDoorWorld.y)
      .withContext("the two doorways meet on the same ground")
      .toBeCloseTo(cathedralDoorWorld.y, 3);
    // The crossing stays on the Cathedral's own stair, and the middle of the
    // nave is no longer treated as part of the Inner Cloister seam ramp.
    const gate = coop.campaignSeamGates.get(cathedral.slug);
    expect(gate).withContext("the Cathedral stair gate is cut").toBeTruthy();
    expect(gate.mouth.x).toBeCloseTo(2080, 0);
    expect(gate.mouth.y).toBeCloseTo(2216, 0);
    const heroPosition = spyOn(coop, "playerWorldPosition").and.returnValue(
      coop.campaignImagePointToWorldFor(cathedral, cathedralAssets.layout.walkable.x, cathedralAssets.layout.walkable.y));
    expect(coop.campaignSeamLegNearRamp()).toBeUndefined();
    expect(coop.campaignSeamCrossedByWorldStep(
      coop.campaignImagePointToWorldFor(cathedral, gate.mouth.x + 60, gate.mouth.y - 110),
      coop.campaignImagePointToWorldFor(cathedral, gate.mouth.x - 60, gate.mouth.y + 110),
    )).toBe(coop.campaignSeamPairKey(cathedral.slug, cloister.slug));
    // A co-op player in the Cathedral by its door is visible from the
    // Inner Cloister side of the same doorway.
    component.currentAreaIndex = areaIndexFor(component, "Inner Cloister");
    coop.coopZone = "A1:Inner Cloister";
    const centre = coop.coopMapCentre();
    heroPosition.and.returnValue(cloisterDoorWorld);
    const neighbour = {
      zone: "A1:Cathedral",
      worldX: cloisterDoorWorld.x - centre.x,
      worldY: cloisterDoorWorld.y - centre.y,
    };
    expect(coop.coopHeroInMyArea(neighbour))
      .withContext("the Cathedral player by the door is seen from the Inner Cloister")
      .toBeTrue();
    // Laying the same seam from the Inner Cloister side puts the doors on the
    // same ground too.
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Inner Cloister");
    coop.placeCampaignSeams();
    const laidCloisterDoor = coop.campaignImagePointToWorldFor(cloister, cloisterDoor.x, cloisterDoor.y);
    const laidCathedralDoor = coop.campaignImagePointToWorldFor(cathedral, cathedralDoor.x, cathedralDoor.y);
    expect(coop.campaignWorldOffset(cathedral.slug)).withContext("the Cathedral is laid").toBeTruthy();
    expect(laidCloisterDoor.x)
      .withContext("the two doorways meet from the cloister side too")
      .toBeCloseTo(laidCathedralDoor.x, 3);
    expect(laidCloisterDoor.y)
      .withContext("the two doorways meet from the cloister side too")
      .toBeCloseTo(laidCathedralDoor.y, 3);
    cloisterAssets.collision.blocked = new Uint8Array(0);
    cathedralAssets.collision.blocked = new Uint8Array(0);
  });
  it("clears trees and walls off the Dark Wood and Black Marsh ramp and only opens the narrow ramp", async () => {
    const coop = component as any;
    const dark = D2_WORLDS_BY_AREA["Dark Wood"];
    const marsh = D2_WORLDS_BY_AREA["Black Marsh"];
    const darkAssets = await loadAssets(dark);
    const marshAssets = await loadAssets(marsh);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Dark Wood");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    component.arenaW = 14000;
    component.arenaH = 8000;
    coop.arenaRef = { nativeElement: { width: 14000, height: 8000 } };
    coop.projectionDpr = 1;
    spyOn(coop, "campaignWorldGeometry").and.returnValue({
      scale: 1, width: 12800, height: 6656, left: 0, top: 0,
    });
    spyOn(coop, "campaignWallOverOtherFloor").and.returnValue(false);
    const walls = { complete: true, naturalWidth: 1024, naturalHeight: 4397 } as HTMLImageElement;
    coop.campaignWorlds.set(dark.slug, {
      ground: new Image(), walls, collision: darkAssets.collision, layout: darkAssets.layout,
    });
    coop.campaignWorlds.set(marsh.slug, {
      ground: new Image(), walls, collision: marshAssets.collision, layout: marshAssets.layout,
    });
    coop.placeCampaignSeams(false);
    const pair = coop.campaignSeamPairKey(dark.slug, marsh.slug);
    for (const [entry, assets] of [[dark, darkAssets], [marsh, marshAssets]] as const) {
      component.currentAreaIndex = areaIndexFor(component, entry.area);
      const run = (coop.campaignSeamCorridors.get(entry.slug) ?? [])
        .find((candidate: any) => candidate.pair === pair);
      expect(run).withContext(`${entry.area} has its ramp`).toBeTruthy();
      const { corridor } = run;
      expect(coop.corridorClearHalfWidth(corridor))
        .withContext(`${entry.area} opens only the ramp width`).toBe(corridor.halfWidth);
      const spanX = corridor.bx - corridor.ax;
      const spanY = corridor.by - corridor.ay;
      const length = Math.hypot(spanX, spanY);
      const alongX = spanX / length;
      const alongY = spanY / length;
      const sideX = -alongY;
      const sideY = alongX;
      const middleX = corridor.ax + spanX * 0.5;
      const middleY = corridor.ay + spanY * 0.5;
      // The wall and foliage beside the ramp stay close and stay solid.
      for (const side of [-260, 260]) {
        const footX = middleX + sideX * side;
        const footY = middleY + sideY * side;
        expect(coop.campaignSeamCorridorAt(footX, footY))
          .withContext(`${entry.area} keeps the ground ${side} to the side of the ramp closed`)
          .toBeFalse();
        expect(coop.campaignWallOverlapsSeamRamp(entry.slug, {
          x: footX - 16, y: footY - 16, w: 32, h: 32,
        }, true)).withContext(`${entry.area} keeps the wall ${side} to the side of the ramp`)
          .toBeFalse();
      }
      // Trees and rock walls that touch the ramp are hidden whole, so nothing
      // hangs over the walkable lane and the seam reads clearly.
      const laneWalls = (assets.layout.instances as any[]).filter((instance) => {
        const dx = instance.x + instance.w / 2 - corridor.ax;
        const dy = instance.y + instance.h - corridor.ay;
        const along = dx * alongX + dy * alongY;
        const side = Math.abs(dx * sideX + dy * sideY);
        return along >= -80 && along <= length + 80 && side <= 120;
      });
      expect(laneWalls.length).withContext(`${entry.area} had trees or rock walls on the ramp lane`).toBeGreaterThan(0);
      const draws = coop.campaignWorldWallDraws(160) as any[];
      const clipped = draws.filter((draw) => draw.seamClipQuads?.length);
      expect(clipped.length).withContext(`${entry.area} clears ramp walls instead of clipping them`).toBe(0);
      for (const instance of laneWalls) {
        const draw = draws.find((candidate) => candidate.x === instance.x
          && candidate.y === instance.y && candidate.sx === instance.sx && candidate.sy === instance.sy);
        expect(draw).withContext(`${entry.area} clears the wall or tree at ${instance.x},${instance.y}`).toBeUndefined();
      }
    }
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
  });
  it("clears trees and walls off the Black Marsh and Tamoe Highland ramp mouth and sides", async () => {
    const coop = component as any;
    const marsh = D2_WORLDS_BY_AREA["Black Marsh"];
    const tamoe = D2_WORLDS_BY_AREA["Tamoe Highland"];
    const marshAssets = await loadAssets(marsh);
    const tamoeAssets = await loadAssets(tamoe);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Black Marsh");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    component.arenaW = 14000;
    component.arenaH = 8000;
    coop.arenaRef = { nativeElement: { width: 14000, height: 8000 } };
    coop.projectionDpr = 1;
    spyOn(coop, "campaignWorldGeometry").and.returnValue({
      scale: 1, width: 12800, height: 6656, left: 0, top: 0,
    });
    spyOn(coop, "campaignWallOverOtherFloor").and.returnValue(false);
    const walls = { complete: true, naturalWidth: 1024, naturalHeight: 4397 } as HTMLImageElement;
    coop.campaignWorlds.set(marsh.slug, {
      ground: new Image(), walls, collision: marshAssets.collision, layout: marshAssets.layout,
    });
    coop.campaignWorlds.set(tamoe.slug, {
      ground: new Image(), walls, collision: tamoeAssets.collision, layout: tamoeAssets.layout,
    });
    coop.placeCampaignSeams(false);
    const pair = coop.campaignSeamPairKey(marsh.slug, tamoe.slug);
    for (const [entry, assets] of [[marsh, marshAssets], [tamoe, tamoeAssets]] as const) {
      component.currentAreaIndex = areaIndexFor(component, entry.area);
      const run = (coop.campaignSeamCorridors.get(entry.slug) ?? [])
        .find((candidate: any) => candidate.pair === pair);
      expect(run).withContext(`${entry.area} has its ramp`).toBeTruthy();
      const corridor = run.corridor;
      expect(coop.corridorClearHalfWidth(corridor))
        .withContext(`${entry.area} opens only the walkable ramp width`).toBe(corridor.halfWidth);
      const spanX = corridor.bx - corridor.ax;
      const spanY = corridor.by - corridor.ay;
      const length = Math.hypot(spanX, spanY);
      const alongX = spanX / length;
      const alongY = spanY / length;
      const sideX = -alongY;
      const sideY = alongX;
      const draws = coop.campaignWorldWallDraws(160) as Array<{
        x: number; y: number; sx: number; sy: number;
      }>;
      const drawn = (instance: any): boolean => draws.some((draw) => draw.x === instance.x
        && draw.y === instance.y && draw.sx === instance.sx && draw.sy === instance.sy);
      // Trees at the ramp mouth and close beside the lane must all be gone.
      const mouthWalls = (assets.layout.instances as any[]).filter((instance) => {
        const dx = instance.x + instance.w / 2 - corridor.ax;
        const dy = instance.y + instance.h - corridor.ay;
        const along = dx * alongX + dy * alongY;
        const side = Math.abs(dx * sideX + dy * sideY);
        return along >= -150 && along <= length + 250 && side <= 240;
      });
      expect(mouthWalls.length).withContext(`${entry.area} had trees or walls at the ramp mouth`).toBeGreaterThan(0);
      for (const instance of mouthWalls) {
        expect(drawn(instance))
          .withContext(`${entry.area} clears the ramp tree or wall at ${instance.x},${instance.y}`).toBeFalse();
      }
      const rampWalls = (assets.layout.instances as any[])
        .filter((instance) => coop.campaignWallOverlapsSeamRamp(entry.slug, instance, true));
      expect(rampWalls.length).withContext(`${entry.area} had trees or walls on the ramp`).toBeGreaterThan(0);
      for (const instance of rampWalls) {
        expect(drawn(instance))
          .withContext(`${entry.area} clears the ramp wall at ${instance.x},${instance.y}`).toBeFalse();
      }
    }
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
  });
  it("hides the clashing old wall pieces behind the Monastery Gate's HD doorway but keeps the wall beside it", async () => {
    const coop = component as any;
    const gate = D2_WORLDS_BY_AREA["Monastery Gate"];
    const tamoe = D2_WORLDS_BY_AREA["Tamoe Highland"];
    const gateAssets = await loadAssets(gate);
    const tamoeAssets = await loadAssets(tamoe);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Monastery Gate");
    component.arenaW = 6800;
    component.arenaH = 3700;
    coop.projectionDpr = 1;
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(gate.slug, {
      ground: new Image(),
      walls: { complete: true, naturalWidth: 1024, naturalHeight: 4216 },
      collision: gateAssets.collision,
      layout: gateAssets.layout,
    });
    coop.campaignWorlds.set(tamoe.slug, {
      ground: new Image(),
      walls: { complete: true, naturalWidth: 1, naturalHeight: 1 },
      collision: tamoeAssets.collision,
      layout: tamoeAssets.layout,
    });
    spyOn(coop, "campaignWorldGeometry").and.returnValue({
      scale: 1, width: 6720, height: 3616, left: 0, top: 0,
    });
    coop.placeCampaignSeams(false);
    coop.arenaRef = { nativeElement: { width: 6800, height: 3700 } };
    const draws = coop.campaignWorldWallDraws(160) as Array<{
      x: number; y: number; dx: number; dy: number; sx: number; sy: number; w: number; h: number;
      gateArt?: boolean; gateDoor?: boolean;
    }>;
    const drawn = (x: number, y: number, sx: number, sy: number): boolean => draws.some((draw) =>
      draw.gateArt !== true && draw.x === x && draw.y === y && draw.sx === sx && draw.sy === sy);
    // The old gate arch, the tall post in the doorway and the wall bays the HD
    // facade covers are gone.
    expect(drawn(2352, 1624, 128, 1440)).withContext("the old gate arch is hidden").toBeFalse();
    expect(drawn(2464, 1600, 480, 0)).withContext("the old doorway post is hidden").toBeFalse();
    expect(drawn(2512, 1704, 640, 544)).withContext("the wall bay under the HD facade is hidden").toBeFalse();
    expect(drawn(2592, 1744, 768, 544)).withContext("the next bay under the HD facade is hidden").toBeFalse();
    // The wall on both sides stays.
    expect(drawn(2032, 1464, 896, 544)).withContext("the wall left of the gate stays").toBeTrue();
    expect(drawn(2832, 1864, 384, 544)).withContext("the wall right of the gate stays").toBeTrue();
    expect(drawn(2800, 1848, 0, 3776)).withContext("the wall top behind the gate stays").toBeTrue();
    const gates = draws.filter((draw) => draw.gateArt === true);
    expect(gates.length).withContext("two HD gateways, facade and ramp").toBe(2);
    expect(gates.every((draw) => draw.gateDoor === true)).toBeTrue();
    expect(gates.some((draw) => Math.abs(draw.dx - 2305) <= 2))
      .withContext("the ramp gateway stands at its own anchor").toBeTrue();
    coop.campaignWorlds.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignSeamGates.clear();
    coop.campaignWorldOffsets.clear();
  });
  it("clears the Outer Cloister's preset walls out of both walk ramps", async () => {
    const coop = component as any;
    const cloister = D2_WORLDS_BY_AREA["Outer Cloister"];
    const monastery = D2_WORLDS_BY_AREA["Monastery Gate"];
    const barracks = D2_WORLDS_BY_AREA["Barracks"];
    const cloisterAssets = await loadAssets(cloister);
    const monasteryAssets = await loadAssets(monastery);
    const barracksAssets = await loadAssets(barracks);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Outer Cloister");
    component.arenaW = 6800;
    component.arenaH = 3700;
    coop.projectionDpr = 1;
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(cloister.slug, {
      ground: new Image(),
      walls: { complete: true, naturalWidth: 1024, naturalHeight: 4216 },
      collision: cloisterAssets.collision,
      layout: cloisterAssets.layout,
    });
    const fakeWalls = { complete: true, naturalWidth: 1, naturalHeight: 1 };
    coop.campaignWorlds.set(monastery.slug, {
      ground: new Image(), walls: fakeWalls, collision: monasteryAssets.collision, layout: monasteryAssets.layout,
    });
    coop.campaignWorlds.set(barracks.slug, {
      ground: new Image(), walls: fakeWalls, collision: barracksAssets.collision, layout: barracksAssets.layout,
    });
    spyOn(coop, "campaignWorldGeometry").and.returnValue({
      scale: 1, width: 6720, height: 3616, left: 0, top: 0,
    });
    coop.placeCampaignSeams(false);
    coop.arenaRef = { nativeElement: { width: 6800, height: 3700 } };
    expect((coop.campaignSeamCorridors.get(cloister.slug) ?? []).length).toBe(2);
    const draws = coop.campaignWorldWallDraws(160) as Array<{
      x: number; y: number; sx: number; sy: number;
    }>;
    const drawn = (instance: any): boolean => draws.some((draw) =>
      draw.x === instance.x && draw.y === instance.y && draw.sx === instance.sx && draw.sy === instance.sy);
    const laneWalls = (cloisterAssets.layout.instances as any[]).filter((instance) =>
      coop.campaignWallOverlapsSeamRamp(cloister.slug, instance, true));
    expect(laneWalls.length).withContext("the cloister has walls on its ramp lanes").toBeGreaterThan(0);
    for (const instance of laneWalls) {
      expect(drawn(instance))
        .withContext(`the wall on the cloister ramp at ${instance.x},${instance.y} is hidden`).toBeFalse();
    }
    const gateLaneWalls = (monasteryAssets.layout.instances as any[]).filter((instance) =>
      coop.campaignWallOverlapsSeamRamp(monastery.slug, instance, true));
    expect(gateLaneWalls.length).withContext("the gate has walls on its cloister ramp lane").toBeGreaterThan(0);
    for (const instance of gateLaneWalls) {
      expect(drawn(instance))
        .withContext(`the wall on the gate ramp at ${instance.x},${instance.y} is hidden`).toBeFalse();
    }
    const gateWay = (monasteryAssets.layout as any).ways.find((way: any) => way.area === "Outer Cloister");
    const cloisterWay = (cloisterAssets.layout as any).ways.find((way: any) => way.area === "Monastery Gate");
    const dx = cloisterWay.x - gateWay.x;
    const dy = cloisterWay.y - gateWay.y;
    const clashingGateWalls = (monasteryAssets.layout.instances as any[]).filter((wall) => {
      const area = Math.max(1, wall.w * wall.h);
      return (cloisterAssets.layout.instances as any[]).some((other) => {
        const overlapW = Math.min(wall.x + dx + wall.w, other.x + other.w) - Math.max(wall.x + dx, other.x);
        const overlapH = Math.min(wall.y + dy + wall.h, other.y + other.h) - Math.max(wall.y + dy, other.y);
        return overlapW > 0 && overlapH > 0 && overlapW * overlapH >= area * 0.3;
      });
    });
    expect(clashingGateWalls.length).withContext("the gate has walls overlapping the cloister wing").toBeGreaterThan(0);
    for (const instance of clashingGateWalls) {
      expect(drawn(instance))
        .withContext(`the clashing gate wall at ${instance.x},${instance.y} is hidden`).toBeFalse();
    }
    expect((cloisterAssets.layout.instances as any[]).filter((instance) =>
      !laneWalls.includes(instance) && clashingGateWalls.some((wall) => {
        const overlapW = Math.min(wall.x + dx + wall.w, instance.x + instance.w) - Math.max(wall.x + dx, instance.x);
        const overlapH = Math.min(wall.y + dy + wall.h, instance.y + instance.h) - Math.max(wall.y + dy, instance.y);
        return overlapW > 0 && overlapH > 0;
      })).some((instance) => drawn(instance)))
      .withContext("the cloister wall at the seam still stands").toBeTrue();
    expect((cloisterAssets.layout.instances as any[]).some((instance) => drawn(instance)))
      .withContext("walls off the ramps stay drawn").toBeTrue();
    // The cloister also carries wall bays over the Barracks' west wall. Hide the
    // overlapping cloister pieces so the doorway shows one wall, not two.
    const cloisterBarracksWay = (cloisterAssets.layout as any).ways.find((way: any) => way.area === "Barracks");
    const barracksWay = (barracksAssets.layout as any).ways.find((way: any) => way.area === "Outer Cloister");
    const bdx = barracksWay.x - cloisterBarracksWay.x;
    const bdy = barracksWay.y - cloisterBarracksWay.y;
    const clashingCloisterWalls = (cloisterAssets.layout.instances as any[]).filter((wall) => {
      const area = Math.max(1, wall.w * wall.h);
      return (barracksAssets.layout.instances as any[]).some((other) => {
        const overlapW = Math.min(wall.x + bdx + wall.w, other.x + other.w) - Math.max(wall.x + bdx, other.x);
        const overlapH = Math.min(wall.y + bdy + wall.h, other.y + other.h) - Math.max(wall.y + bdy, other.y);
        return overlapW > 0 && overlapH > 0 && overlapW * overlapH >= area * 0.3;
      });
    });
    expect(clashingCloisterWalls.length)
      .withContext("the cloister has walls overlapping the Barracks wall")
      .toBeGreaterThan(0);
    for (const instance of clashingCloisterWalls) {
      expect(drawn(instance))
        .withContext(`the clashing cloister wall at ${instance.x},${instance.y} is hidden`).toBeFalse();
    }
    expect((barracksAssets.layout.instances as any[]).some((instance) => drawn(instance)))
      .withContext("the Barracks wall stays").toBeTrue();
    coop.campaignWorlds.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignSeamGates.clear();
    coop.campaignWorldOffsets.clear();
  });
  it("walks a seam back the way it came, not on to the next area", async () => {
    const coop = component as any;
    const problems: string[] = [];
    let heroAt = { x: 0, y: 0 };
    spyOn(coop, "playerWorldPosition").and.callFake(() => heroAt);
    for (const leg of chain().slice(0, 3)) {
      const from = D2_WORLDS_BY_AREA[leg.from];
      const to = D2_WORLDS_BY_AREA[leg.to];
      const onward = campaignWalkOn(leg.to);
      const onwardEntry = onward ? D2_WORLDS_BY_AREA[onward.to] : undefined;
      const assetsFrom = await loadAssets(from);
      const assetsTo = await loadAssets(to);
      coop.campaignWorlds.clear();
      coop.campaignWorldOffsets.clear();
      coop.campaignSeamGates.clear();
      coop.campaignDoorPoints.clear();
      coop.campaignDoorShares.clear();
      coop.campaignReachableFloors.clear();
      coop.campaignSeamCorridors.clear();
      component.currentAreaIndex = areaIndexFor(component, leg.from);
      coop.runActive = true;
      coop.campaignVictory = false;
      coop.actTransitionReady = false;
      coop.campaignSeamEntry = null;
      coop.campaignWorlds.set(from.slug, { ground: new Image(), collision: assetsFrom.collision, layout: assetsFrom.layout });
      coop.campaignWorlds.set(to.slug, { ground: new Image(), collision: assetsTo.collision, layout: assetsTo.layout });
      coop.placeCampaignSeams();
      // He crossed: the far map is the one he now stands in, and the area past
      // it is laid beside him as it would be by the time he walked back.
      component.currentAreaIndex = areaIndexFor(component, leg.to);
      if (onwardEntry) {
        const onwardLayout = await fetchJson(onwardEntry.layout) as WalkAssets["layout"]
          & { imageWidth?: number; imageHeight?: number };
        const onwardWidth = onwardLayout.imageWidth ?? 1;
        const onwardHeight = onwardLayout.imageHeight ?? 1;
        coop.campaignWorlds.set(onwardEntry.slug, {
          ground: new Image(),
          layout: onwardLayout,
          collision: { width: onwardWidth, height: onwardHeight, blocked: new Uint8Array(onwardWidth * onwardHeight) },
        });
        coop.placeCampaignSeams();
      }
      // The point he arrived at, in the world both maps are laid in: the mouth
      // he left this map by is the ground the two maps share.
      const gateFrom = coop.campaignSeamGates.get(from.slug) as { mouth: { x: number; y: number } } | undefined;
      const mouth = gateFrom?.mouth;
      const seamWorld = mouth ? coop.campaignImagePointToWorldFor(from, mouth.x, mouth.y) : null;
      const walkableFrom = assetsFrom.layout.walkable;
      const backCentre = coop.campaignImagePointToWorldFor(from, walkableFrom.x, walkableFrom.y) as { x: number; y: number } | null;
      if (!mouth || !seamWorld || !backCentre) {
        problems.push(`${leg.to}: no shared ground to step back over`);
        assetsFrom.collision.blocked = new Uint8Array(0);
        assetsTo.collision.blocked = new Uint8Array(0);
        continue;
      }
      heroAt = seamWorld;
      const toSeam = { x: seamWorld.x - backCentre.x, y: seamWorld.y - backCentre.y };
      const length = Math.hypot(toSeam.x, toSeam.y) || 1;
      coop.campaignSeamEntry = { x: toSeam.x / length, y: toSeam.y / length };
      // The step he makes is back toward the ground he came from.
      const stepX = -toSeam.x / length;
      const stepY = -toSeam.y / length;
      const resolved = coop.campaignWalkLegFor(stepX, stepY) as { to: string } | undefined;
      if (resolved?.to !== leg.from) {
        problems.push(`${leg.to}: stepping back toward ${leg.from} resolves to ${resolved?.to ?? "nothing"}`);
      }
      assetsFrom.collision.blocked = new Uint8Array(0);
      assetsTo.collision.blocked = new Uint8Array(0);
    }
    expect(problems).toEqual([]);
  }, 240000);

  it("chooses the nearest join when two seam lanes overlap", () => {
    const coop = component as any;
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const plains = D2_WORLDS_BY_AREA["Cold Plains"];
    component.currentAreaIndex = areaIndexFor(component, "Blood Moor");
    coop.campaignSeamCorridors.set(moor.slug, [
      {
        pair: coop.campaignSeamPairKey(moor.slug, plains.slug),
        corridor: { ax: 0, ay: 100, bx: 1000, by: 100, halfWidth: 120 },
      },
      {
        pair: coop.campaignSeamPairKey(moor.slug, town.slug),
        corridor: { ax: 0, ay: 0, bx: 1000, by: 0, halfWidth: 120 },
      },
    ]);
    spyOn(coop, "campaignWorldPointToImage").and.returnValue({ x: 500, y: 20 });

    expect(coop.campaignWalkLegFor(0, 1)?.to).toBe("Rogue Encampment");
  });

  it("keeps the Rogue Encampment fence solid in Blood Moor but lets teleport cross it", () => {
    const coop = component as any;
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    component.currentAreaIndex = areaIndexFor(component, "Blood Moor");
    coop.campaignWorldOffsets.set(town.slug, { x: 0, y: 0 });
    coop.campaignSeamCorridors.set(moor.slug, [{
      pair: coop.campaignSeamPairKey(moor.slug, town.slug),
      corridor: { ax: 0, ay: 0, bx: 1000, by: 0, halfWidth: 100 },
      seam: { x: 500, y: 0 },
    }]);

    expect(coop.campaignTownFenceBlocksAtImage(500, 10)).toBeTrue();
    expect(coop.campaignTownFenceBlocksAtImage(400, 10)).toBeFalse();
    spyOn(coop, "campaignWorldPointToImage").and.callFake((x: number, y: number) => ({ x, y }));
    expect(coop.campaignTownFenceCrossedByWorld({ x: 480, y: 0 }, { x: 520, y: 0 })).toBeTrue();
    expect(coop.campaignTownFenceCrossedByWorld({ x: 400, y: 0 }, { x: 450, y: 0 })).toBeFalse();
    const context = {
      mask: { width: 1000, height: 1000, blocked: new Uint8Array(1_000_000) },
      geometry: { left: 0, top: 0, scale: 1 },
      wraps: false,
      clearance: 1,
      blocksSight: true,
      edgeBlocks: true,
    };
    expect(coop.campaignBlockedAt(context, 500, 10)).toBeTrue();
    expect(coop.campaignBlockedAt(context, 500, 10, false, true)).toBeFalse();
    coop.arenaW = 1000;
    coop.arenaH = 1000;
    spyOn(coop, "playerWorldPosition").and.returnValue({ x: 480, y: 0 });
    spyOn(coop, "arenaToWorldPoint").and.callFake((x: number, y: number) => ({ x, y }));
    expect(coop.teleportLanding(520, 0)).toEqual({ x: 520, y: 0 });
  });

  it("crosses at a laid seam on a shallower rim than the area's farthest edge", () => {
    const coop = component as any;
    component.currentAreaIndex = areaIndexFor(component, "Blood Moor");
    coop.runActive = true;
    coop.campaignWorldPendingCentre = false;
    coop.campaignWaypointTravelPending = false;
    spyOn(coop, "campaignWorldWalkable").and.returnValue(
      { x: 100, y: 100, halfWidth: 100, halfHeight: 100 },
    );
    spyOn(coop, "campaignWorldPointToImage").and.callFake((x: number, y: number) => ({ x, y }));
    spyOn(coop, "playerWorldPosition").and.returnValue({ x: 150, y: 100 });
    spyOn(coop, "campaignAreaDoorShare").and.returnValue(0.8);
    spyOn(coop, "campaignSeamLegNearRamp").and.returnValue({ to: "Cold Plains" });
    const cross = spyOn(coop, "crossCampaignSeam").and.returnValue(true);

    expect(coop.crossCampaignEdge(10, 0)).toBeTrue();
    expect(cross).toHaveBeenCalledWith(10, 0);
  });

  it("lays one cleared ramp from the Blood Moor onto the Cold Plains", async () => {
    const coop = component as any;
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const plains = D2_WORLDS_BY_AREA["Cold Plains"];
    const moorAssets = await loadAssets(moor);
    const plainsAssets = await loadAssets(plains);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Blood Moor");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(moor.slug, { ground: new Image(), collision: moorAssets.collision, layout: moorAssets.layout });
    coop.campaignWorlds.set(plains.slug, { ground: new Image(), collision: plainsAssets.collision, layout: plainsAssets.layout });
    coop.placeCampaignSeams();

    // The trail is walked, not bridged: it is a ramp, and there is exactly one.
    const runs = coop.campaignSeamCorridors.get(moor.slug) ?? [];
    expect(runs.length).withContext("one ramp out of the moor, not two").toBe(1);
    expect(runs[0].bridge).withContext("the trail east is a ramp").toBeFalse();
    const far = coop.campaignSeamCorridors.get(plains.slug) ?? [];
    expect(far.length).withContext("and one half of it on the plains").toBe(1);
    expect(far[0].pair).toBe(runs[0].pair);

    // It reaches from the moor's own floor, past the join, onto the plains'
    // floor: a run the hero can walk end to end in either direction.
    const inside = (x: number, y: number, walkable: { x: number; y: number; halfWidth: number; halfHeight: number }) =>
      Math.abs(x - walkable.x) / Math.max(1, walkable.halfWidth)
      + Math.abs(y - walkable.y) / Math.max(1, walkable.halfHeight) <= 1;
    const run = runs[0].corridor;
    expect(inside(run.ax, run.ay, moorAssets.layout.walkable))
      .withContext("the ramp starts on the moor's own floor").toBeTrue();
    const placed = coop.campaignWorldOffsets.get(plains.slug) as { x: number; y: number };
    const world = coop.campaignImagePointToWorldFor(moor, run.bx, run.by) as { x: number; y: number };
    const landed = coop.campaignWorldPointToImageFor(plains, world.x - placed.x, world.y - placed.y) as { x: number; y: number };
    expect(inside(landed.x, landed.y, plainsAssets.layout.walkable))
      .withContext("and ends on the plains' own floor").toBeTrue();
    moorAssets.collision.blocked = new Uint8Array(0);
    plainsAssets.collision.blocked = new Uint8Array(0);
  }, 240000);

  it("keeps the town painted behind the moor across the bridge", async () => {
    const coop = component as any;
    const from = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const to = D2_WORLDS_BY_AREA["Blood Moor"];
    const assetsFrom = await loadAssets(from);
    const assetsTo = await loadAssets(to);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(from.slug, { ground: new Image(), collision: assetsFrom.collision, layout: assetsFrom.layout });
    coop.campaignWorlds.set(to.slug, { ground: new Image(), collision: assetsTo.collision, layout: assetsTo.layout });
    coop.placeCampaignSeams();
    const placed = coop.campaignWorldOffsets.get(to.slug);
    // He walked over: the moor is where he now stands, and the town must stay
    // laid behind it so its water and bridge are painted.
    component.currentAreaIndex = areaIndexFor(component, "Blood Moor");
    coop.campaignPrebakeArea = "";
    coop.prebakeCampaignWalkChain();
    const report = {
      moorOffset: placed,
      townPlaced: coop.campaignWorldOffsets.has(from.slug),
      moorPlaced: coop.campaignWorldOffsets.has(to.slug),
      townLoaded: coop.campaignWorlds.has(from.slug),
      back: coop.campaignWalkSeamBack("Blood Moor")?.to ?? null,
      forward: coop.campaignWalkSeamForward("Blood Moor")?.to ?? null,
      bridge: !!coop.campaignBridgeFor(from, coop.campaignWorlds.get(from.slug)),
      prebake: [...coop.campaignPrebakeSlugs],
    };
    expect(report.townPlaced).withContext("town laid behind the moor").toBeTrue();
    expect(report.townLoaded).withContext("town map kept behind the moor").toBeTrue();
    expect(report.back).withContext("the town is the way back").toBe("Rogue Encampment");
    assetsFrom.collision.blocked = new Uint8Array(0);
    assetsTo.collision.blocked = new Uint8Array(0);
  }, 240000);

  it("keeps cached ground pixels aligned when drawing a clipped map patch", () => {
    const coop = component as any;
    const source = document.createElement("canvas");
    source.width = 4;
    source.height = 1;
    const sourceContext = source.getContext("2d");
    if (!sourceContext) throw new Error("Could not create source canvas");
    const colors = [
      [255, 0, 0, 255],
      [0, 255, 0, 255],
      [0, 0, 255, 255],
      [255, 255, 0, 255],
    ];
    const pixels = sourceContext.createImageData(4, 1);
    colors.forEach((color, index) => pixels.data.set(color, index * 4));
    sourceContext.putImageData(pixels, 0, 0);

    const destination = document.createElement("canvas");
    destination.width = 3;
    destination.height = 1;
    const context = destination.getContext("2d");
    if (!context) throw new Error("Could not create destination canvas");
    coop.drawCampaignWorldGroundPatch(
      context,
      source,
      source.width,
      source.height,
      { scale: 0.5, width: 4, height: 1, left: -1, top: 0 },
    );

    expect(Array.from(context.getImageData(0, 0, 1, 1).data)).toEqual(colors[1]);
    expect(Array.from(context.getImageData(2, 0, 1, 1).data)).toEqual(colors[3]);
  });

  it("makes the map background transparent on the shared bridge edge", () => {
    const coop = component as any;
    const source = document.createElement("canvas");
    source.width = 2;
    source.height = 1;
    const sourceContext = source.getContext("2d");
    if (!sourceContext) throw new Error("Could not create source canvas");
    const pixels = sourceContext.createImageData(2, 1);
    pixels.data.set([21, 23, 29, 255, 80, 110, 40, 255]);
    sourceContext.putImageData(pixels, 0, 0);
    coop.campaignWorlds.set("a1-blood-moor", { ground: new Image() });

    const overlay = coop.campaignGroundOverlaySource("a1-blood-moor", source, 2, 1);
    const context = (overlay.source as HTMLCanvasElement).getContext("2d");
    if (!context) throw new Error("Could not read overlay canvas");
    expect(context.getImageData(0, 0, 1, 1).data[3]).toBe(0);
    expect(context.getImageData(1, 0, 1, 1).data[3]).toBe(255);
    coop.campaignWorlds.delete("a1-blood-moor");
  });

  it("clips current-zone ground so the previous zone stays visible behind it", () => {
    const coop = component as any;
    const previous = D2_WORLDS_BY_AREA["Cold Plains"];
    const current = D2_WORLDS_BY_AREA["Stony Field"];
    component.currentAreaIndex = areaIndexFor(component, current.area);
    coop.campaignWorldOffsets.set(previous.slug, { x: 200, y: 0 });
    coop.campaignWorlds.set(current.slug, {
      layout: { walkable: { x: 50, y: 40, halfWidth: 40, halfHeight: 30 } },
    });
    spyOn(coop, "campaignWorldGeometry").and.returnValue({
      scale: 1, width: 100, height: 100, left: 0, top: 0,
    });
    spyOn(coop, "campaignGroundSource").and.returnValue({
      source: {} as CanvasImageSource, width: 100, height: 100,
    });
    spyOn(coop, "drawCampaignWorldGroundPatch");
    let clips = 0;
    const context = {
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      closePath: () => undefined,
      clip: () => { clips += 1; },
      imageSmoothingEnabled: false,
    } as any;

    coop.drawCampaignWorldGround(context, new Image(), 1, current.slug);
    expect(clips).withContext("the current floor is clipped around its map boundary").toBe(1);

    coop.campaignWorldOffsets.delete(previous.slug);
    clips = 0;
    coop.drawCampaignWorldGround(context, new Image(), 1, current.slug);
    expect(clips).withContext("a standalone map keeps its existing full-ground draw").toBe(0);
  });

  it("leaves the camp's road out to the moor without a cut ramp", async () => {
    const coop = component as any;
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const townAssets = await loadAssets(town);
    const moorAssets = await loadAssets(moor);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    coop.runActive = true;
    coop.campaignWorlds.set(town.slug, {
      ground: new Image(), collision: townAssets.collision, layout: townAssets.layout,
    });
    coop.campaignWorlds.set(moor.slug, {
      ground: new Image(), collision: moorAssets.collision, layout: moorAssets.layout,
    });
    coop.placeCampaignSeams();
    const runs = coop.campaignSeamCorridors.get(town.slug) ?? [];
    expect(runs.length).withContext("the camp's road is a laid join").toBeGreaterThan(0);
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 800;
    const geometry = { scale: 1, left: 0, top: 0 };
    for (const [entry, assets] of [[town, townAssets], [moor, moorAssets]] as const) {
      const rails = coop.campaignWorldSeamTorchDraws(
        entry.slug, assets.layout, geometry, canvas, 0,
      ) as unknown[];
      expect(rails.length)
        .withContext(`${entry.area} stands no cut ramp at the camp's road`)
        .toBe(0);
    }
  });

  it("keeps the Rogue Encampment fence end beside its Blood Moor road", async () => {
    const coop = component as any;
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const townAssets = await loadAssets(town);
    const moorAssets = await loadAssets(moor);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    component.arenaW = 14000;
    component.arenaH = 8000;
    coop.projectionDpr = 1;
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(town.slug, {
      ground: new Image(),
      walls: { complete: true, naturalWidth: 1024, naturalHeight: 3116 },
      collision: townAssets.collision,
      layout: townAssets.layout,
    });
    coop.campaignWorlds.set(moor.slug, {
      ground: new Image(),
      walls: { complete: true, naturalWidth: 1024, naturalHeight: 4397 },
      collision: moorAssets.collision,
      layout: moorAssets.layout,
    });
    spyOn(coop, "campaignWorldGeometry").and.returnValue({
      scale: 1, width: 7840, height: 4176, left: 0, top: 0,
    });
    coop.placeCampaignSeams(false);
    coop.arenaRef = { nativeElement: { width: 14000, height: 8000 } };
    const draws = coop.campaignWorldWallDraws(160) as Array<{
      x: number; y: number; sx: number; sy: number;
    }>;
    const fenceEnd = draws.find((draw) => draw.x === 2544 && draw.y === 2696
      && draw.sx === 608 && draw.sy === 1024);
    expect(fenceEnd)
      .withContext("the fence end post at the camp road stays in the artwork")
      .toBeDefined();
    townAssets.collision.blocked = new Uint8Array(0);
    moorAssets.collision.blocked = new Uint8Array(0);
  }, 240000);

  it("lays the Outer Cloister's own way on the Monastery Gate's door", async () => {
    const coop = component as any;
    const gate = D2_WORLDS_BY_AREA["Monastery Gate"];
    const cloister = D2_WORLDS_BY_AREA["Outer Cloister"];
    const gateAssets = await loadAssets(gate);
    const cloisterAssets = await loadAssets(cloister);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Monastery Gate");
    coop.runActive = true;
    coop.campaignWorlds.set(gate.slug, {
      ground: new Image(), collision: gateAssets.collision, layout: gateAssets.layout,
    });
    coop.campaignWorlds.set(cloister.slug, {
      ground: new Image(), collision: cloisterAssets.collision, layout: cloisterAssets.layout,
    });
    coop.placeCampaignSeams();
    const gateWay = ((gateAssets.layout as any).ways as { x: number; y: number; area: string }[])
      .find((way) => way.area === "Outer Cloister");
    const cloisterWay = ((cloisterAssets.layout as any).ways as { x: number; y: number; area: string }[])
      .find((way) => way.area === "Monastery Gate");
    expect(gateWay).withContext("the gate has a way into the cloister").toBeTruthy();
    expect(cloisterWay).withContext("the cloister has a way back to the gate").toBeTruthy();
    // The gate's join stands on its own door, not on a rim point beside it.
    const mouth = (coop.campaignSeamGates.get(gate.slug) as { mouth: { x: number; y: number } } | undefined)?.mouth;
    expect(mouth).withContext("the gate's join has a mouth").toBeTruthy();
    expect(Math.round(mouth!.x)).toBe(Math.round(gateWay!.x));
    expect(Math.round(mouth!.y)).toBe(Math.round(gateWay!.y));
    const gateWorld = coop.campaignImagePointToWorldFor(gate, gateWay!.x, gateWay!.y) as { x: number; y: number };
    const cloisterWorld = coop.campaignImagePointToWorldFor(cloister, cloisterWay!.x, cloisterWay!.y) as { x: number; y: number };
    // The two ends of the join are one place in the world: stepping through the
    // gate puts the hero on the cloister's own way back.
    expect(Math.hypot(gateWorld.x - cloisterWorld.x, gateWorld.y - cloisterWorld.y))
      .withContext("the gate's door and the cloister's way are one place")
      .toBeLessThan(40);
  });

  it("holds the field next door's timber back from the camp's own floor", async () => {
    const coop = component as any;
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const townAssets = await loadAssets(town);
    const moorAssets = await loadAssets(moor);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    coop.runActive = true;
    coop.campaignWorlds.set(town.slug, {
      ground: new Image(), collision: townAssets.collision, layout: townAssets.layout,
    });
    coop.campaignWorlds.set(moor.slug, {
      ground: new Image(), collision: moorAssets.collision, layout: moorAssets.layout,
    });
    coop.placeCampaignSeams();
    // The moor's own timber, and its rim beside the camp card's west wall.
    type Wall = { x: number; y: number; w: number; h: number };
    const walls = moorAssets.layout.instances as Wall[];
    const gate = coop.campaignSeamGates.get(town.slug) as { mouth: { x: number; y: number } } | undefined;
    expect(gate).withContext("the town's west wall has a gate").toBeTruthy();
    let near = 0;
    // The draw pass skips every wall this names, so the count is the timber
    // held back from the camp.
    let held = 0;
    for (const wall of walls) {
      const baseX = wall.x + wall.w / 2;
      const baseY = wall.y + wall.h;
      const world = coop.campaignImagePointToWorldFor(moor, baseX, baseY);
      const image = world ? coop.campaignWorldPointToImage(world.x, world.y) : null;
      if (image && Math.hypot(image.x - gate!.mouth.x, image.y - gate!.mouth.y) < 1400) near += 1;
      if (coop.campaignWallOverCurrentFloor(moor.slug, baseX, baseY)) held += 1;
    }
    expect(near).withContext("the moor's timber stands beside the camp's west wall").toBeGreaterThan(0);
    expect(held).withContext("the timber that reached the camp's floor is held back").toBeGreaterThan(0);
    expect(walls.length - held).withContext("the rest of the moor's timber still stands").toBeGreaterThan(0);
  });

  it("shows the same camp exit on both sides of the Blood Moor seam", async () => {
    const coop = component as any;
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const townAssets = await loadAssets(town);
    const moorAssets = await loadAssets(moor);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(town.slug, {
      ground: new Image(), collision: townAssets.collision, layout: townAssets.layout,
    });
    coop.campaignWorlds.set(moor.slug, {
      ground: new Image(), collision: moorAssets.collision, layout: moorAssets.layout,
    });
    coop.placeCampaignSeams();
    const foot = (wall: any): { x: number; y: number } => ({
      x: wall.x + wall.w / 2,
      y: wall.y + wall.h,
    });
    const heldMoorFromTown = (moorAssets.layout.instances as any[]).filter((wall) => {
      const point = foot(wall);
      return coop.campaignWallOverCurrentFloor(moor.slug, point.x, point.y);
    }).length;
    expect(heldMoorFromTown)
      .withContext("the camp holds the moor's props off its own floor")
      .toBeGreaterThan(0);

    component.currentAreaIndex = areaIndexFor(component, "Blood Moor");
    const heldMoorFromMoor = (moorAssets.layout.instances as any[]).filter((wall) => {
      const point = foot(wall);
      return coop.campaignWallOverCurrentFloor(moor.slug, point.x, point.y);
    }).length;
    const heldTownFromMoor = (townAssets.layout.instances as any[]).filter((wall) => {
      const point = foot(wall);
      return coop.campaignWallOverCurrentFloor(town.slug, point.x, point.y);
    }).length;
    expect(heldMoorFromMoor)
      .withContext("Blood Moor holds its own props off the camp floor")
      .toBe(heldMoorFromTown);
    expect(heldTownFromMoor)
      .withContext("the camp's fence stays standing in Blood Moor")
      .toBe(0);

    const geometry = { scale: 1, width: 20000, height: 10000, left: 0, top: 0 };
    const canvas = { width: 20000, height: 10000 } as HTMLCanvasElement;
    for (const [entry, assets] of [[town, townAssets], [moor, moorAssets]] as const) {
      const rails = coop.campaignWorldSeamTorchDraws(
        entry.slug, assets.layout, geometry, canvas, 0,
      ) as unknown[];
      expect(rails.length)
        .withContext(`${entry.area} adds no rock rails at the camp road`)
        .toBe(0);
    }
    townAssets.collision.blocked = new Uint8Array(0);
    moorAssets.collision.blocked = new Uint8Array(0);
  }, 240000);

  it("joins Blood Moor ground to the Rogue Encampment bridge without false fence grids", async () => {
    const coop = component as any;
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const townAssets = await loadAssets(town);
    const moorAssets = await loadAssets(moor);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(town.slug, {
      ground: new Image(), collision: townAssets.collision, layout: townAssets.layout,
    });
    coop.campaignWorlds.set(moor.slug, {
      ground: new Image(), collision: moorAssets.collision, layout: moorAssets.layout,
    });
    coop.placeCampaignSeams();

    const paths: { x: number; y: number }[][] = [];
    let path: { x: number; y: number }[] = [];
    let clips = 0;
    const geometry = { scale: 1, width: 100, height: 100, left: 400, top: 200 };
    const context = {
      canvas: { width: 1200, height: 800 },
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => { path = []; paths.push(path); },
      moveTo: (x: number, y: number) => path.push({ x, y }),
      lineTo: (x: number, y: number) => path.push({ x, y }),
      closePath: () => undefined,
      clip: () => { clips += 1; },
      imageSmoothingEnabled: false,
    } as any;
    spyOn(coop, "campaignWorldGeometry").and.returnValue(geometry);
    spyOn(coop, "campaignGroundSource").and.returnValue({ source: {} as CanvasImageSource, width: 100, height: 100 });
    spyOn(coop, "campaignGroundOverlaySource").and.returnValue({ source: {} as CanvasImageSource, width: 100, height: 100 });
    spyOn(coop, "drawCampaignWorldGroundPatch");
    coop.drawCampaignWorldGround(context, new Image(), 1, moor.slug, true, true);
    const plains = D2_WORLDS_BY_AREA["Cold Plains"];
    coop.drawCampaignWorldGround(context, new Image(), 1, plains.slug);

    const run = coop.campaignSeamCorridors.get(moor.slug).find((entry: any) => entry.bridge);
    const bridge = coop.campaignBridgeFor(town, coop.campaignWorlds.get(town.slug));
    const entryEdge = coop.campaignSeamEdgeImage(moorAssets.layout.walkable, {
      x: -bridge.direction.x,
      y: -bridge.direction.y,
    });
    const moorEdgeWorld = coop.campaignImagePointToWorldFor(moor, entryEdge.x, entryEdge.y);
    const townBankWorld = coop.campaignImagePointToWorldFor(town, bridge.end.x, bridge.end.y);
    expect(run.seam.x).withContext("the Moor edge meets the bridge landing").toBeCloseTo(entryEdge.x, 6);
    expect(run.seam.y).withContext("the Moor edge meets the bridge landing").toBeCloseTo(entryEdge.y, 6);
    expect(run.corridor.ax).withContext("the clearing starts at the shared edge").toBeCloseTo(entryEdge.x, 6);
    expect(run.corridor.ay).withContext("the clearing starts at the shared edge").toBeCloseTo(entryEdge.y, 6);
    expect(moorEdgeWorld?.x).toBeCloseTo(townBankWorld?.x ?? 0, 6);
    expect(moorEdgeWorld?.y).toBeCloseTo(townBankWorld?.y ?? 0, 6);
    const length = Math.hypot(run.corridor.bx - run.corridor.ax, run.corridor.by - run.corridor.ay);
    const direction = {
      x: (run.corridor.bx - run.corridor.ax) / length,
      y: (run.corridor.by - run.corridor.ay) / length,
    };
    const bridgeClip = paths[1].map((point) => ({
      x: point.x - geometry.left,
      y: point.y - geometry.top,
    }));
    const contains = (point: { x: number; y: number }): boolean => {
      const crosses = bridgeClip.map((vertex, index) => {
        const next = bridgeClip[(index + 1) % bridgeClip.length];
        return (next.x - vertex.x) * (point.y - vertex.y)
          - (next.y - vertex.y) * (point.x - vertex.x);
      });
      return crosses.every((cross) => cross >= 0) || crosses.every((cross) => cross <= 0);
    };
    const downstream = {
      x: run.seam.x + direction.x * 40,
      y: run.seam.y + direction.y * 40,
    };
    const bankOverlap = {
      x: run.seam.x - direction.x * 40,
      y: run.seam.y - direction.y * 40,
    };
    const beyondBank = {
      x: run.seam.x - direction.x * 200,
      y: run.seam.y - direction.y * 200,
    };

    expect(clips).toBe(2);
    expect(contains(downstream)).withContext("the Moor ground continues beyond the landing").toBeTrue();
    expect(contains(bankOverlap)).withContext("the dark bank gap is filled by Moor ground").toBeTrue();
    expect(contains(beyondBank)).withContext("the ground overlap stays limited to the bank").toBeFalse();
    townAssets.collision.blocked = new Uint8Array(0);
    moorAssets.collision.blocked = new Uint8Array(0);
  }, 240000);

  it("keeps the Rogue Encampment seam at its west gate, not in the middle of town", async () => {
    const coop = component as any;
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const townAssets = await loadAssets(town);
    const moorAssets = await loadAssets(moor);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(town.slug, {
      ground: new Image(), collision: townAssets.collision, layout: townAssets.layout,
    });
    coop.campaignWorlds.set(moor.slug, {
      ground: new Image(), collision: moorAssets.collision, layout: moorAssets.layout,
    });
    coop.placeCampaignSeams();
    const spawn = townAssets.layout.spawn;
    const spawnWorld = coop.campaignImagePointToWorldFor(town, spawn.x, spawn.y) as
      { x: number; y: number };
    spyOn(coop, "playerWorldPosition").and.returnValue(spawnWorld);
    expect(coop.campaignImageInSeamCorridor(town.slug, spawn.x, spawn.y))
      .withContext("the spawn point is outside the seam lane").toBeFalse();
    expect(coop.campaignSeamLegNearRamp())
      .withContext("the middle of the camp is not near the ramp").toBeUndefined();
    townAssets.collision.blocked = new Uint8Array(0);
    moorAssets.collision.blocked = new Uint8Array(0);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignSeamCorridors.clear();
  }, 240000);

  it("walks back out of the moor onto the town's west road", async () => {
    const coop = component as any;
    const town = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const moor = D2_WORLDS_BY_AREA["Blood Moor"];
    const townAssets = await loadAssets(town);
    const moorAssets = await loadAssets(moor);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Rogue Encampment");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(town.slug, { ground: new Image(), collision: townAssets.collision, layout: townAssets.layout });
    coop.campaignWorlds.set(moor.slug, { ground: new Image(), collision: moorAssets.collision, layout: moorAssets.layout });
    coop.placeCampaignSeams();
    // He crossed: the moor is where he stands, and the way back is the join the
    // seam cut at the town's west wall. The join stands on the cell the moor's
    // own map names for the town, so the return walk reads that gate rather than
    // guessing at a rim.
    component.currentAreaIndex = areaIndexFor(component, "Blood Moor");
    const townGate = coop.campaignSeamGates.get(town.slug) as
      { mouth: { x: number; y: number } } | undefined;
    expect(townGate).withContext("the town's west wall has a gate").toBeTruthy();
    const moorWalkable = coop.campaignWorlds.get(moor.slug).layout.walkable;
    const moorGate = coop.campaignSeamGates.get(moor.slug) as
      { mouth: { x: number; y: number } } | undefined;
    const townMouthWorld = coop.campaignImagePointToWorldFor(
      town, townGate!.mouth.x, townGate!.mouth.y) as { x: number; y: number };
    // The moor's rim point that faces the town's gate, for a seam the moor has
    // not cut yet.
    const townInMoor = coop.campaignWorldPointToImageFor(moor, townMouthWorld.x, townMouthWorld.y) as
      { x: number; y: number } | null;
    const entry = moorGate?.mouth ?? coop.campaignSeamEdgeImage(
      moorWalkable,
      townInMoor
        ? { x: townInMoor.x - moorWalkable.x, y: townInMoor.y - moorWalkable.y }
        : { x: -1, y: 1 },
    );
    const back = walk(coop, moorAssets, moorAssets.layout.spawn, entry);
    expect(back.standing).withContext("he starts on the moor's floor").toBeTrue();
    expect(back.reached).withContext("the join at the town's wall is ground he can stand on").toBeTrue();

    // Standing on the join, the step back toward the camp is the way to the town.
    const seamWorld = coop.campaignImagePointToWorldFor(moor, entry.x, entry.y) as { x: number; y: number };
    const legLength = Math.hypot(townMouthWorld.x - seamWorld.x, townMouthWorld.y - seamWorld.y) || 1;
    const dirWorld = {
      x: (townMouthWorld.x - seamWorld.x) / legLength,
      y: (townMouthWorld.y - seamWorld.y) / legLength,
    };
    spyOn(coop, "playerWorldPosition").and.returnValue(seamWorld);
    // One seam per join, named the same whichever side walks it, and the step
    // back toward the camp is the leg to the town.
    expect((coop.campaignSeamPairUnderFoot() ?? "").split(">").sort())
      .toEqual([town.slug, moor.slug].sort());
    expect(coop.campaignWalkLegFor(dirWorld.x, dirWorld.y)?.to)
      .withContext("the west road is the way back").toBe("Rogue Encampment");
    expect(coop.campaignWalkSeamBack("Blood Moor")?.to)
      .withContext("the moor remembers the town behind it").toBe("Rogue Encampment");
    townAssets.collision.blocked = new Uint8Array(0);
    moorAssets.collision.blocked = new Uint8Array(0);
  }, 240000);

  it("crosses the Barracks seam only on its ramp, not in the middle of the map", async () => {
    const coop = component as any;
    const barracks = D2_WORLDS_BY_AREA["Barracks"];
    const cloister = D2_WORLDS_BY_AREA["Outer Cloister"];
    const barracksAssets = await loadAssets(barracks);
    const cloisterAssets = await loadAssets(cloister);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Barracks");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(barracks.slug, { ground: new Image(), collision: barracksAssets.collision, layout: barracksAssets.layout });
    coop.campaignWorlds.set(cloister.slug, { ground: new Image(), collision: cloisterAssets.collision, layout: cloisterAssets.layout });
    coop.placeCampaignSeams();
    const runs = (coop.campaignSeamCorridors.get(barracks.slug) ?? []) as any[];
    const run = runs.find((entry) => entry.seam && (entry.pair as string).split(">").includes(cloister.slug));
    expect(run).withContext("the Barracks seam to the Outer Cloister").toBeTruthy();
    const spanX = run.corridor.bx - run.corridor.ax;
    const spanY = run.corridor.by - run.corridor.ay;
    const length = Math.hypot(spanX, spanY);
    const outward = run.corridor.insideAt === "end" ? -1 : 1;
    const directionX = spanX / length * outward;
    const directionY = spanY / length * outward;
    const at = (along: number) => {
      const imageX = run.seam.x + directionX * along;
      const imageY = run.seam.y + directionY * along;
      return coop.campaignImagePointToWorldFor(barracks, imageX, imageY) as { x: number; y: number };
    };
    // Just on the outer lip is still the ramp: the walk crosses.
    expect(coop.campaignSeamCrossedByWorldStep(at(10), at(20)))
      .withContext("20px past the seam is on the ramp").toBe(run.pair);
    // Far past the seam, inside the Barracks map, is not the ramp.
    expect(coop.campaignSeamCrossedByWorldStep(at(500), at(520)))
      .withContext("400px past the seam stays in the Barracks").toBeNull();
    barracksAssets.collision.blocked = new Uint8Array(0);
    cloisterAssets.collision.blocked = new Uint8Array(0);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignSeamCorridors.clear();
  }, 240000);

  it("clears the Monastery Gate gatehouse through the Tamoe seam", async () => {
    const coop = component as any;
    const gate = D2_WORLDS_BY_AREA["Monastery Gate"];
    const tamoe = D2_WORLDS_BY_AREA["Tamoe Highland"];
    const gateAssets = await loadAssets(gate);
    const tamoeAssets = await loadAssets(tamoe);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    component.currentAreaIndex = areaIndexFor(component, "Tamoe Highland");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(gate.slug, { ground: new Image(), collision: gateAssets.collision, layout: gateAssets.layout });
    coop.campaignWorlds.set(tamoe.slug, { ground: new Image(), collision: tamoeAssets.collision, layout: tamoeAssets.layout });
    coop.placeCampaignSeams();
    component.currentAreaIndex = areaIndexFor(component, "Monastery Gate");
    // The old gatehouse collision sits on the line from the Tamoe way into the
    // gate court; the preset's cleared threshold must cover all of it.
    const seam = { x: 2432, y: 2128 };
    const inward = coop.campaignInwardAt(gateAssets.layout.walkable, seam);
    for (let along = 0; along <= 440; along += 20) {
      for (let side = -120; side <= 120; side += 20) {
        const x = Math.round(seam.x + inward.x * along - inward.y * side);
        const y = Math.round(seam.y + inward.y * along + inward.x * side);
        expect(standable(coop, gateAssets, x, y))
          .withContext(`the ramp at ${x},${y} (${along}px in, ${side}px across)`).toBeTrue();
      }
    }
    expect(standable(coop, gateAssets, 2760, 2050))
      .withContext("the old wall in the middle of the ramp is cleared")
      .toBeTrue();
    gateAssets.collision.blocked = new Uint8Array(0);
    tamoeAssets.collision.blocked = new Uint8Array(0);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignSeamCorridors.clear();
  }, 240000);

  it("stands every Act I door on floor the hero can walk to", async () => {
    const coop = component as any;
    const areas = component.currentActDetails.areas ?? [];
    const problems: string[] = [];
    let checked = 0;
    for (const area of areas) {
      const links = campaignInteractLinks(area.name)
        .filter((link) => areas.some((other) => other.name === link.to))
        // A way the book gives that the map stands no door for is not on its
        // floor at all, so it is no door to look for.
        .filter((link) => !CAMPAIGN_NO_DOOR_LEGS[area.name]?.includes(link.to));
      if (!links.length) continue;
      const entry = D2_WORLDS_BY_AREA[area.name];
      expect(entry).withContext(`${area.name} has a map`).toBeTruthy();
      const assets = await loadAssets(entry);
      coop.campaignWorlds.clear();
      coop.campaignWorldOffsets.clear();
      coop.campaignSeamGates.clear();
      coop.campaignDoorPoints.clear();
      coop.campaignDoorShares.clear();
      coop.campaignReachableFloors.clear();
      coop.campaignSeamCorridors.clear();
      component.currentAreaIndex = areaIndexFor(component, area.name);
      coop.runActive = true;
      coop.campaignWorlds.set(entry.slug, { ground: new Image(), collision: assets.collision, layout: assets.layout });
      // The tome and the orifice are props the area stands beside its doors,
      // not ways on the book gives it: only the book's own legs are counted.
      const doors = (coop.campaignDoorHits() as { x: number; y: number; area: string }[])
        .filter((door) => links.some((link) => link.to === door.area));
      expect(doors.length).withContext(`${area.name} has a door for each of its ways on`).toBe(links.length);
      const spots = new Set(doors.map((door) => `${Math.round(door.x)},${Math.round(door.y)}`));
      if (spots.size !== doors.length) problems.push(`${area.name}: two doors stand on one dot`);
      for (const door of doors) {
        checked += 1;
        const clear = coop.campaignDoorPlaceClear(door.x, door.y) as boolean;
        // Doors are placed in the world; the walk is made in the map's pixels.
        const image = coop.campaignWorldPointToImage(door.x, door.y) as { x: number; y: number } | null;
        const reachable = !!image && walk(coop, assets, assets.layout.spawn, image).reached;
        walks.push({
          area: area.name, next: door.area, mouth: image ?? { x: 0, y: 0 }, inner: image ?? { x: 0, y: 0 },
          out: { reached: reachable, steps: -1, route: [], standing: true, clear },
          through: { reached: false, steps: -1, clear: false }, doors: [],
          mask: { width: assets.collision.width, height: assets.collision.height },
          spawn: assets.layout.spawn, walkable: assets.layout.walkable,
          endedAt: image ?? { x: 0, y: 0 }, problems: [],
        });
        if (!clear) problems.push(`${area.name}: the door to ${door.area} stands in the timber`);
        if (!reachable) problems.push(`${area.name}: the door to ${door.area} cannot be walked to`);
        // Opening the door lands him in the far map: its floor is where he
        // arrives, so a door onto timber there is no way in at all.
        const landing = D2_WORLDS_BY_AREA[door.area];
        if (landing) {
          const targetAssets = await loadAssets(landing);
          const floor = floorAt(targetAssets, targetAssets.layout.spawn.x, targetAssets.layout.spawn.y);
          targetAssets.collision.blocked = new Uint8Array(0);
          if (!floor) problems.push(`${area.name}: he lands off the floor of ${door.area}`);
        }
      }
      assets.collision.blocked = new Uint8Array(0);
      coop.campaignWorlds.clear();
    }
    expect(checked).withContext("Act I's doors").toBeGreaterThan(3);
    expect(problems).toEqual([]);
  }, 240000);

describe("Barracks' halls and stairs", () => {
  it("keeps the Barracks map under the hero after a stair arrival lays the walk chain", () => {
    const coop = component as any;
    component.currentAct = 1;
    component.currentAreaIndex = areaIndexFor(component, "Barracks");
    const root = D2_WORLDS_BY_AREA["Rogue Encampment"];
    const barracks = D2_WORLDS_BY_AREA["Barracks"];
    const fakeLayout = {
      walkable: { x: 160, y: 160, halfWidth: 160, halfHeight: 160 },
      spawn: { x: 160, y: 160 },
      instances: [],
      backdropWidth: 320,
      backdropHeight: 320,
    };
    const blankCollision = { width: 1, height: 1, blocked: new Uint8Array([0]) };
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignWorlds.set(root.slug, { ground: new Image(), layout: fakeLayout, collision: blankCollision });
    coop.campaignWorlds.set(barracks.slug, { ground: new Image(), layout: fakeLayout, collision: blankCollision });
    coop.campaignWorldOffsets.set(barracks.slug, { x: 0, y: 0 });
    coop.campaignFreshLayoutArea = "Barracks";
    coop.campaignWaypointLayoutArea = "";
    coop.campaignPrebakeSlugs = new Set([barracks.slug]);
    coop.campaignActPlacementsReady = false;
    spyOn(coop, "draw");
    spyOn(coop, "renderCharacter");
    spyOn(coop, "campaignWalkChainNames").and.returnValue(["Rogue Encampment", "Barracks"]);
    spyOn(coop, "placeCampaignSeams").and.callFake(() => {
      if (component.currentArea.name === "Rogue Encampment") {
        coop.campaignWorldOffsets.set(root.slug, { x: 0, y: 0 });
      } else {
        coop.campaignWorldOffsets.set(barracks.slug, { x: 1200, y: 3400 });
      }
    });
    coop.tryPlaceCampaignWalkChain();
    expect(coop.campaignActPlacementsReady).toBeTrue();
    expect(coop.campaignWorldOffsets.get(barracks.slug))
      .withContext("the stair arrival stays at the map origin")
      .toEqual({ x: 0, y: 0 });
    expect(coop.campaignWorldOffsets.get(root.slug))
      .withContext("the walk chain moves around the current map")
      .toEqual({ x: -1200, y: -3400 });
  });
  it("leaves every hall and both stair dots on floor the hero can walk to", async () => {
    const coop = component as any;
    const entry = D2_WORLDS_BY_AREA["Barracks"];
    const assets = await loadAssets(entry);
    component.currentAreaIndex = areaIndexFor(component, "Barracks");
    coop.runActive = true;
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignWorlds.set(entry.slug, { ground: new Image(), collision: assets.collision, layout: assets.layout });

    // Every way on stands on the stairs the Barracks paints, not in their
    // timber: the door dot and the hero's body around it are open floor.
    const doors = coop.campaignDoorHits() as { x: number; y: number; area: string }[];
    expect(doors.length).withContext("the Barracks' ways on").toBeGreaterThan(0);
    for (const door of doors) {
      expect(coop.campaignDoorPlaceClear(door.x, door.y))
        .withContext(`the way to ${door.area} stands on open floor`).toBeTrue();
      const image = coop.campaignWorldPointToImage(door.x, door.y) as { x: number; y: number };
      expect(walk(coop, assets, assets.layout.spawn, image).reached)
        .withContext(`the way to ${door.area} can be walked to`).toBeTrue();
    }

    // Each of the 5x2 native 11x15 halls is one floor with the spawn chamber.
    const origin = assets.layout.cellOrigin;
    expect(origin).withContext("the Barracks' cell origin").toBeTruthy();
    const sealed: string[] = [];
    for (let row = 0; row < 2; row += 1) {
      for (let column = 0; column < 5; column += 1) {
        const cellX = column * 10 + 5.5;
        const cellY = row * 14 + 7.5;
        const centre = {
          x: origin!.x + (cellX - cellY) * 80,
          y: origin!.y + (cellX + cellY) * 40,
        };
        if (!walk(coop, assets, assets.layout.spawn, centre).reached) {
          sealed.push(`${column},${row}`);
        }
      }
    }
    expect(sealed).withContext("Barracks halls the spawn cannot walk into").toEqual([]);
  }, 240000);
});
});

describe("Jail Level 3's rooms", () => {
  it("joins every room of the jail, not just the spawn chamber", async () => {
    const assets = await loadAssets(D2_WORLDS_BY_AREA["Jail Level 3"]);
    const origin = assets.layout.cellOrigin;
    expect(origin).withContext("Jail Level 3's cell origin").toBeTruthy();
    const mask = assets.collision;
    const step = 24;
    const columns = Math.floor(mask.width / step);
    const rows = Math.floor(mask.height / step);
    const open = (column: number, row: number): boolean =>
      floorAt(assets, (column + 0.5) * step, (row + 0.5) * step);
    const seen = new Uint8Array(columns * rows);
    const startColumn = Math.min(columns - 1, Math.max(0, Math.floor(assets.layout.spawn.x / step)));
    const startRow = Math.min(rows - 1, Math.max(0, Math.floor(assets.layout.spawn.y / step)));
    const stack: number[] = [];
    if (open(startColumn, startRow)) {
      seen[startRow * columns + startColumn] = 1;
      stack.push(startRow * columns + startColumn);
    }
    while (stack.length) {
      const index = stack.pop() as number;
      const column = index % columns;
      const row = (index - column) / columns;
      for (const [offsetX, offsetY] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nextColumn = column + offsetX;
        const nextRow = row + offsetY;
        if (nextColumn < 0 || nextRow < 0 || nextColumn >= columns || nextRow >= rows) continue;
        const next = nextRow * columns + nextColumn;
        if (seen[next]) continue;
        seen[next] = 1;
        if (!open(nextColumn, nextRow)) continue;
        stack.push(next);
      }
    }
    // Each sample is a tile; its cell tells which of the jail's 4x4 rooms holds it.
    const walked = new Map<string, number>();
    const walkedAll = new Map<string, number>();
    let floor = 0;
    let reached = 0;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        if (!open(column, row)) continue;
        const u = ((column + 0.5) * step - origin!.x) / 80;
        const v = ((row + 0.5) * step - origin!.y) / 40;
        const tileColumn = (u + v) / 2;
        const tileRow = (v - u) / 2;
        if (tileColumn < 0 || tileRow < 0 || tileColumn >= 48 || tileRow >= 48) continue;
        const room = `${Math.floor(tileColumn / 12)},${Math.floor(tileRow / 12)}`;
        floor += 1;
        walkedAll.set(room, (walkedAll.get(room) ?? 0) + 1);
        if (!seen[row * columns + column]) continue;
        reached += 1;
        walked.set(room, (walked.get(room) ?? 0) + 1);
      }
    }
    const sealed = [...walkedAll.keys()].filter((room) => (walked.get(room) ?? 0) < 10);
    expect(sealed).withContext("rooms of the jail the spawn cannot walk into").toEqual([]);
    expect(walkedAll.size).withContext("rooms of the jail").toBe(16);
    expect(reached / floor).withContext("share of the jail the spawn can reach").toBeGreaterThan(0.6);
  }, 120000);
});
