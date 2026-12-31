import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import { D2_WORLDS_BY_AREA } from "./d2-worlds.generated";

/**
 * Great Marsh has one map. A waypoint arrival must put it in the same place
 * as the walk from Spider Forest, or the same ground looks different from the
 * two entrances.
 */

const ASSET_ROOTS = ["assets/", "/assets/", "base/assets/", "/base/assets/"];

interface Layout {
  walkable: { x: number; y: number; halfWidth: number; halfHeight: number };
  spawn: { x: number; y: number };
  instances: unknown[];
  backdropWidth: number;
  backdropHeight: number;
}

function absolute(relative: string, root: string): string {
  return `${root}${relative.replace(/^assets\//, "")}`;
}

async function fetchLayout(relative: string): Promise<Layout> {
  let failure = "";
  for (const root of ASSET_ROOTS) {
    try {
      const response = await fetch(absolute(relative, root));
      if (!response.ok) {
        failure = `HTTP ${response.status}`;
        continue;
      }
      return await response.json() as Layout;
    } catch (error) {
      failure = String(error);
    }
  }
  throw new Error(`Could not read ${relative} from any asset root (${failure})`);
}

function areaIndexFor(component: D2SurvivorsComponent, name: string): number {
  return (component.currentActDetails.areas ?? []).findIndex((area) => area.name === name);
}

