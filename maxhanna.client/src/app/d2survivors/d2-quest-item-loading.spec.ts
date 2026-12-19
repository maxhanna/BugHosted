import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2_GROUND_ITEM_ANIMATIONS } from "./d2-item-assets.generated";
import { D2_SCROLL_OF_INIFUSS_ART } from "./d2-scroll-of-inifuss-assets.generated";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("Quest item loading", () => {
  let component: any;

  beforeEach(async () => {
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
    component = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
  });

  it("lists each act's quest art and nothing from another act", () => {
    const act1 = component.questItemAssetPaths(1);
    expect(act1).toContain("assets/d2survivors/items/d2/invscb.png");
    expect(act1).toContain(D2_SCROLL_OF_INIFUSS_ART.icons.scroll);
    expect(D2_SCROLL_OF_INIFUSS_ART.icons.key).withContext("scroll and key share one HD icon")
      .toBe(D2_SCROLL_OF_INIFUSS_ART.icons.scroll);
    expect(act1).toContain(D2_SCROLL_OF_INIFUSS_ART.panel.path);
    expect(act1).toContain(D2_SCROLL_OF_INIFUSS_ART.symbols.path);
    expect(act1).toContain(D2_SCROLL_OF_INIFUSS_ART.numbers.path);
    expect(act1).toContain(D2_SCROLL_OF_INIFUSS_ART.sparkles.path);
    expect(act1).toContain(D2_SCROLL_OF_INIFUSS_ART.close.path);
    expect(act1).not.toContain("assets/d2survivors/items/d2/invmsf.png");

    const act2 = component.questItemAssetPaths(2);
    expect(act2).toContain("assets/d2survivors/items/staff-of-kings.png");
    expect(act2).toContain("assets/d2survivors/items/horadric-cube.png");
    expect(act2).toContain("assets/d2survivors/items/horadric-staff.png");
    expect(act2).toContain("assets/d2survivors/items/d2/invvip.png");
    expect(act2).not.toContain("assets/d2survivors/items/d2/invjbi.png");

    const act3 = component.questItemAssetPaths(3);
    for (const art of ["invjbi", "invg33", "invbbb", "invqf1", "inveye", "invbrnz", "invhrt", "invqf2"]) {
      expect(act3).toContain(`assets/d2survivors/items/d2/${art}.png`);
    }
    expect(act3).not.toContain("assets/d2survivors/items/d2/invhfh.png");

    const act4 = component.questItemAssetPaths(4);
    expect(act4).toContain("assets/d2survivors/items/d2/invhfh.png");
    expect(act4).toContain("assets/d2survivors/items/d2/invmss.png");
    expect(act4).not.toContain("assets/d2survivors/items/d2/invscb.png");

    expect(component.questItemAssetPaths(5)).toEqual([]);
    expect(component.questItemAssetPaths(8)).toEqual([]);
  });

  it("warms only the current act's quest items with the run", () => {
    component.currentAct = 2;

    const urls = component.runAssetUrls("amazon") as Set<string>;

    expect(urls.has(D2_GROUND_ITEM_ANIMATIONS["staff of kings"].path)).toBeTrue();
    expect(urls.has(D2_GROUND_ITEM_ANIMATIONS["horadric cube"].path)).toBeTrue();
    expect(urls.has(D2_GROUND_ITEM_ANIMATIONS["khalim's eye"].path)).toBeFalse();
    expect(urls.has(D2_GROUND_ITEM_ANIMATIONS["mephisto's soulstone"].path)).toBeFalse();
  });

  it("keeps the rest of the ground-item atlas out of the loading manifest", () => {
    component.currentAct = 2;

    const urls = component.runAssetUrls("amazon") as Set<string>;

    expect(urls.has(D2_GROUND_ITEM_ANIMATIONS["ring"].path)).toBeFalse();
    expect(urls.has(D2_GROUND_ITEM_ANIMATIONS["short sword"].path)).toBeFalse();
  });

  it("starts the arriving act's quest art on a waypoint", () => {
    spyOn(component, "warmQuestItemArt");

    component.enterActWaypoint(3);

    expect(component.warmQuestItemArt).toHaveBeenCalledOnceWith(3);
  });
});
