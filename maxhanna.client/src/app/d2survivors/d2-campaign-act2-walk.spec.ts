import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import {
  AREA_EDGE_CLEARANCE,
  CAMPAIGN_COLLISION_PROBES,
  D2SurvivorsComponent,
} from "./d2survivors.component";
import { D2_WORLDS_BY_AREA } from "./d2-worlds.generated";
import { campaignWalkOn } from "./d2-campaign-traversal";

/**
 * The Act II road on the maps the game ships.
 *
 * The oasis is one of the act's long walk legs: the hero walks its rim into the
 * Lost City and looks back at the ground he came from. This suite lays that
 * seam with the component's own placement code, walks the hero's body over the
 * real collision masks, and checks that the oasis is still painted beside the
 * city and still has a way back over the join he crossed.
 */

interface WalkAssets {
  layout: {
    walkable: { x: number; y: number; halfWidth: number; halfHeight: number };
    spawn: { x: number; y: number };
    instances: unknown[];
    ways?: { x: number; y: number; area: string }[];
    imageWidth?: number;
    imageHeight?: number;
  };
  collision: { width: number; height: number; blocked: Uint8Array };
}

const WALK_STEP = 8;
const ASSET_ROOTS = ["assets/", "/assets/", "base/assets/", "/base/assets/"];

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
  canvas.width = 0;
  canvas.height = 0;
  image.src = "";
  return { layout, collision };
}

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

function standable(coop: any, assets: WalkAssets, x: number, y: number): boolean {
  return coop.campaignSeamCorridorAt(x, y) || floorAt(assets, x, y);
}

/** The hero's short walk across one map, a body's step at a time. */
function walk(
  coop: any,
  assets: WalkAssets,
  start: { x: number; y: number },
  goal: { x: number; y: number },
): { reached: boolean; steps: number; clear: boolean; standing: boolean } {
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
  return { reached: found >= 0, steps: found >= 0 ? depth[found] : -1, route: undefined, clear, standing } as any;
}

