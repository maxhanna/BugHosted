import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import { D2_TOWN_NPC_ART } from "./d2-town-npcs.generated";
import {
  DEFAULT_GAMBLE_CONFIG,
  createGambleStock,
  d2GambleBasePrice,
  gambleBasePool,
  rollGambleRarity,
  seededGambleRng,
  type GambleConfig,
  type GambleOffer,
} from "./d2-gamble";

describe("Town gambler service", () => {
  it("keeps stock deterministic for a given seed", () => {
    const a = createGambleStock(30, { act: 1, npc: "gheed", seed: 12345 });
    const b = createGambleStock(30, { act: 1, npc: "gheed", seed: 12345 });
    expect(a).toEqual(b);
    expect(a.length).toBe(DEFAULT_GAMBLE_CONFIG.offerCount);
    for (const offer of a) {
      expect(offer.baseItemId).toBeTruthy();
      expect(offer.displayName).toBeTruthy();
      expect(offer.basePrice).toBeGreaterThanOrEqual(100);
      expect(offer.slotId).toContain("gheed");
      expect(offer.seed).toBeGreaterThanOrEqual(0);
      expect("item" in offer).withContext("stock offers carry no generated item").toBeFalse();
      expect("stats" in offer).withContext("stock offers leak no stats").toBeFalse();
    }
  });

  it("changes stock for a new manual refresh seed", () => {
    const first = createGambleStock(25, { act: 2, npc: "elzix", seed: 100 });
    const second = createGambleStock(25, { act: 2, npc: "elzix", seed: 101 });
    expect(first).not.toEqual(second);
  });

  it("gates bases and item level by character level, not area level", () => {
    const low = createGambleStock(1, { seed: 7 });
    for (const offer of low) {
      expect(offer.rolledIlvl).toBeLessThanOrEqual(5);
      expect(offer.rolledIlvl).toBeGreaterThanOrEqual(1);
      const base = gambleBasePool(1, offer.rolledIlvl).find((entry) => entry.baseId === offer.baseItemId);
      expect(base).withContext("offered base is in the clvl pool").toBeTruthy();
      expect(base!.reqLvl).toBeLessThanOrEqual(1);
      expect(base!.qlvl).toBeLessThanOrEqual(offer.rolledIlvl);
    }
    expect(low.some((offer) => /broad sword|plate|war staff/i.test(offer.displayName)))
      .withContext("high-requirement bases do not flood a level 1 character").toBeFalse();

    const high = createGambleStock(90, { seed: 7 });
    for (const offer of high) {
      expect(offer.rolledIlvl).toBeGreaterThanOrEqual(85);
      expect(offer.rolledIlvl).toBeLessThanOrEqual(94);
    }
  });

  it("uses a deterministic clamped base price", () => {
    const price = d2GambleBasePrice("short sword", 10);
    expect(price).toBe(d2GambleBasePrice("short sword", 10));
    expect(price).toBeGreaterThanOrEqual(100);
    const capped = d2GambleBasePrice("short sword", 999);
    expect(capped).toBeGreaterThanOrEqual(100);
    expect(capped).toBeLessThanOrEqual(75_000);
    expect(d2GambleBasePrice("", 1)).toBeGreaterThanOrEqual(100);
  });

  it("rolls rarity according to weights over many samples", () => {
    const config: GambleConfig = {
      ...DEFAULT_GAMBLE_CONFIG,
      rarityWeights: { unique: 1, set: 2, rare: 15, magic: 72, normal: 10 },
    };
    const rng = seededGambleRng(98765);
    const counts: Record<string, number> = { unique: 0, set: 0, rare: 0, magic: 0, normal: 0 };
    const samples = 20_000;
    for (let index = 0; index < samples; index += 1) {
      counts[rollGambleRarity(config.rarityWeights, rng)] += 1;
    }
    expect(counts["unique"] / samples).toBeCloseTo(0.01, 2);
    expect(counts["set"] / samples).toBeCloseTo(0.02, 2);
    expect(counts["rare"] / samples).toBeCloseTo(0.15, 2);
    expect(counts["magic"] / samples).toBeCloseTo(0.72, 2);
    expect(counts["normal"] / samples).toBeCloseTo(0.10, 2);
  });
});

