import {
  D2_CONTAINER_TC_ROWS,
  D2_ITEM_RATIO_ROWS,
  type D2ContainerTcRow,
  type D2ItemRatioRow,
} from "./d2-container-treasure-classes.generated";

export type Difficulty = "normal" | "nightmare" | "hell";
export type ContainerTier = "A" | "B" | "C";
export type ContainerQuality =
  | "unique"
  | "set"
  | "rare"
  | "magic"
  | "superior"
  | "normal"
  | "inferior";

export interface TcEntry {
  code: string;
  prob: number;
}

export interface TreasureClassRow extends D2ContainerTcRow {
  // Re-declared so callers see the public shape from the container spec.
  items: readonly TcEntry[];
}

export interface ContainerLeaf {
  code: string;
  tc: TreasureClassRow;
  mf: number;
}

export function act2ContainerTcName(
  difficulty: Difficulty,
  tier: ContainerTier,
): string {
  if (difficulty === "nightmare") return `Act 2 (N) Chest ${tier}`;
  if (difficulty === "hell") return `Act 2 (H) Chest ${tier}`;
  return `Act 2 Chest ${tier}`;
}

export function effectiveNoDrop(
  noDrop: number,
  probSum: number,
  additionalPlayers: number,
  closePartiedPlayers: number,
): number {
  if (noDrop <= 0 || probSum <= 0) return 0;
  const n = Math.trunc(1 + additionalPlayers / 2 + closePartiedPlayers / 2);
  if (n <= 1) return noDrop;
  const p = noDrop / (noDrop + probSum);
  return Math.trunc(probSum / (1 / Math.pow(p, n) - 1));
}

export function resolveContainerDrops(
  tcName: string,
  table: Readonly<Record<string, TreasureClassRow>>,
  additionalPlayers: number,
  closePartiedPlayers: number,
  rng: () => number = Math.random,
  out: ContainerLeaf[] = [],
): ContainerLeaf[] {
  const row = table[tcName];
  if (!row) return out;
  const picks = row.picks === 0 ? 1 : row.picks;

  if (picks < 0) {
    let remaining = Math.abs(picks);
    for (const entry of row.items) {
      const count = Math.min(remaining, entry.prob);
      for (let i = 0; i < count; i++) {
        if (table[entry.code]) {
          resolveContainerDrops(
            entry.code,
            table,
            additionalPlayers,
            closePartiedPlayers,
            rng,
            out,
          );
        } else {
          out.push({ code: entry.code, tc: row, mf: 0 });
        }
      }
      remaining -= count;
      if (remaining <= 0) break;
    }
    return out;
  }

  const probSum = row.items.reduce((sum, entry) => sum + entry.prob, 0);
  const noDrop = effectiveNoDrop(
    row.noDrop,
    probSum,
    additionalPlayers,
    closePartiedPlayers,
  );
  const total = probSum + noDrop;
  if (total <= 0) return out;

  for (let p = 0; p < picks; p++) {
    let roll = rng() * total;
    if (roll < noDrop) continue;
    roll -= noDrop;
    for (const entry of row.items) {
      roll -= entry.prob;
      if (roll < 0) {
        if (table[entry.code]) {
          resolveContainerDrops(
            entry.code,
            table,
            additionalPlayers,
            closePartiedPlayers,
            rng,
            out,
          );
        } else {
          out.push({ code: entry.code, tc: row, mf: 0 });
        }
        break;
      }
    }
  }
  return out;
}

export function containerTable(): Readonly<Record<string, TreasureClassRow>> {
  return D2_CONTAINER_TC_ROWS as Readonly<Record<string, TreasureClassRow>>;
}

export function itemRatioTable(): readonly D2ItemRatioRow[] {
  return D2_ITEM_RATIO_ROWS;
}

/**
 * Roll item quality from itemratio.txt and the TC's 1024-scale quality
 * columns. Poppables pass mf = 0, so the player's Magic Find never applies.
 */
export function rollContainerQuality(
  tc: Pick<TreasureClassRow, "unique" | "set" | "rare" | "magic">,
  ilvl: number,
  qlvl: number,
  mf = 0,
  rng: () => number = Math.random,
  rows: readonly D2ItemRatioRow[] = D2_ITEM_RATIO_ROWS,
  uber = false,
  classSpecific = false,
): ContainerQuality {
  const row = rows.find((entry) =>
    entry.version === 1
    && entry.uber === (uber ? 1 : 0)
    && entry.classSpecific === (classSpecific ? 1 : 0)
  ) ?? rows.find((entry) => entry.version === 1) ?? rows[0];
  if (!row) return "normal";
  const chanceFor = (
    base: number,
    divisor: number,
    min: number,
    tcModifier: number,
    effectiveMf: number,
  ): number => {
    let chance = Math.max(0, base - Math.trunc((ilvl - qlvl) / Math.max(1, divisor))) * 128;
    if (min > 0 && chance < min) chance = min;
    if (effectiveMf > 0) chance = chance * 100 / (100 + effectiveMf);
    return chance - (chance * Math.max(0, Math.min(1024, tcModifier))) / 1024;
  };
  const pass = (chance: number): boolean => chance <= 128 || rng() * chance < 128;
  const uniqueMf = mf > 0 ? mf * 250 / (mf + 250) : 0;
  const setMf = mf > 0 ? mf * 500 / (mf + 500) : 0;
  const rareMf = mf > 0 ? mf * 600 / (mf + 600) : 0;
  const magicMf = Math.max(0, mf);

  if (pass(chanceFor(row.unique, row.uniqueDivisor, row.uniqueMin, tc.unique, uniqueMf))) {
    return "unique";
  }
  if (pass(chanceFor(row.set, row.setDivisor, row.setMin, tc.set, setMf))) {
    return "set";
  }
  if (pass(chanceFor(row.rare, row.rareDivisor, row.rareMin, tc.rare, rareMf))) {
    return "rare";
  }
  if (pass(chanceFor(row.magic, row.magicDivisor, row.magicMin, tc.magic, magicMf))) {
    return "magic";
  }
  if (pass(chanceFor(row.hiQuality, row.hiQualityDivisor, 0, 0, 0))) {
    return "superior";
  }
  if (pass(chanceFor(row.normal, row.normalDivisor, 0, 0, 0))) {
    return "normal";
  }
  return "inferior";
}
