import {
  ARCANE_PORTAL_CANYON_POINT,
  TOMB_CANYON_ENTRANCES,
  TOMB_SYMBOLS,
  arcaneHintSymbols,
  bonusBossUnlocked,
  createSevenTombsState,
  orificeLightsForSequence,
  rollSevenTombs,
  tombArmForImagePoint,
  tombInstanceFor,
  tombRoleFor,
  TOMB_ARM_POINTS,
  ORIFICE_SEQUENCE_TOTAL_SECONDS,
} from "./d2-seven-tombs";

describe("the Seven Tombs state", () => {
  it("keeps the fixed seven-symbol entrance order left to right", () => {
    expect(TOMB_SYMBOLS).toEqual([
      "CIRCLE", "CRESCENT", "SQUARE", "BROKEN_BOX", "DOUBLE_V", "TRIANGLE", "CIRCLE_CRESCENT",
    ]);
    expect(TOMB_CANYON_ENTRANCES.map((entrance) => entrance.symbol)).toEqual([...TOMB_SYMBOLS]);
    const xs = TOMB_CANYON_ENTRANCES.map((entrance) => entrance.imageX);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  it("places the Arcane portal south of the Canyon waypoint", () => {
    expect(ARCANE_PORTAL_CANYON_POINT.x).toBeCloseTo(6396, 3);
    expect(ARCANE_PORTAL_CANYON_POINT.y).toBeGreaterThan(3115.333);
  });

  it("rolls one true tomb, one Kaa false tomb and five standard false tombs from a seed", () => {
    const first = rollSevenTombs(1337);
    const second = rollSevenTombs(1337);
    expect(first).toEqual(second);
    expect(TOMB_SYMBOLS).toContain(first.trueTombSymbol);
    expect(first.kaaTombSymbol).not.toBe(first.trueTombSymbol);
    const roles = first.instances.map((instance) => instance.role);
    expect(roles.filter((role) => role === "TRUE").length).toBe(1);
    expect(roles.filter((role) => role === "KAA_FALSE").length).toBe(1);
    expect(roles.filter((role) => role === "FALSE").length).toBe(5);
  });

  it("gives the true tomb the Orifice and each false tomb the left-arm chest and 7-9 bosses", () => {
    const state = createSevenTombsState(1337);
    for (const instance of state.instances) {
      if (instance.role === "TRUE") {
        expect(instance.layout).toBe("extra-large");
        expect(instance.orifice).toEqual({ approach: "southeast" });
        expect(instance.superChest).toBeNull();
      } else {
        expect(instance.superChest).toEqual({ arm: "left", uniqueGuards: 1 });
        expect(instance.bonusBoss).toBeTrue();
        expect(instance.baseBossCount).toBeGreaterThanOrEqual(7);
        expect(instance.baseBossCount).toBeLessThanOrEqual(9);
        expect(instance.orifice).toBeNull();
        expect(instance.ancientKaa).toBe(instance.role === "KAA_FALSE");
        expect(instance.layout).toBe(instance.role === "KAA_FALSE" ? "enlarged" : "three-arm");
      }
      expect(instance.monsterPool).toEqual(jasmine.arrayContaining([
        "apparition", "steelScarab", "preservedDead", "unraveler", "ghoulLord", "gorebelly",
      ]));
    }
    expect(tombRoleFor(state, state.trueTombSymbol)).toBe("TRUE");
    expect(tombRoleFor(state, state.kaaTombSymbol)).toBe("KAA_FALSE");
    expect(tombInstanceFor(state, state.trueTombSymbol).area).toBe("Tal Rasha's Tomb");
  });

  it("shows every symbol except the true one over Horazon's Journal", () => {
    const state = createSevenTombsState(1337);
    const hints = arcaneHintSymbols(state);
    expect(hints.length).toBe(6);
    expect(hints).not.toContain(state.trueTombSymbol);
    expect(new Set(hints).size).toBe(6);
    expect(hints).toEqual(TOMB_SYMBOLS.filter((symbol) => symbol !== state.trueTombSymbol));
  });

  it("carries the saved roll and the opened chamber back into the state", () => {
    const rolled = createSevenTombsState(1337);
    const restored = createSevenTombsState(9999, {
      ...rolled,
      journalRead: true,
      chamberOpened: true,
      activeSymbol: rolled.kaaTombSymbol,
    });
    expect(restored.trueTombSymbol).toBe(rolled.trueTombSymbol);
    expect(restored.kaaTombSymbol).toBe(rolled.kaaTombSymbol);
    expect(restored.journalRead).toBeTrue();
    expect(restored.chamberOpened).toBeTrue();
    expect(restored.activeSymbol).toBe(rolled.kaaTombSymbol);
  });

  it("rolls a bonus boss only when the super-chest arm is entered last", () => {
    const state = createSevenTombsState(1337);
    const falseTomb = state.instances.find((instance) => instance.role === "FALSE")!;
    expect(bonusBossUnlocked(falseTomb.role, "left", new Set(["center", "right"]))).toBeTrue();
    expect(bonusBossUnlocked(falseTomb.role, "left", new Set(["center"]))).toBeFalse();
    expect(bonusBossUnlocked(falseTomb.role, "left", new Set(["left", "center"]))).toBeFalse();
    expect(bonusBossUnlocked("TRUE", "left", new Set(["center", "right"]))).toBeFalse();
  });

  it("classifies the three tomb arms around their own points", () => {
    expect(tombArmForImagePoint(TOMB_ARM_POINTS.left.x, TOMB_ARM_POINTS.left.y)).toBe("left");
    expect(tombArmForImagePoint(TOMB_ARM_POINTS.center.x, TOMB_ARM_POINTS.center.y)).toBe("center");
    expect(tombArmForImagePoint(TOMB_ARM_POINTS.right.x, TOMB_ARM_POINTS.right.y)).toBe("right");
  });

  it("lights all seven floor symbols by the end of the Orifice sequence", () => {
    expect(orificeLightsForSequence(0)).toBe(0);
    expect(orificeLightsForSequence(ORIFICE_SEQUENCE_TOTAL_SECONDS / 2)).toBeGreaterThan(0);
    expect(orificeLightsForSequence(ORIFICE_SEQUENCE_TOTAL_SECONDS)).toBe(7);
  });
});