describe("Act II's oasis road can be walked", () => {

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
    component.currentAct = 2;
  });

  /** The two pictures' own boxes on screen, with their world offsets applied. */
  function pictureBox(coop: any, entry: { slug: string; imageWidth: number; imageHeight: number }): {
    left: number; top: number; right: number; bottom: number;
  } {
    const geometry = coop.campaignWorldGeometry(160, entry.imageWidth, entry.imageHeight, entry.slug) as {
      left: number; top: number; width: number; height: number;
    };
    return {
      left: geometry.left, top: geometry.top,
      right: geometry.left + geometry.width,
      bottom: geometry.top + geometry.height,
    };
  }

  /** How far apart the two pictures are, in world units: zero when they meet. */
  function pictureGap(coop: any, one: any, other: any): number {
    const a = pictureBox(coop, one);
    const b = pictureBox(coop, other);
    const gapX = Math.max(0, Math.max(a.left - b.right, b.left - a.right));
    const gapY = Math.max(0, Math.max(a.top - b.bottom, b.top - a.bottom));
    return Math.hypot(gapX, gapY);
  }

  it("keeps the oasis joined to the city after the whole Act II road is laid", async () => {
    const coop = component as any;
    const hills = D2_WORLDS_BY_AREA["Dry Hills"];
    const oasis = D2_WORLDS_BY_AREA["Far Oasis"];
    const city = D2_WORLDS_BY_AREA["Lost City"];
    const valley = D2_WORLDS_BY_AREA["Valley of Snakes"];
    const [hillsAssets, oasisAssets, cityAssets] = await Promise.all([
      loadAssets(hills), loadAssets(oasis), loadAssets(city),
    ]);
    const valleyLayout = await fetchJson(valley.layout) as WalkAssets["layout"];

    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignRecentDepartures.clear();
    coop.campaignPrebakeSlugs.clear();
    coop.campaignPrebakeArea = "";
    coop.campaignActPlacementsReady = false;
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;

    // He starts on the hills road and the oasis is laid over its own anchors.
    component.currentAreaIndex = areaIndexFor(component, "Dry Hills");
    coop.campaignWorlds.set(hills.slug, {
      ground: new Image(), collision: hillsAssets.collision, layout: hillsAssets.layout,
    });
    coop.campaignWorlds.set(oasis.slug, {
      ground: new Image(), collision: oasisAssets.collision, layout: oasisAssets.layout,
    });
    coop.placeCampaignSeams();
    expect(coop.campaignWorldOffsets.has(oasis.slug)).withContext("the oasis is laid past the hills").toBeTrue();

    // He walks into the oasis, which lays the city past it in turn.
    coop.campaignRecentDepartures.set(hills.slug, { x: 0, y: 0 });
    component.currentAreaIndex = areaIndexFor(component, "Far Oasis");
    coop.campaignWorlds.set(city.slug, {
      ground: new Image(), collision: cityAssets.collision, layout: cityAssets.layout,
    });
    coop.prebakeCampaignWalkChain();
    coop.placeCampaignSeams();
    expect(coop.campaignWorldOffsets.has(city.slug)).withContext("the city is laid past the oasis").toBeTrue();
    const oasisOffsetOnArrival = coop.campaignWorldOffsets.get(oasis.slug);
    const cityOffsetOnArrival = coop.campaignWorldOffsets.get(city.slug);
    expect(pictureGap(coop, oasis, city)).withContext("the oasis and the city meet").toBeLessThan(400);

    // The two halves of the join must be the same point in the world: the
    // oasis's way out and the city's way in. If they drift apart the hero sees
    // two maps laid over each other instead of one road running through.
    const pairKey = coop.campaignSeamPairKey(oasis.slug, city.slug);
    const seamOf = (slug: string): { x: number; y: number } | null => {
      const run = (coop.campaignSeamCorridors.get(slug) ?? [])
        .find((candidate: { pair: string }) => candidate.pair === pairKey);
      if (!run?.seam) return null;
      const entry = slug === oasis.slug ? oasis : city;
      return coop.campaignImagePointToWorldFor(entry, run.seam.x, run.seam.y) as { x: number; y: number };
    };
    const oasisSeam = seamOf(oasis.slug);
    const citySeam = seamOf(city.slug);
    expect(oasisSeam && citySeam).withContext("both maps hold their half of the join").toBeTruthy();
    expect(Math.hypot(oasisSeam!.x - citySeam!.x, oasisSeam!.y - citySeam!.y))
      .withContext("the oasis's way out and the city's way in are one point").toBeLessThan(8);

    // And nothing is drawn back over the oasis: the city runs on ahead of the
    // join, so its own floor starts where the oasis's ends.
    const forwardRun = (coop.campaignSeamCorridors.get(city.slug) ?? [])
      .find((candidate: { pair: string }) => candidate.pair === pairKey);
    expect(forwardRun).withContext("the city holds its half of the join").toBeTruthy();

    // He walks on into the city: the oasis is the ground behind him.
    coop.campaignRecentDepartures.set(oasis.slug, { x: 0, y: 0 });
    coop.campaignRecentDepartures.delete(city.slug);
    component.currentAreaIndex = areaIndexFor(component, "Lost City");
    coop.campaignWorlds.set(valley.slug, {
      ground: new Image(),
      layout: valleyLayout,
      collision: {
        width: valleyLayout.imageWidth ?? 1,
        height: valleyLayout.imageHeight ?? 1,
        blocked: new Uint8Array((valleyLayout.imageWidth ?? 1) * (valleyLayout.imageHeight ?? 1)),
      },
    });
    coop.prebakeCampaignWalkChain();
    coop.placeCampaignSeams();

    // Nothing about the join he crossed may move or go cold.
    expect(coop.campaignWorldOffsets.get(city.slug)).withContext("the city keeps its place").toEqual(cityOffsetOnArrival);
    expect(coop.campaignWorldOffsets.get(oasis.slug)).withContext("the oasis keeps its place").toEqual(oasisOffsetOnArrival);
    expect(coop.campaignPrebakeSlugs.has(oasis.slug)).withContext("the oasis stays warm behind him").toBeTrue();
    expect(coop.campaignSeamNeighbourSlugs()).withContext("the oasis is still a neighbour").toContain(oasis.slug);
    expect(pictureGap(coop, oasis, city)).withContext("the oasis is still painted beside the city").toBeLessThan(400);

    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignPrebakeSlugs.clear();
    coop.campaignRecentDepartures.clear();
  }, 240000);

  it("keeps the Far Oasis beside the Lost City, and walkable both ways", async () => {
    const coop = component as any;
    const oasis = D2_WORLDS_BY_AREA["Far Oasis"];
    const city = D2_WORLDS_BY_AREA["Lost City"];
    const valley = D2_WORLDS_BY_AREA["Valley of Snakes"];
    expect(oasis && city).toBeTruthy();
    expect(campaignWalkOn("Far Oasis")?.to).toBe("Lost City");

    const oasisAssets = await loadAssets(oasis);
    const cityAssets = await loadAssets(city);
    const valleyLayout = await fetchJson(valley.layout) as WalkAssets["layout"];

    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignRecentDepartures.clear();
    component.currentAreaIndex = areaIndexFor(component, "Far Oasis");
    coop.runActive = true;
    coop.campaignVictory = false;
    coop.actTransitionReady = false;
    coop.campaignWorlds.set(oasis.slug, {
      ground: new Image(), collision: oasisAssets.collision, layout: oasisAssets.layout,
    });
    coop.campaignWorlds.set(city.slug, {
      ground: new Image(), collision: cityAssets.collision, layout: cityAssets.layout,
    });

    coop.placeCampaignSeams();

    // The city is laid beside the oasis, both mouths cut, both ramps run.
    expect(coop.campaignWorldOffsets.has(city.slug)).withContext("the city is laid beside the oasis").toBeTrue();
    const gateOasis = coop.campaignSeamGates.get(oasis.slug);
    const gateCity = coop.campaignSeamGates.get(city.slug);
    expect(gateOasis).withContext("the oasis cuts its own way out").toBeTruthy();
    expect(gateCity).withContext("the city cuts its way in").toBeTruthy();
    const pair = coop.campaignSeamPairKey(oasis.slug, city.slug);
    expect(coop.campaignSeamCorridors.get(oasis.slug)?.some((run: any) => run.pair === pair)).toBeTrue();
    expect(coop.campaignSeamCorridors.get(city.slug)?.some((run: any) => run.pair === pair)).toBeTrue();

    // The join has to be an edge, not a corner: the two floors meet along a run
    // of rim wide enough to walk, on both maps' own frames.
    const rimShare = (layout: WalkAssets["layout"], point: { x: number; y: number }): number =>
      Math.abs(point.x - layout.walkable.x) / layout.walkable.halfWidth
      + Math.abs(point.y - layout.walkable.y) / layout.walkable.halfHeight;
    expect(rimShare(oasisAssets.layout, gateOasis.inner))
      .withContext("the oasis leaves on an edge of its floor, not a corner").toBeLessThan(0.98);
    expect(rimShare(cityAssets.layout, gateCity.inner))
      .withContext("the city is entered on an edge of its floor, not a corner").toBeLessThan(0.98);

    // And the two pictures really abut: the city's own corner sits within a
    // short walk of the oasis's, so nothing black shows between the maps.
    const geometryOf = (entry: { slug: string; imageWidth: number; imageHeight: number }): {
      left: number; top: number; right: number; bottom: number;
    } => {
      const geometry = coop.campaignWorldGeometry(160, entry.imageWidth, entry.imageHeight, entry.slug) as {
        left: number; top: number; width: number; height: number;
      };
      return {
        left: geometry.left, top: geometry.top,
        right: geometry.left + geometry.width,
        bottom: geometry.top + geometry.height,
      };
    };
    const oasisBox = geometryOf(oasis);
    const cityBox = geometryOf(city);
    const gapX = Math.max(0, Math.max(oasisBox.left - cityBox.right, cityBox.left - oasisBox.right));
    const gapY = Math.max(0, Math.max(oasisBox.top - cityBox.bottom, cityBox.top - oasisBox.bottom));
    expect(Math.hypot(gapX, gapY)).withContext("the city's picture meets the oasis's").toBeLessThan(400);

    // He can walk from where he stands in the oasis to the way out of it.
    const out = walk(coop, oasisAssets, oasisAssets.layout.spawn, gateOasis.mouth);
    expect(out.standing).withContext("he can stand where the oasis puts him").toBeTrue();
    expect(out.reached).withContext("the oasis's way out can be walked to").toBeTrue();

    // He steps into the city: the game switches areas, keeping both pictures.
    const cityOffsetOnArrival = coop.campaignWorldOffsets.get(city.slug);
    const oasisOffsetOnArrival = coop.campaignWorldOffsets.get(oasis.slug);
    coop.campaignRecentDepartures.set(oasis.slug, coop.campaignImagePointToWorldFor(oasis, gateOasis.mouth.x, gateOasis.mouth.y));
    coop.campaignRecentDepartures.delete(city.slug);
    component.currentAreaIndex = areaIndexFor(component, "Lost City");
    coop.campaignWorlds.set(valley.slug, {
      ground: new Image(),
      layout: valleyLayout,
      collision: {
        width: valleyLayout.imageWidth ?? 1,
        height: valleyLayout.imageHeight ?? 1,
        blocked: new Uint8Array((valleyLayout.imageWidth ?? 1) * (valleyLayout.imageHeight ?? 1)),
      },
    });
    coop.prebakeCampaignWalkChain();

    // The oasis is still the ground behind him: placed where it was, still warm
    // for the walk back, and still holding its half of the join.
    expect(coop.campaignWorldOffsets.get(city.slug)).withContext("the city keeps its own place").toEqual(cityOffsetOnArrival);
    expect(coop.campaignWorldOffsets.get(oasis.slug)).withContext("the oasis keeps its place behind him").toEqual(oasisOffsetOnArrival);
    expect(coop.campaignPrebakeSlugs.has(oasis.slug)).withContext("the oasis stays warm behind him").toBeTrue();
    expect(coop.campaignSeamNeighbourSlugs()).toContain(oasis.slug);
    expect(coop.campaignSeamGates.get(city.slug)?.mouth).withContext("the city keeps the mouth he came in by").toBeTruthy();

    // And the way back over the join he crossed is open: from inside the city's
    // floor he can walk to the mouth he came in by.
    const back = walk(coop, cityAssets, cityAssets.layout.spawn, gateCity.mouth);
    expect(back.reached).withContext("the hero can walk back to the join's mouth").toBeTrue();

    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamGates.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignPrebakeSlugs.clear();
    coop.campaignRecentDepartures.clear();
  }, 240000);

  it("opens Lut Gholein's Rocky Waste gate through its arch and pins Harem in the palace", async () => {
    const coop = component as any;
    const lut = D2_WORLDS_BY_AREA["Lut Gholein"];
    const rocky = D2_WORLDS_BY_AREA["Rocky Waste"];
    const [lutAssets, rockyAssets] = await Promise.all([loadAssets(lut), loadAssets(rocky)]);

    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignBridges.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignRecentDepartures.clear();
    component.currentAreaIndex = areaIndexFor(component, "Lut Gholein");
    expect(component.currentArea.name).toBe("Lut Gholein");
    coop.campaignWorlds.set(lut.slug, {
      ground: new Image(), collision: lutAssets.collision, layout: lutAssets.layout,
    });
    coop.campaignWorlds.set(rocky.slug, {
      ground: new Image(), collision: rockyAssets.collision, layout: rockyAssets.layout,
    });
    coop.campaignWorldOffsets.set(lut.slug, { x: 0, y: 0 });
    coop.campaignWorldOffsets.set(rocky.slug, { x: 0, y: 0 });

    // The gate deck runs from inside Lut Gholein under the arch to Rocky Waste's way.
    const bridge = coop.campaignBridgeFor(lut, coop.campaignWorlds.get(lut.slug)) as {
      start: { x: number; y: number }; end: { x: number; y: number };
    } | null;
    expect(bridge).withContext("Lut Gholein has a gate deck to Rocky Waste").toBeTruthy();
    const deck = bridge!;
    expect(Math.round(deck.start.x)).toBe(3920);
    expect(Math.round(deck.start.y)).toBe(1016);
    expect(Math.round(deck.end.x)).toBe(3520);
    expect(Math.round(deck.end.y)).toBe(816);
    for (let step = 0; step <= 40; step += 1) {
      const t = step / 40;
      const x = deck.start.x + (deck.end.x - deck.start.x) * t;
      const y = deck.start.y + (deck.end.y - deck.start.y) * t;
      expect(floorAt(lutAssets, x, y))
        .withContext(`Lut Gholein gate path at (${x.toFixed(0)}, ${y.toFixed(0)})`)
        .toBeTrue();
    }
    const arch = {
      x: deck.start.x + (deck.end.x - deck.start.x) * 0.65,
      y: deck.start.y + (deck.end.y - deck.start.y) * 0.65,
    };
    const walkToArch = walk(coop, lutAssets, lutAssets.layout.spawn, arch);
    expect(walkToArch.standing).withContext("the hero starts on Lut Gholein's floor").toBeTrue();
    expect(walkToArch.clear).withContext("the arch floor is open").toBeTrue();
    expect(walkToArch.reached).withContext("the hero can walk from town to the gate arch").toBeTrue();

    // Harem is a door in the palace; it must not reuse Rocky Waste's way.
    const doors = coop.campaignDoorHits() as { x: number; y: number; area: string }[];
    const harem = doors.find((door) => door.area === "Harem");
    expect(harem).withContext("Lut Gholein has a Harem door").toBeDefined();
    const haremPixel = coop.campaignWorldPointToImage(harem!.x, harem!.y) as { x: number; y: number };
    expect(Math.round(haremPixel.x)).toBe(3088);
    expect(Math.round(haremPixel.y)).toBe(1811);
    const rockyWay = lutAssets.layout.ways?.find((way) => way.area === "Rocky Waste");
    expect(rockyWay).withContext("Lut Gholein's own Rocky Waste way exists").toBeDefined();
    expect(Math.round(rockyWay!.x)).toBe(3520);
    expect(Math.round(rockyWay!.y)).toBe(816);
    expect(Math.hypot(haremPixel.x - rockyWay!.x, haremPixel.y - rockyWay!.y))
      .withContext("Harem stands in the palace, away from the Rocky Waste way")
      .toBeGreaterThan(500);

    // Rocky Waste's real collision keeps its gate pass open out from the way.
    for (let step = 0; step <= 10; step += 1) {
      const t = step / 10;
      const x = 10105 + (10704 - 10105) * t;
      const y = 4421 + (4576 - 4421) * t;
      expect(floorAt(rockyAssets, x, y))
        .withContext(`Rocky Waste pass at (${x.toFixed(0)}, ${y.toFixed(0)})`)
        .toBeTrue();
    }

    // The ground art shows sand through the old rim ridge. The pass copies sand
    // from the map's inside, 900 x 250 full-map pixels (360 x 100 on the sheet) away.
    const ground = await loadImageFromRoots(rocky.ground);
    const canvas = document.createElement("canvas");
    canvas.width = ground.naturalWidth;
    canvas.height = ground.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    expect(context).withContext("Rocky Waste ground can be read").toBeTruthy();
    context!.drawImage(ground, 0, 0);
    for (const [x, y] of [[4200, 1840], [4180, 1800], [4240, 1820]] as const) {
      const sand = context!.getImageData(x - 360, y - 100, 1, 1).data;
      const pass = context!.getImageData(x, y, 1, 1).data;
      expect(pass[3]).withContext(`ground at (${x}, ${y}) is not empty`).toBeGreaterThan(200);
      const difference = (Math.abs(pass[0] - sand[0]) + Math.abs(pass[1] - sand[1])
        + Math.abs(pass[2] - sand[2])) / 3;
      expect(difference).withContext(`ground at (${x}, ${y}) is sand, not rock ridge`).toBeLessThanOrEqual(10);
    }
    canvas.width = 0;
    canvas.height = 0;
    ground.src = "";

    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignBridges.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignRecentDepartures.clear();
  }, 120000);

  it("puts the Maggot Lair's Level 2 and Level 3 stairs on their native ways", async () => {
    const coop = component as any;
    const lair = D2_WORLDS_BY_AREA["Maggot Lair"];
    const level2 = D2_WORLDS_BY_AREA["Maggot Lair Level 2"];
    const level3 = D2_WORLDS_BY_AREA["Maggot Lair Level 3"];
    const [lairAssets, level2Assets, level3Assets] = await Promise.all([
      loadAssets(lair), loadAssets(level2), loadAssets(level3),
    ]);
    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    for (const [entry, assets] of [[lair, lairAssets], [level2, level2Assets], [level3, level3Assets]] as const) {
      coop.campaignWorlds.set(entry.slug, {
        ground: new Image(), collision: assets.collision, layout: assets.layout,
      });
    }

    component.currentAreaIndex = areaIndexFor(component, "Maggot Lair");
    const lairDoors = coop.campaignDoorHitsWithoutTome() as { x: number; y: number; area: string }[];
    const stairsDown = lairDoors.find((door) => door.area === "Maggot Lair Level 2");
    expect(stairsDown).withContext("Maggot Lair has a door to Level 2").toBeDefined();
    const stairsDownPixel = coop.campaignWorldPointToImage(stairsDown!.x, stairsDown!.y) as { x: number; y: number };
    expect(Math.round(stairsDownPixel.x)).toBe(2247);
    expect(Math.round(stairsDownPixel.y)).toBe(3510);

    component.currentAreaIndex = areaIndexFor(component, "Maggot Lair Level 2");
    const level2Doors = coop.campaignDoorHitsWithoutTome() as { x: number; y: number; area: string }[];
    const up = level2Doors.find((door) => door.area === "Maggot Lair");
    const down = level2Doors.find((door) => door.area === "Maggot Lair Level 3");
    expect(up).withContext("Level 2 has stairs back to Level 1").toBeDefined();
    expect(down).withContext("Level 2 has stairs down to Level 3").toBeDefined();
    const upPixel = coop.campaignWorldPointToImage(up!.x, up!.y) as { x: number; y: number };
    const downPixel = coop.campaignWorldPointToImage(down!.x, down!.y) as { x: number; y: number };
    expect([Math.round(upPixel.x), Math.round(upPixel.y)]).toEqual([2480, 1816]);
    expect([Math.round(downPixel.x), Math.round(downPixel.y)]).toEqual([2400, 3496]);

    component.currentAreaIndex = areaIndexFor(component, "Maggot Lair Level 3");
    const level3Doors = coop.campaignDoorHitsWithoutTome() as { x: number; y: number; area: string }[];
    expect(level3Doors.find((door) => door.area === "Maggot Lair Level 2"))
      .withContext("Level 3 has stairs back to Level 2").toBeDefined();

    coop.campaignWorlds.clear();
    coop.campaignWorldOffsets.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
  });

  it("paints Lut Gholein's ground after Rocky Waste's so desert sand stays outside town", () => {
    const coop = component as any;
    const lut = D2_WORLDS_BY_AREA["Lut Gholein"];
    const rocky = D2_WORLDS_BY_AREA["Rocky Waste"];
    const slugs = (order: { slug: string }[]) => order.map((entry) => entry.slug);
    expect(slugs(coop.campaignPlacedGroundOrder([lut, rocky], lut.slug, true, false)))
      .withContext("Rocky Waste is painted first, then Lut Gholein covers the overlap")
      .toEqual([rocky.slug, lut.slug]);
    expect(slugs(coop.campaignPlacedGroundOrder([lut, rocky], rocky.slug, false, false)))
      .withContext("a desert map keeps the fixed seam order")
      .toEqual([lut.slug, rocky.slug]);
    expect(slugs(coop.campaignPlacedGroundOrder([lut, rocky], lut.slug, true, true)))
      .withContext("the Rogue Encampment bridge pair keeps its special order")
      .toEqual([lut.slug, rocky.slug]);
  });
});
