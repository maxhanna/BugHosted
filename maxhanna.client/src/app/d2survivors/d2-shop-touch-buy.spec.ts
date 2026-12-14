import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("A shelf's touch Buy button", () => {
  async function createComponent(touch: boolean): Promise<any> {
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
    spyOn(component, "coarsePointerDevice").and.returnValue(touch);
    spyOn(component, "playGoldSound");
    spyOn(component, "persistRunProgress");
    component.playerGold = 5000;
    return component;
  }

  it("buys the ware a tap picked on the healer's shelf", async () => {
    const coop = await createComponent(true);
    coop.healerStock = [{
      id: "healer-touch", name: "Minor Mana Potion", price: 40,
      kind: "potion", potion: "mana", desc: "A small blue flask.",
    }];
    const offer = coop.healerStock[0];

    // No pick, no button: the shelf stays as it is.
    coop.selectedHealerOffer = null;
    expect(coop.showsHealerBuyButton).toBeFalse();

    // The tap picks the ware up, and the button is what buys it.
    coop.selectHealerOffer(offer);
    expect(coop.showsHealerBuyButton).toBeTrue();
    coop.buySelectedHealerWare();
    expect(coop.playerGold).withContext("the pick is paid for").toBe(5000 - 40);
  });

  it("buys the ware a tap picked on the blacksmith's shelf", async () => {
    const coop = await createComponent(true);
    const offer = {
      id: "forge-touch", name: "Buckler", price: 300, kind: "item",
      item: { id: "buckler", name: "Buckler", baseName: "Buckler", rarity: "normal", slot: "offhand" },
    };
    coop.blacksmithStock = [offer];

    coop.selectedBlacksmithOffer = null;
    expect(coop.showsBlacksmithBuyButton).toBeFalse();
    coop.selectBlacksmithOffer(offer);
    expect(coop.showsBlacksmithBuyButton).toBeTrue();
    const buy = spyOn(coop, "buyBlacksmithOffer");
    coop.buySelectedBlacksmithWare();
    expect(buy).toHaveBeenCalledWith(offer);
  });

  it("shows no button on a desktop, where a right click already buys", async () => {
    const coop = await createComponent(false);
    coop.healerStock = [{
      id: "healer-desktop", name: "Minor Healing Potion", price: 40,
      kind: "potion", potion: "health", desc: "A small red flask.",
    }];
    coop.blacksmithStock = [{
      id: "forge-desktop", name: "Buckler", price: 300, kind: "item",
      item: { id: "buckler", name: "Buckler", baseName: "Buckler", rarity: "normal", slot: "offhand" },
    }];
    coop.selectedHealerOffer = coop.healerStock[0];
    coop.selectedBlacksmithOffer = coop.blacksmithStock[0];

    expect(coop.showsHealerBuyButton).toBeFalse();
    expect(coop.showsBlacksmithBuyButton).toBeFalse();
  });
});
