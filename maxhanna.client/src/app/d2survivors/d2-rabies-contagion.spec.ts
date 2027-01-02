import { TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";
import { D2SurvivorsService } from "../../services/d2survivors.service";
import { D2SurvivorsComponent } from "./d2survivors.component";
import {
  RABIES_EMISSION_INTERVAL_SECONDS,
  RABIES_EMISSION_ON_LETHAL_BITE,
  RABIES_SPREAD_RADIUS_YARDS,
  RABIES_SPREAD_RADIUS_PIXELS,
  rabiesBaseDurationSeconds,
  rabiesEffectiveDurationSeconds,
  rabiesPvpPacketDamage,
  rabiesSpreadRay,
} from "./d2-rabies-contagion";

describe("Rabies contagion architecture", () => {
  let coop: any;

  const enemy = (id: string, x: number, y: number, extra: Record<string, unknown> = {}): any => ({
    id, kind: "normal", species: "fallen", spriteFrame: 0,
    x, y, hp: 5_000_000, maxHp: 5_000_000, speed: 0, r: 14, dmg: 2,
    ...extra,
  });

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
    coop = TestBed.createComponent(D2SurvivorsComponent).componentInstance as any;
    coop.runActive = true;
    coop.selectedClass = "druid";
    coop.druidForm = "werewolf";
    coop.rabiesRemaining = 4;
    coop.playerX = 200;
    coop.playerY = 200;
    coop.skillLevels = { Rabies: 1, "Poison Creeper": 0 };
    coop.enemies = [];
    spyOn(Math, "random").and.returnValue(0.5);
  });
  const setRandom = (value: number): void => {
    (Math.random as jasmine.Spy).and.returnValue(value);
  };

  it("uses the 90 + 10 * slvl frame duration and exposes one spread-radius constant", () => {
    expect(rabiesBaseDurationSeconds(1)).toBeCloseTo(4, 6);
    expect(rabiesBaseDurationSeconds(20)).toBeCloseTo(11.6, 6);
    expect(RABIES_EMISSION_INTERVAL_SECONDS).toBeCloseTo(0.16, 6);
    expect(RABIES_SPREAD_RADIUS_YARDS).toBeCloseTo(10 / 3, 6);
    expect(RABIES_SPREAD_RADIUS_PIXELS).toBeCloseTo(RABIES_SPREAD_RADIUS_YARDS * 20, 6);
    expect(RABIES_EMISSION_ON_LETHAL_BITE).toBeFalse();
  });

  it("decouples poison ticks from the infection clock and emits every 4 frames", () => {
    const target = enemy("a", 250, 250);
    coop.enemies = [target];
    coop.rebuildEnemyGrid();
    coop.applyRabiesPoisonOnBlow(target, 1);
    expect(target.poisonRemaining).toBeCloseTo(4, 6);
    expect(target.rabiesRemaining).toBeCloseTo(4, 6);
    coop.updateEnemyPoison(target, 1);
    expect(target.rabiesRemaining).toBeCloseTo(4, 6);
    coop.updateRabiesContagions(0.16);
    expect(target.rabiesRemaining).toBeCloseTo(3.84, 6);
  });

  it("aborts emission when the initial melee swing is lethal", () => {
    const target = enemy("a", 250, 250, { hp: 10 });
    coop.enemies = [target];
    coop.pendingDamage.set(target, { damage: 10, color: "#fff", meleeDamage: 10, elementalOnly: false });
    coop.applyRabiesPoisonOnBlow(target, 1);
    expect(target.rabiesRemaining ?? 0).toBe(0);
    expect(target.poisonRemaining ?? 0).toBe(0);
  });

  it("does not overwrite or extend an active infection when re-bitten at a higher skill level", () => {
    const target = enemy("a", 250, 250);
    coop.enemies = [target];
    coop.applyRabiesPoisonOnBlow(target, 1);
    coop.updateRabiesContagions(1);
    const remaining = target.rabiesRemaining;
    coop.applyRabiesPoisonOnBlow(target, 5);
    expect(target.rabiesRemaining).toBeCloseTo(remaining, 6);
    expect(target.rabiesInfectionSkillLevel).toBe(1);
  });

  it("self-reinfects the emitter on every missile and reapplies poison for the remaining infection time", () => {
    const target = enemy("a", 250, 250);
    coop.enemies = [target];
    coop.rebuildEnemyGrid();
    coop.applyRabiesPoisonOnBlow(target, 1);
    target.poisonRemaining = 0;
    target.poisonSource = undefined;
    coop.updateRabiesContagions(0.16);
    expect(target.rabiesRemaining).toBeCloseTo(3.84, 6);
    expect(target.poisonSource).toBe("rabies");
    expect(target.poisonRemaining).toBeCloseTo(3.84, 6);
  });

  it("pierces every valid target on the ray, cannot be blocked, and ignores defense", () => {
    const emitter = enemy("emitter", 250, 250);
    const first = enemy("first", 278, 250, { defense: 999_999, level: 99 });
    const second = enemy("second", 305, 250);
    const offRay = enemy("off-ray", 278, 290);
    coop.enemies = [emitter, first, second, offRay];
    coop.rebuildEnemyGrid();
    setRandom(0); // angle 0: ray points along +x
    coop.applyRabiesPoisonOnBlow(emitter, 1);
    coop.updateRabiesContagions(0.16);
    expect(first.rabiesRemaining).toBeCloseTo(3.84, 6);
    expect(second.rabiesRemaining).toBeCloseTo(3.84, 6);
    expect(offRay.rabiesRemaining ?? 0).toBe(0);
  });

  it("shares one expiry frame across the whole outbreak chain", () => {
    const emitter = enemy("emitter", 250, 250);
    const first = enemy("first", 280, 250);
    const second = enemy("second", 310, 250);
    coop.enemies = [emitter, first, second];
    coop.rebuildEnemyGrid();
    setRandom(0);
    coop.applyRabiesPoisonOnBlow(emitter, 1);
    coop.updateRabiesContagions(0.16);
    expect(first.rabiesRemaining).toBeCloseTo(emitter.rabiesRemaining, 6);
    coop.updateRabiesContagions(3.84);
    expect(emitter.rabiesRemaining).toBe(0);
    expect(first.rabiesRemaining).toBe(0);
    expect(second.rabiesRemaining ?? 0).toBe(0);
  });

  it("lets poison-immune carriers take zero damage yet accept infection and emit", () => {
    const carrier = enemy("carrier", 250, 250, { resistances: { poison: 100 } });
    const neighbour = enemy("neighbour", 220, 250);
    coop.enemies = [carrier, neighbour];
    coop.rebuildEnemyGrid();
    setRandom(0.5); // ray points along -x
    coop.applyRabiesPoisonOnBlow(carrier, 1);
    for (let tick = 0; tick < 8; tick += 1) coop.updateEnemyPoison(carrier, 0.5);
    coop.flushPendingDamage();
    expect(carrier.hp).toBe(5_000_000);
    coop.updateRabiesContagions(0.16);
    expect(carrier.rabiesRemaining).toBeCloseTo(3.84, 6);
    expect(neighbour.rabiesRemaining).toBeCloseTo(3.84, 6);
    expect(neighbour.poisonSource).toBe("rabies");
  });

  it("lets a higher-bit-rate poison override Rabies until it expires, then lets the next missile reapply Rabies", () => {
    const target = enemy("a", 250, 250);
    coop.enemies = [target];
    coop.rebuildEnemyGrid();
    coop.applyRabiesPoisonOnBlow(target, 1);
    const rabiesRate = target.poisonBitRate;
    coop.applyEnemyPoison(target, 10, 2); // lower bit rate than Rabies
    expect(target.poisonSource).toBe("rabies");
    coop.applyEnemyPoison(target, 70, 0.4); // Venom's higher bit rate
    expect(target.poisonSource).toBe("other");
    expect(target.poisonRemaining).toBeCloseTo(0.4, 6);
    coop.updateEnemyPoison(target, 0.4);
    expect(target.poisonSource).toBeUndefined();
    expect(rabiesRate).toBeGreaterThan(5);
    coop.updateRabiesContagions(0.16);
    expect(target.poisonSource).toBe("rabies");
    expect(target.poisonRemaining).toBeCloseTo(3.84, 6);
  });

  it("locks slvl on the bite while applying +% poison skill damage and -% enemy poison resist on each new application", () => {
    const target = enemy("a", 250, 250);
    coop.enemies = [target];
    coop.rebuildEnemyGrid();
    coop.skillLevels = { Rabies: 1, "Poison Creeper": 0 };
    coop.applyRabiesPoisonOnBlow(target, 1);
    const biteDps = target.poisonDps;
    target.poisonRemaining = 0;
    target.poisonSource = undefined;
    coop.skillLevels = { Rabies: 20, "Poison Creeper": 0 };
    coop.equipment.amulet = {
      id: "deaths-web-test", name: "Death's Web", baseName: "Unearthed Wand", slot: "amulet",
      stats: { poisonSkillDamagePercent: 100, enemyPoisonResistReductionPercent: 50 },
    } as any;
    coop.updateRabiesContagions(0.16);
    expect(target.rabiesInfectionSkillLevel).toBe(1);
    expect(target.poisonDps).toBeGreaterThan(biteDps * 2);
  });

  it("scales duration by monster poison resistance and PLR, including longer duration at negative resistance", () => {
    expect(rabiesEffectiveDurationSeconds(4, -50, 0)).toBeCloseTo(6, 6);
    expect(rabiesEffectiveDurationSeconds(4, 50, 0)).toBeCloseTo(2, 6);
    expect(rabiesEffectiveDurationSeconds(4, 0, 25)).toBeCloseTo(3, 6);
    const weak = enemy("weak", 250, 250, { resistances: { poison: -50 } });
    const plr = enemy("plr", 280, 250, { poisonLengthReductionPercent: 25 });
    coop.enemies = [weak, plr];
    coop.applyRabiesPoisonOnBlow(weak, 1);
    coop.applyRabiesPoisonOnBlow(plr, 1);
    expect(weak.rabiesRemaining).toBeCloseTo(6, 6);
    expect(weak.poisonRemaining).toBeCloseTo(6, 6);
    expect(plr.rabiesRemaining).toBeCloseTo(3, 6);
  });

  it("uses the 17% PvP scale and lets Rabies kill a hostile player already at 1 Life", () => {
    expect(rabiesPvpPacketDamage(100)).toBeCloseTo(17, 6);
    const monster = enemy("monster", 250, 250);
    const player = enemy("player", 280, 250, { hostilePlayer: true, hp: 1, maxHp: 100 });
    coop.enemies = [monster, player];
    coop.applyRabiesPoisonOnBlow(monster, 1);
    coop.applyRabiesPoisonOnBlow(player, 1);
    expect(player.poisonDps).toBeCloseTo(monster.poisonDps * 0.17, 5);
    for (let tick = 0; tick < 8; tick += 1) {
      coop.updateEnemyPoison(player, 0.5);
      coop.flushPendingDamage();
      if (player.hp <= 0) break;
    }
    expect(player.hp).toBeLessThanOrEqual(0);
  });

  it("keeps running infections when the caster dies or returns to town", () => {
    const target = enemy("a", 250, 250);
    coop.enemies = [target];
    coop.rebuildEnemyGrid();
    coop.applyRabiesPoisonOnBlow(target, 1);
    coop.druidForm = null;
    coop.rabiesRemaining = 0;
    coop.inTown = true;
    coop.updateRabiesContagions(0.16);
    expect(target.rabiesRemaining).toBeCloseTo(3.84, 6);
    coop.updateRabiesContagions(3.84);
    expect(target.rabiesRemaining).toBe(0);
  });

  it("builds a random horizontal ray from the configured radius", () => {
    const ray = rabiesSpreadRay(10, 20, () => 0.25);
    expect(ray.directionX).toBeCloseTo(0, 6);
    expect(ray.directionY).toBeCloseTo(1, 6);
    expect(ray.length).toBeCloseTo(RABIES_SPREAD_RADIUS_PIXELS, 6);
  });
});