describe("Great Marsh has the same layout from the waypoint and the walk", () => {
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
    component.currentAct = 3;
  });

  it("keeps the waypoint arrival on the act's walk-chain placement", async () => {
    const coop = component as any;
    const kurast = D2_WORLDS_BY_AREA["Kurast Docks"];
    const spider = D2_WORLDS_BY_AREA["Spider Forest"];
    const marsh = D2_WORLDS_BY_AREA["Great Marsh"];
    const flayer = D2_WORLDS_BY_AREA["Flayer Jungle"];
    const [kurastLayout, spiderLayout, marshLayout, flayerLayout] = await Promise.all([
      fetchLayout(kurast.layout),
      fetchLayout(spider.layout),
      fetchLayout(marsh.layout),
      fetchLayout(flayer.layout),
    ]);

    // A blank mask keeps this check about placement, not the wall art. The
    // dimensions still match each map, so the seam gates can be cut.
    const blank = (layout: Layout) => ({
      width: Math.round(layout.backdropWidth),
      height: Math.round(layout.backdropHeight),
      blocked: new Uint8Array(Math.round(layout.backdropWidth) * Math.round(layout.backdropHeight)),
    });

    const reset = (): void => {
      coop.campaignWorlds.clear();
      coop.campaignWorldOffsets.clear();
      coop.campaignSeamGates.clear();
      coop.campaignDoorPoints.clear();
      coop.campaignDoorShares.clear();
      coop.campaignReachableFloors.clear();
      coop.campaignSeamCorridors.clear();
      coop.campaignRecentDepartures.clear();
      coop.campaignPrebakeSlugs = new Set([kurast.slug, spider.slug, marsh.slug, flayer.slug]);
      coop.campaignPrebakeArea = "";
      coop.campaignActPlacementsReady = false;
      coop.campaignWaypointLayoutArea = "";
      coop.runActive = true;
      coop.campaignVictory = false;
      coop.actTransitionReady = false;
      coop.campaignWorlds.set(kurast.slug, {
        ground: new Image(), collision: blank(kurastLayout), layout: kurastLayout,
      });
      coop.campaignWorlds.set(spider.slug, {
        ground: new Image(), collision: blank(spiderLayout), layout: spiderLayout,
      });
      coop.campaignWorlds.set(marsh.slug, {
        ground: new Image(), collision: blank(marshLayout), layout: marshLayout,
      });
      coop.campaignWorlds.set(flayer.slug, {
        ground: new Image(), collision: blank(flayerLayout), layout: flayerLayout,
      });
      // The chain continues past Great Marsh. These maps do not change its
      // offset, but the chain needs a layout and a mask for each leg.
      const dummyLayout: Layout = {
        walkable: { x: 500, y: 300, halfWidth: 500, halfHeight: 300 },
        spawn: { x: 100, y: 100 },
        instances: [],
        backdropWidth: 1000,
        backdropHeight: 600,
      };
      for (const name of ["Lower Kurast", "Kurast Bazaar", "Upper Kurast", "Kurast Causeway", "Travincal"]) {
        const entry = D2_WORLDS_BY_AREA[name];
        coop.campaignWorlds.set(entry.slug, {
          ground: new Image(), collision: blank(dummyLayout), layout: dummyLayout,
        });
      }
    };
    spyOn(coop, "draw");

    // A waypoint arrival is a fresh entrance into the act.
    reset();
    component.currentAreaIndex = areaIndexFor(component, "Great Marsh");
    // The seam pass may already have put the fresh map at the origin before
    // the chain is laid. The waypoint arrival must still ignore that offset.
    coop.campaignWorldOffsets.set(marsh.slug, { x: 0, y: 0 });
    coop.campaignWaypointLayoutArea = "Great Marsh";
    coop.tryPlaceCampaignWalkChain();
    expect(coop.campaignWaypointLayoutArea).toBe("");
    const fromWaypoint = coop.campaignWorldOffsets.get(marsh.slug) as { x: number; y: number } | undefined;
    expect(fromWaypoint).withContext("the waypoint laid Great Marsh").toBeDefined();
    expect(Math.hypot(fromWaypoint!.x, fromWaypoint!.y)).withContext("Great Marsh is not at the origin").toBeGreaterThan(1);
    const arrival = coop.playerWorldPosition() as { x: number; y: number };
    const stoneWorldPoint = coop.waypointWorldPoint() as { x: number; y: number };
    expect(Math.hypot(arrival.x - stoneWorldPoint.x, arrival.y - stoneWorldPoint.y))
      .withContext("the waypoint arrival stands on its stone").toBeLessThan(0.001);

    // The walk from Spider Forest lays the same chain from the same root.
    reset();
    component.currentAreaIndex = areaIndexFor(component, "Spider Forest");
    coop.tryPlaceCampaignWalkChain();
    const fromWalk = coop.campaignWorldOffsets.get(marsh.slug) as { x: number; y: number } | undefined;
    expect(fromWalk).withContext("the walk laid Great Marsh").toBeDefined();
    expect(Math.hypot(fromWalk!.x - fromWaypoint!.x, fromWalk!.y - fromWaypoint!.y))
      .withContext("both entrances use the same placement").toBeLessThan(0.001);

    const expectBridgeJoin = (): void => {
      const bridgeEnd = coop.campaignImagePointToWorldFor(kurast, 6068, 1431) as { x: number; y: number };
      const forestWay = coop.campaignWayImageToward(spider, "Kurast Docks") as { x: number; y: number } | null;
      expect(forestWay).withContext("the forest pins its seam on the stone path landing").toEqual({ x: 3250, y: 8290 });
      const forestMouth = coop.campaignImagePointToWorldFor(spider, forestWay!.x, forestWay!.y) as { x: number; y: number };
      expect(Math.hypot(bridgeEnd.x - forestMouth.x, bridgeEnd.y - forestMouth.y))
        .withContext("the docks bridge ends on the forest path edge").toBeLessThan(0.01);
    };
    expectBridgeJoin();

    reset();
    component.currentAreaIndex = areaIndexFor(component, "Kurast Docks");
    coop.tryPlaceCampaignWalkChain();
    expectBridgeJoin();

    // The waypoint stone must stay inside the map at that placement.
    component.currentAreaIndex = areaIndexFor(component, "Great Marsh");
    const stoneWorld = coop.waypointWorldPoint() as { x: number; y: number } | null;
    expect(stoneWorld).withContext("Great Marsh has a waypoint").not.toBeNull();
    const stone = coop.campaignWorldPointToImage(stoneWorld!.x, stoneWorld!.y) as { x: number; y: number } | null;
    expect(stone).not.toBeNull();
    expect(stone!.x).toBeGreaterThan(0);
    expect(stone!.y).toBeGreaterThan(0);
    expect(stone!.x).toBeLessThan(marshLayout.backdropWidth);
    expect(stone!.y).toBeLessThan(marshLayout.backdropHeight);
  });
});
