import { WELL_DEF, initWell, operateWell, tickWell, type WellPlayer } from "./d2-wells";

describe("Diablo II wells", () => {
  it("wires the Fountain 1 hooks and starts filled and solid", () => {
    expect(WELL_DEF.kind).toBe("well");
    expect(WELL_DEF.operateFn).toBe(22);
    expect(WELL_DEF.populateFn).toBe(8);
    expect(WELL_DEF.initFn).toBe(16);
    expect(WELL_DEF.maxCharges).toBe(2);
    expect(WELL_DEF.lockable).toBeFalse();
    expect(WELL_DEF.preOperate).toBeFalse();
    expect(WELL_DEF.trapType).toBeNull();
    const well = initWell(WELL_DEF);
    expect(well.mode).toBe("filled");
    expect(well.charges).toBe(2);
    expect(well.rechargeTimer).toBe(0);
    expect(well.collision).toBeTrue();
  });

  it("restores life, mana and half stamina, and cleanses poison and curse", () => {
    const well = initWell(WELL_DEF);
    const player: WellPlayer = {
      hp: 10, maxHp: 100, mana: 5, maxMana: 80, stamina: 20, maxStamina: 100,
      poisoned: true, cursed: true,
      mercenary: { hp: 10, maxHp: 60, poisoned: true, cursed: true, alive: true },
      minions: [
        { hp: 5, maxHp: 40, poisoned: true, cursed: true, alive: true },
        { hp: 0, maxHp: 40, poisoned: true, cursed: true, alive: false },
      ],
    };
    const result = operateWell(well, player, 0.5);
    expect(result.used).toBeTrue();
    expect(result.chargesLeft).toBe(1);
    expect(result.depletedNow).toBeFalse();
    expect(player.hp).toBe(100);
    expect(player.mana).toBe(80);
    expect(player.stamina).toBe(70);
    expect(player.poisoned).toBeFalse();
    expect(player.cursed).toBeFalse();
    expect(player.mercenary!.hp).toBe(60);
    expect(player.mercenary!.poisoned).toBeFalse();
    expect(player.mercenary!.cursed).toBeFalse();
    expect(player.minions![0]!.hp).toBe(40);
    expect(player.minions![0]!.poisoned).toBeFalse();
    expect(player.minions![0]!.cursed).toBeFalse();
    expect(player.minions![1]!.hp).toBe(0);
    expect(well.mode).toBe("filled");
  });

  it("depletes after two uses, ignores further drinks, and refills on tick", () => {
    const well = initWell(WELL_DEF);
    const player: WellPlayer = {
      hp: 1, maxHp: 50, mana: 1, maxMana: 50, stamina: 0, maxStamina: 40,
      poisoned: false, cursed: false,
    };
    expect(operateWell(well, player).used).toBeTrue();
    expect(well.charges).toBe(1);
    player.stamina = 0;
    const last = operateWell(well, player);
    expect(last.used).toBeTrue();
    expect(last.depletedNow).toBeTrue();
    expect(well.mode).toBe("depleted");
    expect(well.charges).toBe(0);
    expect(well.rechargeTimer).toBe(WELL_DEF.rechargeSeconds);
    expect(well.collision).toBeTrue();
    player.hp = 1;
    const ignored = operateWell(well, player);
    expect(ignored.used).toBeFalse();
    expect(player.hp).toBe(1);
    expect(tickWell(well, WELL_DEF, WELL_DEF.rechargeSeconds - 0.5)).toBeFalse();
    expect(well.mode).toBe("depleted");
    expect(tickWell(well, WELL_DEF, 0.5)).toBeTrue();
    expect(well.mode).toBe("filled");
    expect(well.charges).toBe(WELL_DEF.maxCharges);
    expect(well.rechargeTimer).toBe(0);
  });
});
