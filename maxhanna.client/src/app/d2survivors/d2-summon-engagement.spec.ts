import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";

describe("Summons and monsters engage", () => {
  it("lets a monster land a blow across the body separation gap", async () => {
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
    const coop = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
    coop.currentAct = 1;
    coop.runActive = true;
    coop.activeTab = "run";
    coop.rafId = 1;
    coop.playerX = 250;
    coop.playerY = 250;
    coop.playerHp = 10000;
    coop.playerMaxHp = 10000;
    spyOn(coop, "campaignCollisionContext").and.returnValue(null);
    spyOn(coop, "damageSummon").and.callFake((target: any, amount: number) => {
      target.hp = Math.max(0, target.hp - amount);
      return amount;
    });

    const summon = {
      kind: "normal", species: "skeleton", summonType: "skeleton", summonSkill: "Raise Skeleton",
      summonSlot: 0, x: 300, y: 250, hp: 1000, maxHp: 1000, speed: 0, r: 12, dmg: 1, cd: 0,
      summonAttackCooldown: 0, summonAiDelayRemaining: 0, animationState: "idle", awake: true,
    } as any;
    const monster = {
      kind: "normal", species: "fallen", x: 330, y: 250, hp: 1000, maxHp: 1000,
      speed: 80, r: 14, dmg: 10, cd: 0, animationState: "idle", awake: true,
      facingX: -1, facingY: 0,
    } as any;
    coop.enemies = [summon, monster];
    // The two bodies start one gap apart, exactly where separation holds them.
    expect(Math.hypot(monster.x - summon.x, monster.y - summon.y)).toBe(28 + 2);

    for (let frame = 0; frame < 90; frame += 1) {
      coop.updateSummonAttacks(16);
      coop.updateEnemies(16);
      coop.separateEnemyBodies();
    }

    expect(summon.hp).toBeLessThan(1000);
    expect(monster.x).toBeLessThan(330);
  });
});
