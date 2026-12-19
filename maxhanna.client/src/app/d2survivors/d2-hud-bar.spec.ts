import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("D2 HUD experience, stamina and panel buttons", () => {
  async function createFixture(): Promise<ComponentFixture<any>> {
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
    const fixture = TestBed.createComponent(D2SurvivorsComponent);
    const component = fixture.componentInstance as any;
    spyOn(component, "loadGameOptions").and.resolveTo();
    fixture.detectChanges();
    component.activeTab = "run";
    component.runActive = true;
    fixture.detectChanges();
    return fixture;
  }

  it("fills the HUD experience slot instead of the bottom of the screen", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector(".d2s-experience-progress")).toBeNull();
    const hud = root.querySelector(".d2s-classic-hud .d2s-hud-center") as HTMLElement;
    expect(hud).toBeTruthy();
    const bar = hud.querySelector(".d2s-hud-exp") as HTMLElement;
    expect(bar).toBeTruthy();
    expect(bar.getAttribute("role")).toBe("progressbar");
    expect(bar.getAttribute("aria-label")).toBe("Level 1 experience");
    component.playerXp = 1;
    component.xpToNextLevel = 4;
    fixture.detectChanges();
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("4");
    const fill = bar.querySelector("img.d2s-hud-exp-fill") as HTMLImageElement;
    expect(fill.getAttribute("src")).toBe("assets/d2survivors/ui/hud-experience-bar.webp");
    expect(fill.style.clipPath.replace(/\s+/g, "")).toContain("75%");
  });

  it("sits the stamina bar above the panel buttons and clips its fill", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    const root = fixture.nativeElement as HTMLElement;
    const center = root.querySelector(".d2s-classic-hud .d2s-hud-center") as HTMLElement;
    const stamina = center.querySelector(".d2s-hud-stamina") as HTMLElement;
    expect(stamina).toBeTruthy();
    const children = Array.from(center.children);
    expect(children.indexOf(stamina))
      .toBeLessThan(children.indexOf(center.querySelector(".d2s-skill-bar") as Element));
    expect(stamina.getAttribute("role")).toBe("progressbar");
    // Amazon: 84 class stamina + 20 Vitality = 104.
    expect(component.hudStaminaMax).toBe(104);
    expect(stamina.getAttribute("aria-valuenow")).toBe("104");
    expect(stamina.getAttribute("aria-valuemax")).toBe("104");
    expect(stamina.getAttribute("title")).toBe("Running (R to walk)");
    expect(stamina.getAttribute("data-stamina-color")).toBe("yellow");
    expect(stamina.classList.contains("stamina-yellow")).toBeTrue();
    expect(center.querySelector('img.d2s-hud-sprint-art[src$="hud-sprint-run.webp"]')).toBeTruthy();
    const fill = stamina.querySelector("img.d2s-hud-stamina-fill") as HTMLImageElement;
    expect(fill.getAttribute("src")).toBe("assets/d2survivors/ui/hud-stamina-bar.webp");
    expect(component.hudStaminaFill).toBe(1);
    expect(fill.style.clipPath.replace(/\s+/g, "")).not.toContain("100%");
    component.hudStamina = 0;
    fixture.detectChanges();
    expect(component.hudStaminaFill).toBe(0);
    expect(stamina.getAttribute("data-stamina-color")).toBe("red");
    expect(stamina.classList.contains("stamina-red")).toBeTrue();
    expect(fill.style.clipPath.replace(/\s+/g, "")).toContain("100%");
    component.hudStamina = component.hudStaminaMax / 2;
    fixture.detectChanges();
    expect(component.hudStaminaFill).toBe(0.5);
    expect(stamina.getAttribute("aria-valuenow")).toBe("52");
    expect(stamina.getAttribute("data-stamina-color")).toBe("yellow");
    expect(fill.style.clipPath.replace(/\s+/g, "")).toContain("50%");
    component.togglePlayerRunMode();
    fixture.detectChanges();
    expect(stamina.getAttribute("title")).toBe("Walking (R to run)");
    expect(center.querySelector('img.d2s-hud-sprint-art[src$="hud-sprint.webp"]')).toBeTruthy();
    expect(center.querySelector('img.d2s-hud-sprint-art[src$="hud-sprint-run.webp"]')).toBeNull();
    component.hudStamina = 0;
    fixture.detectChanges();
    expect(stamina.getAttribute("data-stamina-color")).toBe("red");
    (component as any).applyPotionEffect("stamina");
    fixture.detectChanges();
    expect(stamina.getAttribute("data-stamina-color")).toBe("blue");
    expect(stamina.classList.contains("stamina-blue")).toBeTrue();
    expect(stamina.getAttribute("aria-valuenow")).toBe("104");
    expect(component.hudStaminaFill).toBe(1);
  });

  it("gives each panel button its own D2R art, status frames and action", async () => {
    const fixture = await createFixture();
    const component = fixture.componentInstance as any;
    const root = fixture.nativeElement as HTMLElement;
    const tools = root.querySelector(".d2s-hud-tools") as HTMLElement;
    expect(tools).toBeTruthy();
    const buttons = Array.from(tools.querySelectorAll(":scope > button")) as HTMLButtonElement[];
    expect(buttons.map((button) => button.title)).toEqual([
      "Character panel (C)", "Skill tree (T)", "Quest log (Q)", "Game options", "Game menu (Esc)",
    ]);
    const artByTool: Record<string, string[]> = {
      "tool-character": ["hud-tool-character.webp", "hud-tool-character-hover.webp", "hud-tool-character-points.webp", "hud-tool-character-points-hover.webp"],
      "tool-skilltree": ["hud-tool-skilltree.webp", "hud-tool-skilltree-hover.webp", "hud-tool-skilltree-points.webp", "hud-tool-skilltree-points-hover.webp"],
      "tool-questlog": ["hud-tool-questlog.webp", "hud-tool-questlog-hover.webp"],
      "tool-options": ["hud-tool-options.webp", "hud-tool-options-hover.webp"],
      "tool-menu": ["hud-tool-menu.webp", "hud-tool-menu-hover.webp"],
    };
    for (const [toolClass, arts] of Object.entries(artByTool)) {
      const button = tools.querySelector(`button.${toolClass}`) as HTMLButtonElement;
      expect(!!button).withContext(toolClass).toBeTrue();
      const sources = Array.from(button.querySelectorAll("img")).map((img) => img.getAttribute("src") ?? "");
      expect(sources).withContext(toolClass).toEqual(arts.map((art) => `assets/d2survivors/ui/${art}`));
    }
    component.skillPoints = 2;
    component.playerLevel = 2;
    component.spentAttributes = [0, 0, 0, 0];
    fixture.detectChanges();
    const skillButton = tools.querySelector("button.tool-skilltree") as HTMLButtonElement;
    const characterButton = tools.querySelector("button.tool-character") as HTMLButtonElement;
    expect(skillButton.classList.contains("has-points")).toBeTrue();
    expect(characterButton.classList.contains("has-points")).toBeTrue();
    expect(skillButton.querySelector(".d2s-skill-point-badge")?.textContent?.trim()).toBe("2");

    skillButton.click();
    expect(component.skillTreeOpen).toBeTrue();
    component.toggleSkillTree();
    fixture.detectChanges();
    (tools.querySelector("button.tool-questlog") as HTMLButtonElement).click();
    expect(component.questLogOpen).toBeTrue();
    component.toggleQuestLog();
    fixture.detectChanges();
    (tools.querySelector("button.tool-character") as HTMLButtonElement).click();
    expect(component.inventoryOpen).toBeTrue();
    component.toggleInventory();
    fixture.detectChanges();
    (tools.querySelector("button.tool-options") as HTMLButtonElement).click();
    expect(component.optionsOpen).toBeTrue();
    expect(component.escapeMenuOpen).toBeTrue();
    component.closeGameOptions();
    expect(component.optionsOpen).toBeFalse();
    expect(component.escapeMenuOpen).withContext("Back from the HUD cog returns to the game").toBeFalse();
    fixture.detectChanges();
    (tools.querySelector("button.tool-menu") as HTMLButtonElement).click();
    expect(component.escapeMenuOpen).toBeTrue();
    component.openGameOptions();
    component.closeGameOptions();
    expect(component.escapeMenuOpen).withContext("Back from the pause menu returns to the menu").toBeTrue();
  });
});
