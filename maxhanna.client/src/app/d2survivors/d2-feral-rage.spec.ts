import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("Feral Rage", () => {
  let component: any;
  let target: any;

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
    component.selectedClass = "druid";
    component.runActive = true;
    component.playerX = 250;
    component.playerY = 250;
    component.playerHp = 100;
    component.playerMaxHp = 500_000;
    component.basicAttackDamage = 100;
    component.druidForm = "werewolf";
    component.ownedSkills = ["Feral Rage"];
    component.skillLevels = { "Feral Rage": 1 };
    spyOn(component, "rollMasteryCritical").and.returnValue(false);
    spyOn(Math, "random").and.returnValue(0.5);
    target = { kind: "normal", species: "fallen", spriteFrame: 0, x: 270, y: 250, hp: 500_000, maxHp: 500_000, speed: 0, r: 14, dmg: 2 };
    component.enemies = [target];
  });

  it("lands the same full rank damage bonus on every hit", () => {
    const hits: number[] = [];
    for (let blow = 0; blow < 3; blow += 1) {
      const before = target.hp;
      component.activateOwnedSkill("Feral Rage", target);
      hits.push(before - target.hp);
    }
    expect(hits[0]).toBeGreaterThan(0);
    expect(hits[1]).toBeCloseTo(hits[0], 6);
    expect(hits[2]).toBeCloseTo(hits[0], 6);
  });

  it("leeches 4%, 8% and 12% of the blow", () => {
    const gains: number[] = [];
    for (let blow = 0; blow < 3; blow += 1) {
      const before = component.playerHp;
      component.activateOwnedSkill("Feral Rage", target);
      gains.push(component.playerHp - before);
    }
    expect(gains[0]).toBeGreaterThan(0);
    expect(gains[2] / gains[0]).toBeCloseTo(3, 6);
  });

  it("lets another melee blow ride the charged life leech", () => {
    component.feralRageCharges = 3;
    component.feralRageRemaining = 20;
    const before = component.playerHp;
    const dealt = component.dealMeleeDamage(target, 100);
    expect(dealt).toBeGreaterThan(0);
    expect(component.playerHp - before).toBeCloseTo(dealt * 0.12, 5);
  });

  it("applies the rank's attack rating and banks nothing on a miss", () => {
    const strike = spyOn(component, "dealMeleeDamage").and.returnValue(0);
    component.activateOwnedSkill("Feral Rage", target);
    expect(strike.calls.mostRecent().args[3]).toBe(20);
    expect(component.feralRageCharges).toBe(0);
    expect(component.feralRageRemaining).toBe(0);

    component.skillLevels = { "Feral Rage": 20 };
    component.activateOwnedSkill("Feral Rage", target);
    expect(strike.calls.mostRecent().args[3]).toBe(210);
  });

  it("refreshes the 20 second timer only on a hit and caps at three charges", () => {
    component.activateOwnedSkill("Feral Rage", target);
    expect(component.feralRageCharges).toBe(1);
    expect(component.feralRageRemaining).toBe(20);
    component.updateFeralRageCharges(12);
    component.activateOwnedSkill("Feral Rage", target);
    expect(component.feralRageCharges).toBe(2);
    expect(component.feralRageRemaining).toBe(20);
    component.activateOwnedSkill("Feral Rage", target);
    component.activateOwnedSkill("Feral Rage", target);
    expect(component.feralRageCharges).toBe(3);
  });
});
