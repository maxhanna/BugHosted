import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import { D2_WORLDS_BY_AREA } from "./d2-worlds.generated";

describe("tmp offset", () => {
  it("logs stony offset", async () => {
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
    const component = TestBed.createComponent(D2SurvivorsComponent).componentInstance;
    const coop = component as any;
    component.currentAct = 1;
    component.currentAreaIndex = 1;
    component.currentAreaIndex = (component.currentActDetails.areas ?? [])
      .findIndex((area: any) => area.name === "Stony Field");
    coop.runActive = true;
    for (const name of ["Rogue Encampment", "Blood Moor", "Cold Plains", "Stony Field"]) {
      const entry = D2_WORLDS_BY_AREA[name];
      const layout = await (await fetch(entry.layout)).json();
      coop.campaignWorlds.set(entry.slug, {
        ground: new Image(),
        layout,
        collision: { width: 64, height: 64, blocked: new Uint8Array(4096) },
      });
      coop.campaignDoorPoints.set(entry.slug, { x: layout.walkable.x, y: layout.walkable.y });
    }
    coop.campaignAreaDoorShare = () => undefined;
    coop.campaignWorldOffsets.clear();
    coop.campaignSeamCorridors.clear();
    coop.campaignSeamGates.clear();
    coop.campaignDoorPoints.clear();
    coop.campaignDoorShares.clear();
    coop.campaignReachableFloors.clear();
    coop.campaignPrebakeArea = "";
    coop.campaignActPlacementsReady = false;
    const report: any = { area: component.currentArea.name };
    for (const name of ["Rogue Encampment", "Blood Moor", "Cold Plains", "Stony Field"]) {
      component.currentAreaIndex = (component.currentActDetails.areas ?? [])
        .findIndex((area: any) => area.name === name);
      coop.placeCampaignSeams(false);
    }
    component.currentAreaIndex = (component.currentActDetails.areas ?? [])
      .findIndex((area: any) => area.name === "Stony Field");
    report.offsetList = [...coop.campaignWorldOffsets];
    component.currentAreaIndex = (component.currentActDetails.areas ?? [])
      .findIndex((area: any) => area.name === "Rogue Encampment");
    report.debugFlags = {
      runActive: coop.runActive, victory: coop.campaignVictory, ready: coop.actTransitionReady,
      forward: coop.campaignWalkSeamForward(), back: coop.campaignWalkSeamBack(),
      door: coop.campaignDoorPoints.get("a1-rogue-encampment"),
      world: !!coop.campaignWorlds.get("a1-blood-moor"),
      assets: Object.keys(coop.campaignWorlds.get("a1-blood-moor") ?? {}),
    };
    const realShare = coop.campaignAreaDoorShare.bind(coop);
    coop.placeCampaignSeams(false);
    report.afterDirect = [...coop.campaignWorldOffsets];
    component.currentAreaIndex = (component.currentActDetails.areas ?? [])
      .findIndex((area: any) => area.name === "Stony Field");
    for (const [slug, offset] of coop.campaignWorldOffsets) report[slug] = offset;
    const entry = D2_WORLDS_BY_AREA["Stony Field"];
    report.way = coop.campaignImagePointToWorldFor(entry, 6528, 616);
    report.seedCell = coop.campaignImagePointToWorldFor(entry, 7152, 1728);
    report.targetImage = coop.campaignWorldPointToImageFor(entry, -3915 - (coop.campaignWorldOffsets.get(entry.slug)?.x ?? 0), -7211 - (coop.campaignWorldOffsets.get(entry.slug)?.y ?? 0));
    report.targetCell = {
      x: (report.targetImage as any).x,
      y: (report.targetImage as any).y,
    };
    const stony = coop.campaignWorlds.get(entry.slug);
    report.ways = stony.layout.ways;
    report.doors = coop.campaignDoorHits().map((door: any) => ({ area: door.area, x: Math.round(door.x), y: Math.round(door.y), label: door.label }));
    console.log("TMP_OFFSET:" + JSON.stringify(report));
    expect(report).toBeTruthy();
  }, 120000);
});
