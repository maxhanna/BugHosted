import {
  CAMPAIGN_BOOK_AREAS,
  CAMPAIGN_PANDEMONIUM_AREAS,
  campaignAreaHome,
  campaignBookAreasOf,
  campaignBookCrossActExit,
  campaignBookExitTargets,
  campaignBookFoldedGrounds,
  campaignBookLegs,
  campaignBookRoads,
  campaignBookRoadGrounds,
  campaignBookUnlaidLegs,
} from "./d2-campaign-book";
import {
  CAMPAIGN_ACT_TRANSITIONS,
  CAMPAIGN_AREA_LINKS,
  campaignLinks,
  campaignMainNext,
} from "./d2-campaign-traversal";
import { D2_WORLDS_BY_AREA } from "./d2-worlds.generated";

/** Every map this project lays in an act, by the book's own map of it. */
function actAreas(act: number): Set<string> {
  const areas = new Set<string>();
  for (const area of Object.values(CAMPAIGN_BOOK_AREAS)) {
    if (area.act !== act) continue;
    const home = campaignAreaHome(area);
    if (home) areas.add(home);
  }
  return areas;
}

/** Every map reachable from one area by any way on, doors and walks alike. */
function reachableFrom(start: string): Set<string> {
  const reached = new Set<string>([start]);
  const queue = [start];
  while (queue.length) {
    const from = queue.pop() as string;
    for (const link of campaignLinks(from)) {
      if (reached.has(link.to)) continue;
      reached.add(link.to);
      queue.push(link.to);
    }
  }
  return reached;
}

/** The town each act sets out from. */
function actTown(act: number): string {
  const town = Object.values(CAMPAIGN_BOOK_AREAS).find((area) => area.act === act && area.kind === "town");
  return town ? (campaignAreaHome(town) as string) : "";
}

