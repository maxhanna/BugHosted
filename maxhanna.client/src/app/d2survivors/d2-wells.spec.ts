import { WELL_DEF, healingWellsAllowedInArea, initWell, operateWell, restoreWellState, snapshotWellState, tickWell, wellAreaTypeForArea, type WellPlayer } from "./d2-wells";
import { D2_WELL_ART, D2_WELL_FRAME, D2_WELL_TYPE_ART } from "./d2-well-assets.generated";

describe("Diablo II wells", () => {
  it("has full, half full and empty sprite rows for every act", () => {
    expect(D2_WELL_FRAME.width).toBe(160);
    expect(D2_WELL_FRAME.height).toBe(128);
    for (const act of [1, 2, 3, 4, 5]) {
      const art = D2_WELL_ART[act]!;
      expect(art.fullRow).toBe(0);
      expect(art.halfRow).toBe(1);
      expect(art.halfFullRow).toBe(1);
      expect(art.emptyRow).toBe(2);
      expect(art.filledRow).toBe(0);
      expect(art.depletedRow).toBe(2);
    }
  });

  it("gives towns, sewers, tombs, icy caves and temples their own well art", () => {
    const kinds = ["town", "sewer", "tomb", "iceCave", "temple"] as const;
    expect(new Set(kinds.map((kind) => D2_WELL_TYPE_ART[kind].path)).size).toBe(kinds.length);
    for (const kind of kinds) {
      const art = D2_WELL_TYPE_ART[kind];
      expect(art.fullRow).toBe(0);
      expect(art.halfRow).toBe(1);
      expect(art.emptyRow).toBe(2);
    }
    expect(wellAreaTypeForArea("Rogue Encampment")).toBe("town");
    expect(wellAreaTypeForArea("Sewers Level 2")).toBe("sewer");
    expect(wellAreaTypeForArea("Tal Rasha's Tomb")).toBe("tomb");
    expect(wellAreaTypeForArea("Crystalline Passage")).toBe("iceCave");
    expect(wellAreaTypeForArea("Claw Viper Temple")).toBe("temple");
  });

  it("keeps healing wells out of towns", () => {
    for (const town of ["Rogue Encampment", "Lut Gholein", "Kurast Docks", "Pandemonium Fortress", "Harrogath", "Tristram"]) {
      expect(healingWellsAllowedInArea(town)).withContext(town).toBeFalse();
    }
    expect(healingWellsAllowedInArea("Sewers Level 2")).toBeTrue();
    expect(healingWellsAllowedInArea("Claw Viper Temple")).toBeTrue();
    expect(healingWellsAllowedInArea("Blood Moor")).toBeTrue();
  });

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

  it("restores at most half max life and mana, half stamina, and cleanses poison and curse", () => {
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
    expect(player.hp).toBe(60);
    expect(player.mana).toBe(45);
    expect(player.stamina).toBe(70);
    expect(player.poisoned).toBeFalse();
    expect(player.cursed).toBeFalse();
    expect(player.mercenary!.hp).toBe(40);
    expect(player.mercenary!.poisoned).toBeFalse();
    expect(player.mercenary!.cursed).toBeFalse();
    expect(player.minions![0]!.hp).toBe(25);
    expect(player.minions![0]!.poisoned).toBeFalse();
    expect(player.minions![0]!.cursed).toBeFalse();
    expect(player.minions![1]!.hp).toBe(0);
    expect(well.mode).toBe("filled");
  });

  it("adds half max mana from empty or one-third and never passes the maximum", () => {
    const player: WellPlayer = {
      hp: 0, maxHp: 200, mana: 0, maxMana: 300, stamina: 0, maxStamina: 100,
      poisoned: false, cursed: false,
    };
    operateWell(initWell(WELL_DEF), player);
    expect(player.hp).toBe(100);
    expect(player.mana).toBe(150);
    player.mana = 100;
    player.hp = 150;
    operateWell(initWell(WELL_DEF), player);
    expect(player.mana).toBe(250);
    expect(player.hp).toBe(200);
    player.mana = 290;
    operateWell(initWell(WELL_DEF), player);
    expect(player.mana).toBe(300);
  });

  it("saves and restores the charges and recharge timer of an area's well", () => {
    const half = initWell(WELL_DEF);
    half.charges = 1;
    expect(restoreWellState(snapshotWellState(half))).toEqual({
      mode: "filled", charges: 1, rechargeTimer: 0, collision: true,
    });
    const spent = initWell(WELL_DEF);
    spent.mode = "depleted";
    spent.charges = 0;
    spent.rechargeTimer = 12.5;
    expect(restoreWellState(snapshotWellState(spent))).toEqual({
      mode: "depleted", charges: 0, rechargeTimer: 12.5, collision: true,
    });
    expect(restoreWellState({ mode: "depleted", charges: 99, rechargeTimer: 999 })).toEqual({
      mode: "filled", charges: WELL_DEF.maxCharges, rechargeTimer: 0, collision: true,
    });
    expect(restoreWellState(null)).toBeNull();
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
