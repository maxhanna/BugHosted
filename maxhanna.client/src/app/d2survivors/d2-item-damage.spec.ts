import { localWeaponDamage, smiteDamageForBase } from "./d2-item-damage";

describe("Diablo II item tooltip damage", () => {
  it("prints the base range white when nothing on the weapon lifts it", () => {
    expect(localWeaponDamage({ baseMin: 5, baseMax: 11 })).toEqual({ min: 5, max: 11, boosted: false });
  });

  it("lifts an ethereal base by half, rounded down at each end", () => {
    // 5 * 1.5 = 7.5 floors to 7, 11 * 1.5 = 16.5 floors to 16.
    expect(localWeaponDamage({ baseMin: 5, baseMax: 11, ethereal: true }))
      .toEqual({ min: 7, max: 16, boosted: false });
  });

  it("applies enhanced damage after the ethereal roll, then flat damage", () => {
    // Ethereal 3 and 9 become 4 and 13; 100% ED doubles them to 8 and 26;
    // the flat ends are added last, so the percentage never touches them.
    expect(localWeaponDamage({
      baseMin: 3, baseMax: 9, ethereal: true,
      enhancedDamagePercent: 100, plusMinDamage: 2, plusMaxDamage: 4,
    })).toEqual({ min: 10, max: 30, boosted: true });
  });

  it("lifts only the top end with enhanced maximum damage", () => {
    // 10 * 1.5 floors to 15; the 20 is already flat and stays out of it.
    expect(localWeaponDamage({
      baseMin: 10, baseMax: 20, enhancedDamagePercent: 50, enhancedMaxDamagePercent: 10,
    })).toEqual({ min: 15, max: 33, boosted: true });
  });

  it("keeps one point of spread on a melee weapon and one number on a bow", () => {
    const melee = localWeaponDamage({ baseMin: 4, baseMax: 4, plusMinDamage: 6 });
    expect([melee.min, melee.max]).toEqual([10, 11]);
    const bow = localWeaponDamage({ baseMin: 4, baseMax: 4, plusMinDamage: 6, ranged: true });
    expect([bow.min, bow.max]).toEqual([10, 10]);
  });

  it("reads a shield's own Smite range, never the longer base's", () => {
    expect(smiteDamageForBase("Sacred Targe")).toEqual([22, 70]);
    expect(smiteDamageForBase("Targe")).toEqual([2, 6]);
    expect(smiteDamageForBase("Monarch")).toEqual([12, 34]);
    expect(smiteDamageForBase("Cap")).toBeNull();
  });
});
