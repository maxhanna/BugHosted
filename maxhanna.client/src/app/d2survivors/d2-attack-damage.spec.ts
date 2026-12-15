import { basicAttackDamage, rollDamageRange } from "./d2-attack-damage";

describe("Diablo II basic attack damage", () => {
  it("works out minimum and maximum separately: ((base x %ED) + flat) x (1 + off-weapon %ED)", () => {
    // Weapon 10-20 with 100% on-weapon ED: 20-40. Flat +5/+10 added after it:
    // 25-50. 50% off-weapon ED: 37-75 (37.5 and 75 floored on their own).
    const damage = basicAttackDamage({
      hands: [{ baseMin: 10, baseMax: 20, enhancedDamagePercent: 100, plusMinDamage: 5, plusMaxDamage: 10 }],
      offWeaponEnhancedPercent: 50,
    });
    expect(damage.physical).toEqual({ min: 37, max: 75 });
    expect(damage.elemental).toEqual({ fire: 0, cold: 0, lightning: 0, poison: 0, magic: 0 });
  });

  it("lifts an ethereal base by half before the weapon's own %ED", () => {
    // 3 and 9 become 4 and 13; 100% ED doubles them to 8 and 26; flat is last.
    const damage = basicAttackDamage({
      hands: [{ baseMin: 3, baseMax: 9, ethereal: true, enhancedDamagePercent: 100, plusMinDamage: 2, plusMaxDamage: 4 }],
    });
    expect(damage.physical).toEqual({ min: 10, max: 30 });
  });

  it("never lets the physical %ED touch elemental damage", () => {
    const damage = basicAttackDamage({
      hands: [{ baseMin: 10, baseMax: 20 }],
      offWeaponEnhancedPercent: 300,
      enemyTypePercent: 100,
      elemental: { fire: 30, cold: 10, lightning: 5, poison: 7 },
    });
    // 10-20 at +400% off-weapon ED is 50-100; the elemental parts stand as they are.
    expect(damage.physical).toEqual({ min: 50, max: 100 });
    expect(damage.elemental).toEqual({ fire: 30, cold: 10, lightning: 5, poison: 7, magic: 0 });
  });

  it("adds both hands' weapons, then flat damage, then off-weapon %ED", () => {
    // Short Sword 4-8 and Hand Axe 6-10: 10-18. Flat +5/+5: 15-23.
    // 100% off-weapon ED: 30-46.
    const damage = basicAttackDamage({
      hands: [{ baseMin: 4, baseMax: 8 }, { baseMin: 6, baseMax: 10 }],
      flatMin: 5, flatMax: 5, offWeaponEnhancedPercent: 100,
    });
    expect(damage.physical).toEqual({ min: 30, max: 46 });
  });

  it("rolls one whole number between the range's ends, both included", () => {
    const range = { min: 10, max: 12 };
    expect(rollDamageRange(range, 0)).toBe(10);
    expect(rollDamageRange(range, 0.34)).toBe(11);
    expect(rollDamageRange(range, 0.67)).toBe(12);
    expect(rollDamageRange(range, 0.999)).toBe(12);
    expect(rollDamageRange({ min: 7, max: 7 }, 0.5)).toBe(7);
  });
});
