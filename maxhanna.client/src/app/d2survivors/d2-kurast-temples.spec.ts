import {
  KURAST_TEMPLE_DEFINITIONS,
  buildKurastTemples,
  createDeterministicRng,
  hasKurastTempleQuestTome,
  kurastTempleForArea,
} from "./d2-kurast-temples";
import { campaignLinks } from "./d2-campaign-traversal";
import { D2_WORLDS_BY_AREA } from "./d2-worlds.generated";

const FIXED_PARENTS: Readonly<Record<string, string>> = {
  "Ruined Temple": "Kurast Bazaar",
  "Disused Fane": "Kurast Bazaar",
  "Forgotten Temple": "Upper Kurast",
  "Forgotten Reliquary": "Upper Kurast",
  "Ruined Fane": "Kurast Causeway",
  "Disused Reliquary": "Kurast Causeway",
};

describe("the six Kurast temples", () => {
  it("keeps temple ownership and the quest target off the seed", () => {
    for (const seed of [1, 42, 1337, 4242, 999999]) {
      const temples = buildKurastTemples(seed);
      expect(temples.map((temple) => temple.area).sort())
        .toEqual(Object.keys(FIXED_PARENTS).sort());
      for (const temple of temples) {
        expect(temple.parentArea).withContext(`${temple.area} parent for seed ${seed}`)
          .toBe(FIXED_PARENTS[temple.area]);
        expect(temple.hasQuestTome).withContext(`${temple.area} quest flag for seed ${seed}`)
          .toBe(temple.area === "Ruined Temple");
      }
    }
    expect(hasKurastTempleQuestTome("Ruined Temple")).toBeTrue();
    for (const area of [
      "Disused Fane", "Forgotten Temple", "Forgotten Reliquary", "Ruined Fane", "Disused Reliquary",
    ]) {
      expect(hasKurastTempleQuestTome(area)).withContext(`${area} is quest-free`).toBeFalse();
    }
    expect(kurastTempleForArea("Forgotten Temple")?.hasQuestTome)
      .withContext("seed 1337's Forgotten Temple has no quest tome")
      .toBeFalse();
  });

  it("uses the zone seed only for interior layout and entrance picks", () => {
    const first = buildKurastTemples(1337);
    const second = buildKurastTemples(1337);
    expect(second).toEqual(first);

    const layouts: Record<string, number[]> = {};
    for (let seed = 1; seed <= 64; seed += 1) {
      const temples = buildKurastTemples(seed);
      for (const temple of temples) {
        expect(temple.layoutVariant).toBeGreaterThanOrEqual(0);
        expect(temple.layoutVariant).toBeLessThan(temple.layoutCount);
        (layouts[temple.id] ??= []).push(temple.layoutVariant);
      }
      const zones = ["kurast_bazaar", "upper_kurast", "kurast_causeway"] as const;
      for (const zone of zones) {
        const slots = temples.filter((temple) => temple.parentZone === zone)
          .map((temple) => temple.entranceSlot);
        expect(new Set(slots).size).withContext(`${zone} has one entrance per temple`)
          .toBe(slots.length);
      }
    }
    expect(new Set(layouts["forgotten_temple"])).withContext("Forgotten Temple has two layouts")
      .toEqual(new Set([0, 1]));
  });

  it("pins the causeway pair northwest and southeast", () => {
    const temples = buildKurastTemples(1337);
    const reliquary = temples.find((temple) => temple.id === "disused_reliquary")!;
    const fane = temples.find((temple) => temple.id === "ruined_fane")!;
    expect(reliquary.parentArea).toBe("Kurast Causeway");
    expect(fane.parentArea).toBe("Kurast Causeway");
    expect(reliquary.entranceSlot).toBe("causeway_nw_extension");
    expect(fane.entranceSlot).toBe("causeway_se_roof");
    expect(reliquary.entranceCell.x).toBeLessThan(fane.entranceCell.x);
    expect(reliquary.entranceCell.y).toBeLessThan(fane.entranceCell.y);
    for (const seed of [1, 42, 4242, 999999]) {
      const placed = buildKurastTemples(seed);
      expect(placed.find((temple) => temple.id === "disused_reliquary")!.entranceSlot)
        .toBe("causeway_nw_extension");
      expect(placed.find((temple) => temple.id === "ruined_fane")!.entranceSlot)
        .toBe("causeway_se_roof");
    }
  });

  it("keeps seed 1337's surfaces and every temple world on the fixed links", () => {
    for (const definition of KURAST_TEMPLE_DEFINITIONS) {
      const placement = buildKurastTemples(1337)
        .find((temple) => temple.id === definition.id)!;
      expect(campaignLinks(definition.area).some((link) => link.to === definition.parentArea))
        .withContext(`${definition.area} opens back to ${definition.parentArea}`)
        .toBeTrue();
      expect(campaignLinks(definition.parentArea).some((link) => link.to === definition.area))
        .withContext(`${definition.parentArea} opens onto ${definition.area}`)
        .toBeTrue();
      expect(D2_WORLDS_BY_AREA[definition.area]).withContext(`${definition.area} has a world`)
        .toBeTruthy();
      expect(placement.layoutVariant)
        .withContext(`${definition.area} has a seed-1337 layout`)
        .toBeGreaterThanOrEqual(0);
    }
    const upper = buildKurastTemples(1337).filter((temple) => temple.parentZone === "upper_kurast");
    for (const temple of upper) {
      expect(temple.entranceCell.x).withContext(`${temple.area} is inside Upper Kurast`)
        .toBeGreaterThan(0);
      expect(temple.entranceCell.x).toBeLessThan(80);
      expect(temple.entranceCell.y).toBeGreaterThan(0);
      expect(temple.entranceCell.y).toBeLessThan(64);
    }
    expect(createDeterministicRng(1337).nextInt(2)).toBe(createDeterministicRng(1337).nextInt(2));
  });
});