describe("the campaign's own map of its areas", () => {
  it("reads the book's map of each act, town and boss alike", () => {
    const acts = new Set(Object.values(CAMPAIGN_BOOK_AREAS).map((area) => area.act));
    expect([...acts].sort()).toEqual([1, 2, 3, 4, 5]);
    const kinds = new Set(["town", "surface", "dungeon", "boss_arena", "special"]);
    for (const area of Object.values(CAMPAIGN_BOOK_AREAS)) {
      expect(kinds.has(area.kind)).withContext(`${area.name}'s kind`).toBeTrue();
      if (area.kind === "town") expect(area.waypoint).withContext(`${area.name} is a town`).toBeTrue();
    }
    for (const act of [1, 2, 3, 4, 5]) {
      const towns = Object.values(CAMPAIGN_BOOK_AREAS).filter((area) => area.act === act && area.kind === "town");
      expect(towns.length).withContext(`act ${act} sets out from one town`).toBe(1);
      const boss = Object.values(CAMPAIGN_BOOK_AREAS).filter((area) => area.act === act && area.kind === "boss_arena");
      expect(boss.length).withContext(`act ${act} ends at a boss's ground`).toBeGreaterThan(0);
    }
    // The waypoints the book marks are the towns and the places it says.
    expect(Object.values(CAMPAIGN_BOOK_AREAS).filter((area) => area.waypoint).length).toBeGreaterThan(20);
  });

  it("lays the Flayer Dungeon's three floors as a side branch off the jungle", () => {
    const floors = ["Flayer Dungeon Level 1", "Flayer Dungeon Level 2", "Flayer Dungeon Level 3"];
    for (const floor of floors) {
      const area = CAMPAIGN_BOOK_AREAS[`3|${floor}`];
      expect(area).withContext(`${floor} is in the book`).toBeTruthy();
      expect(campaignAreaHome(area)).withContext(`${floor} has a map`).toBe(floor);
      expect(D2_WORLDS_BY_AREA[floor]).withContext(`${floor} has a world`).toBeTruthy();
    }
    expect(campaignLinks("Flayer Jungle").some((link) => link.to === "Flayer Dungeon Level 1"))
      .withContext("the jungle opens onto the first floor")
      .toBeTrue();
    expect(campaignLinks("Flayer Dungeon Level 2").map((link) => link.to))
      .withContext("the second floor joins both neighbours")
      .toEqual(jasmine.arrayWithExactContents(["Flayer Dungeon Level 1", "Flayer Dungeon Level 3"]));
  });

  it("lays the Halls of the Dead's three floors as a chain from the Dry Hills", () => {
    const floors = ["Halls of the Dead Level 1", "Halls of the Dead Level 2", "Halls of the Dead Level 3"];
    for (const floor of floors) {
      const area = CAMPAIGN_BOOK_AREAS[`2|${floor}`];
      expect(area).withContext(`${floor} is in the book`).toBeTruthy();
      expect(campaignAreaHome(area)).withContext(`${floor} has its own map`)
        .toBe(floor === "Halls of the Dead Level 1" ? "Halls of the Dead" : floor);
      expect(D2_WORLDS_BY_AREA[campaignAreaHome(area) as string])
        .withContext(`${floor} has a world`).toBeTruthy();
    }
    expect(campaignLinks("Halls of the Dead").some((link) => link.to === "Halls of the Dead Level 2" && link.method === "interact"))
      .withContext("the first floor opens onto the second")
      .toBeTrue();
    expect(campaignLinks("Halls of the Dead Level 2").map((link) => link.to))
      .withContext("the second floor joins both neighbours")
      .toEqual(jasmine.arrayWithExactContents(["Halls of the Dead", "Halls of the Dead Level 3"]));
    expect(campaignLinks("Halls of the Dead Level 3").map((link) => link.to))
      .withContext("the third floor leads back to the second")
      .toEqual(jasmine.arrayWithExactContents(["Halls of the Dead Level 2"]));
  });

  it("lays the Maggot Lair's three floors as a chain from the oasis", () => {
    const floors = ["Maggot Lair Level 1", "Maggot Lair Level 2", "Maggot Lair Level 3"];
    for (const floor of floors) {
      const area = CAMPAIGN_BOOK_AREAS[`2|${floor}`];
      expect(area).withContext(`${floor} is in the book`).toBeTruthy();
      expect(campaignAreaHome(area)).withContext(`${floor} has its own map`).toBe(floor === "Maggot Lair Level 1" ? "Maggot Lair" : floor);
      expect(D2_WORLDS_BY_AREA[campaignAreaHome(area) as string])
        .withContext(`${floor} has a world`).toBeTruthy();
    }
    expect(campaignLinks("Maggot Lair").some((link) => link.to === "Maggot Lair Level 2" && link.method === "interact"))
      .withContext("the first floor opens onto the second")
      .toBeTrue();
    expect(campaignLinks("Maggot Lair Level 2").map((link) => link.to))
      .withContext("the second floor joins both neighbours")
      .toEqual(jasmine.arrayWithExactContents(["Maggot Lair", "Maggot Lair Level 3"]));
    expect(campaignLinks("Maggot Lair Level 3").map((link) => link.to))
      .withContext("the third floor leads back to the second")
      .toEqual(jasmine.arrayWithExactContents(["Maggot Lair Level 2"]));
  });

  it("opens every exit onto an area of its own act, or the story's next act", () => {
    for (const area of Object.values(CAMPAIGN_BOOK_AREAS)) {
      for (const label of area.exits) {
        const crosses = campaignBookCrossActExit(area.act, area.name, label);
        if (crosses !== undefined) {
          // A jump between acts is the story's own, not a leg of this act.
          const next = CAMPAIGN_ACT_TRANSITIONS.find((entry) => entry.to === label.replace(/\s*\([^)]*\)\s*$/, ""));
          expect(next).withContext(`${area.name}'s ${label}`).toBeTruthy();
          expect(crosses).toBe(area.act + 1);
          continue;
        }
        const targets = campaignBookExitTargets(area.act, label);
        expect(targets.length).withContext(`${area.name} opens onto ${label}`).toBeGreaterThan(0);
        for (const target of targets) {
          expect(target.act).withContext(`${area.name}'s ${label} stays in act ${area.act}`).toBe(area.act);
          expect(target.name).withContext(`${area.name} opens onto itself`).not.toBe(area.name);
        }
      }
    }
  });

  it("answers every exit with one back", () => {
    for (const area of Object.values(CAMPAIGN_BOOK_AREAS)) {
      for (const label of area.exits) {
        if (campaignBookCrossActExit(area.act, area.name, label) !== undefined) continue;
        for (const target of campaignBookExitTargets(area.act, label)) {
          const back = target.exits.some((backLabel) =>
            campaignBookExitTargets(target.act, backLabel).some((entry) => entry.name === area.name));
          expect(back).withContext(`${area.name} -> ${target.name} has no way back`).toBeTrue();
        }
      }
    }
  });

  it("folds every ground the act's road crosses and this project cannot lay", () => {
    const folded = campaignBookFoldedGrounds();
    for (const act of [1, 2, 3, 4, 5]) {
      for (const ground of campaignBookRoadGrounds(act)) {
        // A road that dives into ground with no map here has to come out the
        // far side, or the act's road stops dead in the middle of the book.
        expect(folded.has(ground))
          .withContext(`${ground} is on act ${act}'s road but has no way out`)
          .toBeTrue();
      }
    }
  });

  it("lays a map for every area of the book it can, and invents none", () => {
    // Template maps built for rooms the book names differently (sewer junctions,
    // the Durance floors, side halls and tomb variants) rather than one book row.
    const extraMaps = new Set([
      "Sewers Level 1", "Durance of Hate Level 1", "Durance of Hate Level 2", "Durance of Hate Level 3",
      "Harem Level 2", "Halls of Anguish", "Halls of Pain",
      "Tal Rasha's Tomb (Kaa)", "Tal Rasha's Tomb (False 1)", "Tal Rasha's Tomb (False 2)",
      "Tal Rasha's Tomb (False 3)", "Tal Rasha's Tomb (False 4)", "Tal Rasha's Tomb (False 5)",
    ]);
    for (const area of Object.keys(D2_WORLDS_BY_AREA)) {
      // The Pandemonium Event's own grounds are this project's, not the book's.
      if (CAMPAIGN_PANDEMONIUM_AREAS[area] !== undefined) continue;
      if (extraMaps.has(area)) continue;
      expect(campaignBookAreasOf(area).length)
        .withContext(`${area} is a map with no ground in the book`)
        .toBeGreaterThan(0);
    }
    // Every map the book gives a home is one this project actually lays.
    for (const area of Object.values(CAMPAIGN_BOOK_AREAS)) {
      const home = campaignAreaHome(area);
      if (!home) continue;
      expect(D2_WORLDS_BY_AREA[home]).withContext(`${home} has no map`).toBeTruthy();
    }
  });

  it("gives every leg its own way on, never two", () => {
    for (const leg of campaignBookLegs()) {
      expect(leg.from).withContext("a leg leaves the area it is listed under").not.toBe(leg.to);
      expect(["walk", "interact"]).toContain(leg.method);
    }
    for (const area of Object.keys(D2_WORLDS_BY_AREA)) {
      const mains = campaignLinks(area).filter((link) => link.main === true);
      expect(mains.length).withContext(`${area} has ${mains.length} ways on`).toBeLessThanOrEqual(1);
      for (const link of mains) expect(link.to).not.toBe(area);
    }
  });

  it("reaches every map of an act from its town, and the town again from the map", () => {
    for (const act of [1, 2, 3, 4, 5]) {
      const town = actTown(act);
      const areas = actAreas(act);
      expect(town).withContext(`act ${act}'s town`).not.toBe("");
      const reached = reachableFrom(town);
      for (const area of areas) {
        expect(reached.has(area)).withContext(`${area} is cut off from ${town}`).toBeTrue();
        // The way back matters as much as the way on: a map whose only way out
        // is a portal leaves the hero stranded the moment it closes.
        expect(reachableFrom(area).has(town)).withContext(`${area} has no way back to ${town}`).toBeTrue();
      }
    }
  });

  it("names every way on the floor, so a door is never a blank", () => {
    for (const from of Object.keys(CAMPAIGN_AREA_LINKS)) {
      for (const link of campaignLinks(from)) {
        expect(link.detail.length).withContext(`${from} -> ${link.to}`).toBeGreaterThan(0);
      }
    }
  });

  it("keeps the unlaid legs to the maps one fixed map per area cannot join", () => {
    const unlaid = campaignBookUnlaidLegs();
    expect(unlaid.length).toBeGreaterThan(0);
    for (const leg of unlaid) {
      expect(leg.reason.length).toBeGreaterThan(0);
      const from = Object.values(CAMPAIGN_BOOK_AREAS).find(
        (area) => area.act === leg.act && area.name === leg.from);
      const to = Object.values(CAMPAIGN_BOOK_AREAS).find(
        (area) => area.act === leg.act && area.name === leg.to);
      expect(from).withContext(`${leg.from} is in act ${leg.act}`).toBeTruthy();
      expect(to).withContext(`${leg.to} is in act ${leg.act}`).toBeTruthy();
      // Both ends are maps this project lays: the leg is out for the map's own
      // sake, not because the ground is missing.
      expect(campaignAreaHome(from!)).toBeTruthy();
      expect(campaignAreaHome(to!)).toBeTruthy();
      expect(campaignLinks(campaignAreaHome(from!) as string)
        .some((link) => link.to === campaignAreaHome(to!)))
        .withContext(`${leg.from} still opens onto ${leg.to}`)
        .toBeFalse();
    }
  });

  it("hangs every ground this project does not lay off ground it does", () => {
    const folded = campaignBookFoldedGrounds();
    for (const area of Object.values(CAMPAIGN_BOOK_AREAS)) {
      if (campaignAreaHome(area)) continue;
      // A road ground is folded into the fields either side of it.
      if (folded.has(area.name)) continue;
      // Anything else is a side branch, and has to hang off ground this
      // project lays, though branches may hang off other branches: a whole
      // road of them with no way onto the maps would be cut off entirely.
      const seen = new Set<string>([area.name]);
      const queue = [area];
      let hangs = false;
      while (queue.length && !hangs) {
        const next = queue.pop() as (typeof area);
        for (const label of next.exits) {
          for (const target of campaignBookExitTargets(next.act, label)) {
            if (campaignAreaHome(target)) {
              hangs = true;
              break;
            }
            if (seen.has(target.name)) continue;
            seen.add(target.name);
            queue.push(target);
          }
          if (hangs) break;
        }
      }
      expect(hangs)
        .withContext(`act ${area.act}'s ${area.name} opens onto no ground this project lays`)
        .toBeTrue();
    }
  });

  it("crosses each way the way the book's own door says", () => {
    const method = (from: string, to: string): string | undefined =>
      campaignLinks(from).find((link) => link.to === to)?.method;
    // The town's red portal is opened, however open the temple's ground is.
    expect(method("Harrogath", "Nihlathak's Temple")).toBe("interact");
    expect(method("Nihlathak's Temple", "Harrogath")).toBe("interact");
    // The sanctuary's bridge is walked up out of the river.
    expect(method("River of Flame", "Chaos Sanctuary")).toBe("walk");
    expect(method("Chaos Sanctuary", "River of Flame")).toBe("walk");
    // An open field's own way out is walked, and a dungeon's is a door.
    expect(method("Rogue Encampment", "Blood Moor")).toBe("walk");
    expect(method("Monastery Gate", "Outer Cloister")).toBe("walk");
    expect(method("Outer Cloister", "Barracks")).toBe("walk");
    expect(method("Barracks", "Outer Cloister")).toBe("walk");
    expect(method("Barracks", "Jail Level 1")).toBe("interact");
    expect(method("Inner Cloister", "Cathedral")).toBe("walk");
    expect(method("Cathedral", "Inner Cloister")).toBe("walk");
    // The monastery's own stairways are taken, never walked: down from the
    // gate's courtyard into the Jail, up out of the Jail into the cloister,
    // and down from the cloister into the Catacombs.
    expect(method("Monastery Gate", "Jail Level 1")).toBe("interact");
    expect(method("Jail Level 1", "Outer Cloister")).toBe("interact");
    expect(method("Outer Cloister", "Catacombs Level 1")).toBe("interact");
    expect(method("Catacombs Level 1", "Outer Cloister")).toBe("interact");
    expect(method("Lut Gholein", "Rocky Waste")).toBe("walk");
    expect(method("Lut Gholein", "Harem")).toBe("interact");
    expect(method("Kurast Docks", "Spider Forest")).toBe("walk");
    expect(method("Travincal", "Durance of Hate")).toBe("interact");
    expect(method("Arreat Summit", "Worldstone Keep")).toBe("interact");
    expect(method("Frozen Tundra", "Ancients' Way")).toBe("interact");
    // An arcane sanctuary and a canyon are joined by a portal, not a rim.
    expect(method("Arcane Sanctuary", "Canyon of the Magi")).toBe("interact");
    // Every leg the book calls a walk leaves a way on: an area that is
    // walked into is walked back out of, doors aside.
    for (const from of Object.keys(CAMPAIGN_AREA_LINKS)) {
      for (const link of campaignLinks(from)) {
        const back = campaignLinks(link.to).find((entry) => entry.to === from);
        expect(back?.method).withContext(`${from} <-> ${link.to}`).toBe(link.method);
      }
    }
  });

  it("walks every act's roads from their starts to a boss, forks and all", () => {
    const bossGrounds = new Set(Object.values(CAMPAIGN_BOOK_AREAS)
      .filter((area) => area.kind === "boss_arena")
      .map((area) => campaignAreaHome(area))
      .filter((home): home is string => !!home));
    for (const act of [1, 2, 3, 4, 5]) {
      const roads = campaignBookRoads(act);
      expect(roads.length).withContext(`act ${act}'s roads`).toBeGreaterThan(0);
      // The act's own road sets out from its town, and every road it forks
      // off is walked leg by leg, with no step across a gap.
      expect(roads[0]?.[0]).withContext(`act ${act} sets out from its town`).toBe(actTown(act));
      const ends: string[] = [];
      for (const road of roads) {
        expect(road.length).withContext(`act ${act}'s road`).toBeGreaterThan(1);
        for (let index = 1; index < road.length; index += 1) {
          const from = road[index - 1] as string;
          const to = road[index] as string;
          expect(campaignLinks(from).some((link) => link.to === to))
            .withContext(`${from} -> ${to} has no way`)
            .toBeTrue();
        }
        ends.push(road[road.length - 1] as string);
      }
      // Every road ends on ground the act's story ends its own way on: the
      // boss's ground, or a dead end the hero turns back from.
      expect(ends.some((end) => bossGrounds.has(end)))
        .withContext(`act ${act} never reaches its boss`)
        .toBeTrue();
    }
    // Act II forks through the town: the palace road sets out from Lut
    // Gholein again once the Amulet is in hand, rather than pretending the
    // act is one straight line to the tomb.
    const actTwo = campaignBookRoads(2);
    expect(actTwo.length).toBe(2);
    expect(actTwo[1]?.[0]).toBe("Lut Gholein");
    expect(actTwo[1]?.slice(-1)[0]).toBe("Tal Rasha's Chamber");
    // Nihlathak's road forks off the town's own, and ends at his ground.
    const actFive = campaignBookRoads(5);
    expect(actFive.length).toBe(2);
    expect(actFive[1]?.[0]).toBe("Harrogath");
    expect(actFive[1]?.slice(-1)[0]).toBe("Halls of Vaught");
  });

  it("leaves the boss's own ground the end of the act's road", () => {
    for (const act of [1, 2, 3, 4, 5]) {
      const road = campaignBookRoads(act)[0] ?? [];
      const boss = road[road.length - 1];
      expect(boss).withContext(`act ${act}'s road ends somewhere`).toBeTruthy();
      expect(D2_WORLDS_BY_AREA[boss]).withContext(`${boss} is not a map`).toBeTruthy();
      expect(campaignMainNext(boss)).withContext(`${boss} leads onward`).toBeUndefined();
      expect(campaignLinks(boss).length).withContext(`${boss} has no way in`).toBeGreaterThan(0);
    }
  });
});
