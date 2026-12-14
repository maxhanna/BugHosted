import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import { FERAL_RAGE_ORB_ART } from "./d2-feral-rage.generated";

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

  it("keeps three charges at every rank, level 20 included", () => {
    for (const rank of [1, 2, 10, 20, 40]) {
      component.skillLevels = { "Feral Rage": rank };
      component.feralRageCharges = 0;
      component.feralRageRemaining = 0;
      // Each blow costs mana, so every rank starts with a full pool.
      component.playerMana = 1000;
      component.playerMaxMana = 1000;
      for (let blow = 0; blow < 8; blow += 1) component.activateOwnedSkill("Feral Rage", target);
      expect(component.feralRageCharges).withContext(`rank ${rank}`).toBe(3);
    }
  });

  it("leeches the page's 4% to 88% over its three charges at level 20", () => {
    component.skillLevels = { "Feral Rage": 20 };
    const gains: number[] = [];
    for (let blow = 0; blow < 3; blow += 1) {
      const before = component.playerHp;
      component.activateOwnedSkill("Feral Rage", target);
      gains.push(component.playerHp - before);
    }
    expect(gains[0]).toBeGreaterThan(0);
    // Three steps: 4%, 46%, 88%. Spreading that range over nine charges would
    // give 14.5% on the second charge instead.
    expect(gains[1] / gains[0]).toBeCloseTo(11.5, 6);
    expect(gains[2] / gains[0]).toBeCloseTo(22, 6);
  });

  it("gives the third charge the rank's top speed and nothing past it", () => {
    component.skillLevels = { "Feral Rage": 20 };
    component.feralRageCharges = 0;
    expect(component.feralRageVelocityMultiplier()).toBe(1);
    component.feralRageCharges = 3;
    expect(component.feralRageVelocityMultiplier()).toBeCloseTo(1.55, 6);
    component.feralRageCharges = 9;
    expect(component.feralRageVelocityMultiplier()).toBeCloseTo(1.55, 6);
  });

  it("has one orb sheet per charge", () => {
    expect(FERAL_RAGE_ORB_ART.levels.length).toBe(3);
  });

  it("keeps the Feral Rage leech on Fury's blows after charging", () => {
    // The page's playstyle: charge Feral Rage three times, then switch to Fury.
    for (let blow = 0; blow < 3; blow += 1) component.activateOwnedSkill("Feral Rage", target);
    expect(component.feralRageCharges).toBe(3);

    component.ownedSkills = ["Feral Rage", "Fury"];
    component.skillLevels = { "Feral Rage": 1, "Fury": 1 };
    component.playerMana = 1000;
    component.playerMaxMana = 1000;
    const strikes = spyOn(component, "dealMeleeDamage").and.callThrough();

    const hpBefore = component.playerHp;
    const targetBefore = target.hp;
    component.activateOwnedSkill("Fury", target);
    // Fury's five blows run on the flurry's frames: the first is struck by the
    // skill call, the rest by the loop's own tick.
    for (let tick = 0; tick < 20 && component.rollbackRun; tick += 1) {
      component.updateRollbackRun(500);
    }

    expect(strikes).toHaveBeenCalledTimes(5);
    const dealt = targetBefore - target.hp;
    const healed = component.playerHp - hpBefore;
    expect(dealt).toBeGreaterThan(0);
    // Three charges at rank one leech 12% of every blow, Fury's included.
    expect(healed / dealt).toBeCloseTo(0.12, 6);
    // Fury spends nothing of the stack: the buff stands through the flurry.
    expect(component.feralRageCharges).toBe(3);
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
