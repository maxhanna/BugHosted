import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent, sanitizeInventoryItem } from "./d2survivors.component";
import { D2_SET_ITEMS, D2_UNIQUE_ITEMS } from "./d2-item-assets.generated";
import { D2_AFFIXES, eligibleAffixes } from "./d2-item-affixes";
import { D2_BASE_ITEM_LOOT } from "./d2-loot-tables.generated";
import {
  d2BaseTc, d2CubeOutputItemLevel, d2GambleItemLevel, d2MaxAffixLevel, d2MonsterTcCap,
  d2RackItemLevel, d2VendorItemLevel, d2ZoneAreaLevel,
} from "./d2-zone-levels";

describe("D2 level-gated loot", () => {
  let fixture: ComponentFixture<D2SurvivorsComponent>;
  let component: D2SurvivorsComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [D2SurvivorsComponent],
      providers: [{
        provide: D2SurvivorsService,
        useValue: new Proxy({
          lobbyMessage$: new Subject(),
          leaderboardUpdated$: new Subject(),
        }, {
          get: (target, property) => property in target
            ? (target as Record<string | symbol, unknown>)[property]
            : () => Promise.resolve([]),
        }),
      }],
    }).compileComponents();
    fixture = TestBed.createComponent(D2SurvivorsComponent);
    component = fixture.componentInstance;
    (component as any).accuracyRoll = () => 0;
    (component as any).blockRoll = () => 99;
  });

  afterEach(() => fixture.destroy());

  function areaIndexFor(name: string): number {
    return (component.currentActDetails.areas ?? []).findIndex((area) => area.name === name);
  }

  it("stores area levels for every difficulty and derives monster mlvl by rank", () => {
    expect(d2ZoneAreaLevel("Blood Moor", "normal")).toBe(1);
    expect(d2ZoneAreaLevel("Cold Plains", "normal")).toBe(2);
    expect(d2ZoneAreaLevel("Catacombs Level 4", "normal")).toBe(12);
    expect(d2ZoneAreaLevel("Blood Moor", "nightmare")).toBe(36);
    expect(d2ZoneAreaLevel("Blood Moor", "hell")).toBe(67);
    expect(d2MonsterTcCap(1)).toBe(3);
    expect(d2MonsterTcCap(5)).toBe(6);
    expect(d2MonsterTcCap(12)).toBe(12);

    (component as any).difficulty = "normal";
    component.currentAct = 1;
    component.currentAreaIndex = areaIndexFor("Blood Moor");
    expect(component.currentArea.areaLevel).toEqual({ normal: 1, nightmare: 36, hell: 67 });
    const regular = (component as any).makeEnemy("normal", false, "fallen");
    const champion = (component as any).makeEnemy("champion", false, "fallen", "champion");
    const unique = (component as any).makeEnemy("boss", false, "fallen");
    expect(regular.mlvl).toBe(1);
    expect(champion.mlvl).toBe(3);
    expect(unique.mlvl).toBe(4);
    expect((component as any).monsterMlvl({ kind: "boss", campaignBoss: true, species: "andariel" })).toBe(12);

    component.currentAreaIndex = areaIndexFor("Catacombs Level 4");
    expect((component as any).monsterMlvl({ kind: "normal", species: "fallen" })).toBe(12);
    expect((component as any).monsterMlvl({ kind: "champion", species: "fallen" })).toBe(14);
    expect((component as any).monsterMlvl({ kind: "boss", species: "fallen" })).toBe(15);
    expect((component as any).monsterMlvl({ kind: "boss", campaignBoss: true, species: "andariel" })).toBe(12);
  });

  it("ships base qlvl/TC, named qlvl/reqLvl and affix level/reqLvl data", () => {
    expect(D2_BASE_ITEM_LOOT["short sword"]).toEqual({ qlvl: 1, tc: 3, reqLvl: D2_BASE_ITEM_LOOT["short sword"].reqLvl, magicLvl: 0 });
    expect(D2_BASE_ITEM_LOOT["circlet"].magicLvl).toBe(3);
    expect(D2_BASE_ITEM_LOOT["short staff"].magicLvl).toBe(1);
    expect(D2_BASE_ITEM_LOOT["broad sword"].qlvl).toBe(15);
    expect(D2_BASE_ITEM_LOOT["broad sword"].tc).toBe(15);
    expect(D2_BASE_ITEM_LOOT["leather armor"].qlvl).toBe(3);
    expect(D2_BASE_ITEM_LOOT["ring mail"].qlvl).toBe(11);
    expect(D2_BASE_ITEM_LOOT["ring mail"].tc).toBe(12);
    expect(D2_BASE_ITEM_LOOT["chain mail"].qlvl).toBe(15);
    expect(D2_BASE_ITEM_LOOT["archon plate"].qlvl).toBe(84);
    expect(d2BaseTc(1)).toBe(3);
    expect(d2BaseTc(84)).toBe(84);

    const biggin = D2_UNIQUE_ITEMS.find((item) => item.name === "Biggin's Bonnet")!;
    const tarnhelm = D2_UNIQUE_ITEMS.find((item) => item.name === "Tarnhelm")!;
    const nagelring = D2_UNIQUE_ITEMS.find((item) => item.name === "Nagelring")!;
    const soj = D2_UNIQUE_ITEMS.find((item) => item.name === "The Stone of Jordan")!;
    expect([biggin.qlvl, biggin.reqLvl]).toEqual([4, 3]);
    expect([tarnhelm.qlvl, tarnhelm.reqLvl]).toEqual([20, 15]);
    expect([nagelring.qlvl, nagelring.reqLvl]).toEqual([10, 7]);
    expect([soj.qlvl, soj.reqLvl]).toEqual([39, 29]);
    expect(D2_SET_ITEMS.every((item) => item.qlvl >= 0 && item.reqLvl >= 1)).toBeTrue();
    expect(D2_AFFIXES.every((affix) => affix.affixLevel === affix.level && affix.qlvl === affix.level && affix.reqLvl >= 1)).toBeTrue();
    expect(eligibleAffixes({ name: "Leather Armor", slot: "armor", equipmentType: "body" }, 5)
      .every((affix) => affix.affixLevel <= 5)).toBeTrue();
  });

  it("only rolls base items whose TC and qlvl fit the monster level", () => {
    spyOn(component as any, "rollSocketableDrop").and.returnValue(null);
    for (let roll = 0; roll < 200; roll += 1) {
      const item = (component as any).randomItem(1);
      const base = D2_BASE_ITEM_LOOT[item.baseName.toLowerCase()];
      expect(base.tc).toBeLessThanOrEqual(3);
      expect(base.qlvl).toBeLessThanOrEqual(1);
      expect(["Broad Sword", "Archon Plate", "Chain Mail"]).not.toContain(item.baseName);
    }
    for (let roll = 0; roll < 200; roll += 1) {
      const item = (component as any).randomItem(12);
      const base = D2_BASE_ITEM_LOOT[item.baseName.toLowerCase()];
      expect(base.tc).toBeLessThanOrEqual(12);
      expect(base.qlvl).toBeLessThanOrEqual(12);
      expect(["Broad Sword", "Archon Plate", "Chain Mail"]).not.toContain(item.baseName);
    }
  });

  it("gates named templates by mlvl and falls back to a failed-unique rare", () => {
    const pick = (mlvl: number, baseName: string) => (component as any)
      .randomNamedItem(D2_UNIQUE_ITEMS, undefined, { mlvl, baseName });
    expect(pick(5, "Cap")?.name).toBe("Biggin's Bonnet");
    expect(pick(5, "Skull Cap")).toBeUndefined();
    expect(pick(12, "Ring")?.name).toBe("Nagelring");
    expect(pick(12, "Ring Mail")).toBeUndefined();
    expect(pick(12, "Leather Armor")).toBeUndefined();

    spyOn(component as any, "rollSocketableDrop").and.returnValue(null);
    // Unique roll on a Skull Cap at Cold Plains' unique mlvl 5: Tarnhelm (qlvl 20) is blocked.
    const values = [0.99, 18.5 / 29, 0.001, 0.5];
    let call = 0;
    spyOn(Math, "random").and.callFake(() => values[Math.min(call++, values.length - 1)]);
    const item = (component as any).randomItem(5) as any;
    expect(item.baseName).toBe("Skull Cap");
    expect(item.rarity).toBe("rare");
    expect(item.failedUnique).toBeTrue();
    expect(item.durability.max).toBeGreaterThan(0);
    expect(item.durability.max % 3).toBe(0);
    expect(item.durability.current).toBe(item.durability.max);
  });

  it("allows Biggin's Bonnet and Nagelring while blocking The Stone of Jordan by mlvl", () => {
    spyOn(component as any, "rollSocketableDrop").and.returnValue(null);
    let sequence = [0.99, 17.5 / 29, 0.001, 0.5];
    let call = 0;
    const randomSpy = spyOn(Math, "random").and.callFake(() => sequence[Math.min(call++, sequence.length - 1)]);
    const biggin = (component as any).randomItem(5);
    expect(biggin.name).toBe("Biggin's Bonnet");
    expect(biggin.requiredLevel).toBe(3);

    call = 0;
    sequence = [0.01, 0.01, 0.001, 0.5];
    randomSpy.and.callFake(() => sequence[Math.min(call++, sequence.length - 1)]);
    const ring = (component as any).randomItem(12);
    expect(ring.name).toBe("Nagelring");
    expect(ring.requiredLevel).toBe(7);
    expect(ring.ilvl).toBe(12);
    expect(ring.name).not.toContain("Stone of Jordan");
  });

  it("stamps runtime ilvl and uses the D2 affix-level formula", () => {
    spyOn(component as any, "rollSocketableDrop").and.returnValue(null);
    const monsterDrop = (component as any).randomItem(12);
    expect(monsterDrop.ilvl).toBe(12);
    const chestDrop = (component as any).randomItem(18, 12);
    expect(chestDrop.ilvl).toBe(12);
    const namedRing = (component as any).createNamedItem(
      D2_UNIQUE_ITEMS.find((item) => item.name === "Nagelring")!,
      "unique",
      undefined,
      12,
    );
    expect(namedRing.ilvl).toBe(12);
    expect(sanitizeInventoryItem(namedRing)?.ilvl).toBe(12);
    expect(sanitizeInventoryItem({ ...namedRing, qlvl: 39 })?.qlvl).toBe(39);

    expect(d2MaxAffixLevel(10, 24, 3)).toBe(27);
    expect(d2MaxAffixLevel(10, 24, 0)).toBe(12);
    expect(d2MaxAffixLevel(85, 84, 0)).toBe(71);
    expect(d2RackItemLevel(85)).toBe(84);
    expect(d2RackItemLevel(10)).toBe(9);
    expect(d2VendorItemLevel(20, 1, "normal")).toBe(12);
    expect(d2VendorItemLevel(20, 3, "normal")).toBe(25);
    expect(d2VendorItemLevel(50, 5, "normal")).toBe(45);
    expect(d2GambleItemLevel(30, 0)).toBe(25);
    expect(d2GambleItemLevel(30, 0.999)).toBe(34);
    expect(d2CubeOutputItemLevel(30, 60)).toBe(45);
  });

  it("uses an item's own ilvl for its socket cap", () => {
    const sword = { id: "ilvl-sword", name: "Broad Sword", baseName: "Broad Sword", rarity: "normal", slot: "weapon", ilvl: 25 } as any;
    expect(component.socketQuestCapacity(sword)).toBe(3);
    sword.ilvl = 26;
    expect(component.socketQuestCapacity(sword)).toBe(4);
  });
});
