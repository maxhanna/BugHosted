import { enemySpriteDirectionRow, enemySpriteFrame } from "./d2survivors.component";

type IdleEnemy = Parameters<typeof enemySpriteFrame>[0];

function enemy(species: IdleEnemy["species"], state: IdleEnemy["animationState"] = "idle"): IdleEnemy {
  return {
    species,
    animationState: state,
    x: 0,
    y: 0,
    kind: "normal",
    spriteFrame: 1,
    attackAnimationTime: 0,
  } as unknown as IdleEnemy;
}

describe("Act III enemy idle animation", () => {
  it("holds a calm pose for a fraction of a second before the next breath", () => {
    for (const [species, columns] of [
      ["soulKiller", 16],
      ["fetishBlowpipe", 16],
      ["thornHulk", 23],
      ["thrasher", 23],
    ] as const) {
      const unit = enemy(species);
      const start = enemySpriteFrame(unit, columns, 10);
      expect(enemySpriteFrame(unit, columns, 10.2)).toBe(start);
      expect(enemySpriteFrame(unit, columns, 12)).not.toBe(start);
    }
  });

  it("keeps the walk cycle at its normal speed", () => {
    const walker = enemy("soulKiller", "move");
    expect(enemySpriteFrame(walker, 16, 10)).not.toBe(enemySpriteFrame(walker, 16, 10.2));
  });

  it("holds the drowned carcass still instead of cycling its walk band", () => {
    const drowned = enemy("drownedCarcass");
    expect(enemySpriteFrame(drowned, 16, 0)).toBe(0);
    expect(enemySpriteFrame(drowned, 16, 30)).toBe(0);
    expect(enemySpriteDirectionRow("drownedCarcass", "idle", 16, 0)).toBe(0);
  });

  it("falls through the drowned carcass's own death block", () => {
    expect(enemySpriteDirectionRow("drownedCarcass", "move", 24, 3)).toBe(3);
    expect(enemySpriteDirectionRow("drownedCarcass", "attack", 24, 3)).toBe(11);
    expect(enemySpriteDirectionRow("drownedCarcass", "death", 24, 3)).toBe(19);
  });
});