describe("Town gambler component", () => {
  async function createComponent(): Promise<any> {
    await TestBed.configureTestingModule({
      imports: [D2SurvivorsComponent],
      providers: [{
        provide: D2SurvivorsService,
        useValue: new Proxy({ lobbyMessage$: new Subject(), leaderboardUpdated$: new Subject() }, {
          get: (source, property) => property in source
            ? (source as Record<string | symbol, unknown>)[property]
            : () => Promise.resolve([]),
        }),
      }],
    }).compileComponents();
    const component = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
    spyOn(component, "playGoldSound");
    spyOn(component, "persistRunProgress");
    component.activeTab = "run";
    component.runActive = true;
    component.playerGold = 5000;
    return component;
  }

  function makeOffer(overrides: Partial<GambleOffer> = {}): GambleOffer {
    return {
      slotId: "gamble-test-ring",
      baseItemId: "ring",
      displayName: "Ring",
      basePrice: 500,
      rolledIlvl: 20,
      seed: 1,
      ...overrides,
    };
  }

  it("selects each act's gambler and swaps Nihlathak for Anya after rescue", async () => {
    const coop = await createComponent();
    spyOnProperty(coop, "currentArea", "get").and.returnValue({ safe: true, name: "Town" } as any);
    const questDone = spyOn(coop, "questCompletedInDifficulty").and.returnValue(false);
    const names: Record<number, string> = { 1: "Gheed", 2: "Elzix", 3: "Alkor", 4: "Jamella" };
    for (const [act, name] of Object.entries(names)) {
      coop.currentAct = Number(act);
      expect(coop.currentGamblerConfig?.name).toBe(name);
      expect(coop.townGamblerName).toBe(name);
      expect(D2_TOWN_NPC_ART[coop.currentGamblerConfig!.slug]).withContext(`${name} sprite art`).toBeTruthy();
    }
    coop.currentAct = 5;
    expect(coop.currentGamblerConfig?.name).toBe("Nihlathak");
    expect(D2_TOWN_NPC_ART["nihlathak"]).toBeTruthy();
    questDone.and.callFake((id: string) => id === "anya");
    expect(coop.currentGamblerConfig?.name).toBe("Anya");
    expect(D2_TOWN_NPC_ART["anya"]).toBeTruthy();
  });

  it("shares Jamella's single sprite and shows the Gamble entry on the healer dialog", async () => {
    const coop = await createComponent();
    spyOnProperty(coop, "currentArea", "get").and.returnValue({ safe: true, name: "Pandemonium Fortress" } as any);
    coop.currentAct = 4;
    expect(coop.gamblerSharesHealerSprite).withContext("Jamella heals and gambles from one sprite").toBeTrue();
    coop.currentAct = 1;
    expect(coop.gamblerSharesHealerSprite).toBeFalse();
  });

  it("does not take gold when the pack is full", async () => {
    const coop = await createComponent();
    const offer = makeOffer();
    coop.gambleStock = [offer];
    coop.playerGold = offer.basePrice;
    coop.sanctuaryGold = offer.basePrice;
    coop.gambleConfig = { ...DEFAULT_GAMBLE_CONFIG, rarityWeights: { unique: 0, set: 0, rare: 0, magic: 1, normal: 0 } };
    coop.gambleRng = () => 0.5;
    spyOn(coop, "findInventoryPlacement").and.returnValue(-1);
    const add = spyOn(coop, "addInventoryItem");

    const result = coop.buyGambleOffer(offer);

    expect(result.ok).toBeFalse();
    expect(result.reason).toBe("inventory-full");
    expect(result.goldSpent).toBe(0);
    expect(coop.playerGold).toBe(offer.basePrice);
    expect(coop.sanctuaryGold).toBe(offer.basePrice);
    expect(add).not.toHaveBeenCalled();
    expect(coop.gambleStock).toContain(offer);
  });

  it("does not take gold when the player lacks enough gold", async () => {
    const coop = await createComponent();
    const offer = makeOffer({ basePrice: 700 });
    coop.gambleStock = [offer];
    coop.playerGold = 699;
    coop.sanctuaryGold = 699;
    spyOn(coop, "findInventoryPlacement").and.returnValue(0);
    const add = spyOn(coop, "addInventoryItem");

    const result = coop.buyGambleOffer(offer);

    expect(result.ok).toBeFalse();
    expect(result.reason).toBe("insufficient-gold");
    expect(result.goldSpent).toBe(0);
    expect(coop.playerGold).toBe(699);
    expect(add).not.toHaveBeenCalled();
    expect(coop.gambleStock).toContain(offer);
  });

  it("rolls rarity and affixes at purchase, deducts gold, and consumes the offer", async () => {
    const coop = await createComponent();
    const offer = makeOffer({ basePrice: 500, rolledIlvl: 20 });
    coop.gambleStock = [offer];
    coop.playerGold = 1200;
    coop.sanctuaryGold = 1200;
    coop.gambleConfig = { ...DEFAULT_GAMBLE_CONFIG, rarityWeights: { unique: 0, set: 0, rare: 0, magic: 1, normal: 0 } };
    coop.gambleRng = () => 0.5;

    const result = coop.buyGambleOffer(offer);

    expect(result.ok).toBeTrue();
    expect(result.goldSpent).toBe(500);
    expect(result.item).toBeTruthy();
    expect(result.item.rarity).toBe("magic");
    expect(result.item.baseName?.toLowerCase() ?? result.item.name.toLowerCase()).toContain("ring");
    expect(result.item.identified).toBeTrue();
    expect(result.item.affixes?.length ?? 0).toBeGreaterThan(0);
    expect(result.item.ilvl).toBe(20);
    expect(coop.playerGold).toBe(700);
    expect(coop.sanctuaryGold).toBe(700);
    expect(coop.gambleStock).not.toContain(offer);
    expect(coop.inventory.some((item: any) => item?.id === result.item.id)).toBeTrue();
  });

  it("charges refresh gold, changes stock, and keeps state on an unaffordable refresh", async () => {
    const coop = await createComponent();
    spyOnProperty(coop, "currentGamblerConfig", "get").and.returnValue({ slug: "gheed", name: "Gheed" } as any);
    spyOn(coop, "toggleInventory");
    coop.gambleConfig = { ...DEFAULT_GAMBLE_CONFIG, refreshCost: 250 };
    coop.gambleRng = seededGambleRng(11);
    coop.playerGold = 1000;
    coop.sanctuaryGold = 1000;

    coop.openGambleShop();
    const before = coop.gambleStock.map((offer: GambleOffer) => offer.slotId);
    expect(before.length).toBe(coop.gambleConfig.offerCount);

    const refreshed = coop.refreshGambleStock();
    expect(refreshed.ok).toBeTrue();
    expect(refreshed.goldSpent).toBe(250);
    expect(coop.playerGold).toBe(750);
    expect(coop.gambleStock.map((offer: GambleOffer) => offer.slotId)).not.toEqual(before);

    coop.playerGold = 100;
    coop.sanctuaryGold = 100;
    const kept = coop.gambleStock.map((offer: GambleOffer) => offer.slotId);
    const denied = coop.refreshGambleStock();
    expect(denied.ok).toBeFalse();
    expect(denied.reason).toBe("insufficient-gold");
    expect(denied.goldSpent).toBe(0);
    expect(coop.playerGold).toBe(100);
    expect(coop.gambleStock.map((offer: GambleOffer) => offer.slotId)).toEqual(kept);
  });

  it("refreshes wares for free by default", async () => {
    const coop = await createComponent();
    spyOnProperty(coop, "currentGamblerConfig", "get").and.returnValue({ slug: "gheed", name: "Gheed" } as any);
    spyOn(coop, "toggleInventory");
    expect(DEFAULT_GAMBLE_CONFIG.refreshCost).toBe(0);
    expect(coop.gambleRefreshCost).toBe(0);
    coop.gambleRng = seededGambleRng(11);
    coop.playerGold = 0;
    coop.sanctuaryGold = 0;
    coop.openGambleShop();
    const before = coop.gambleStock.map((offer: GambleOffer) => offer.slotId);
    const refreshed = coop.refreshGambleStock();
    expect(refreshed.ok).toBeTrue();
    expect(refreshed.goldSpent).toBe(0);
    expect(coop.playerGold).toBe(0);
    expect(coop.gambleStock.map((offer: GambleOffer) => offer.slotId)).not.toEqual(before);
    expect(coop.gambleMessage).toBe("Wares refreshed.");
  });
});
