/**
 * Act III's six Kurast temples.
 *
 * Ownership and the quest target are fixed by the campaign, never by a seed:
 * Ruined Temple and Disused Fane open from Kurast Bazaar, Forgotten Reliquary
 * and Forgotten Temple from Upper Kurast, and Ruined Fane and Disused Reliquary
 * from Kurast Causeway.  Only the surface entrance pick and the interior layout
 * pick come from the seed, so changing the seed can move or restyle a temple
 * without ever moving it to another zone or moving Lam Esen's Tome out of the
 * Ruined Temple.
 */

export type KurastTempleId =
  | "ruined_temple"
  | "disused_fane"
  | "forgotten_temple"
  | "forgotten_reliquary"
  | "disused_reliquary"
  | "ruined_fane";

export type KurastTempleZone = "kurast_bazaar" | "upper_kurast" | "kurast_causeway";
export type KurastTempleEntranceKind = "temple";

export interface KurastCellPoint {
  readonly x: number;
  readonly y: number;
}

export interface KurastTempleEntranceSlot {
  readonly id: string;
  readonly zone: KurastTempleZone;
  readonly side: "west" | "east" | "northwest" | "southeast" | "center";
  readonly cell: KurastCellPoint;
  readonly label: string;
}

export interface KurastTemplePlacement {
  readonly id: KurastTempleId;
  readonly area: string;
  readonly parentZone: KurastTempleZone;
  readonly parentArea: string;
  readonly hasQuestTome: boolean;
  readonly layoutCount: number;
  readonly layoutVariant: number;
  readonly entranceSlot: string;
  readonly entranceCell: KurastCellPoint;
}

interface KurastTempleDefinition {
  readonly id: KurastTempleId;
  readonly area: string;
  readonly parentZone: KurastTempleZone;
  readonly parentArea: string;
  readonly hasQuestTome: boolean;
  readonly layoutCount: number;
  readonly fixedEntranceSlot?: string;
  readonly templeExitCell: KurastCellPoint;
}

/** The seed 1337 room plan's surface entrances, in the order the RNG picks them. */
const KURAST_TEMPLE_SLOTS: Readonly<Record<KurastTempleZone, readonly KurastTempleEntranceSlot[]>> = {
  kurast_bazaar: [
    { id: "kurast_bazaar_temple_east", zone: "kurast_bazaar", side: "east", cell: { x: 52, y: 12 }, label: "The eastern temple in Kurast Bazaar" },
    { id: "kurast_bazaar_temple_west", zone: "kurast_bazaar", side: "west", cell: { x: 20, y: 12 }, label: "The western temple in Kurast Bazaar" },
  ],
  upper_kurast: [
    { id: "upper_kurast_temple_center", zone: "upper_kurast", side: "center", cell: { x: 44, y: 44 }, label: "The central temple in Upper Kurast" },
    { id: "upper_kurast_temple_west", zone: "upper_kurast", side: "west", cell: { x: 12, y: 12 }, label: "The western temple in Upper Kurast" },
  ],
  kurast_causeway: [
    { id: "causeway_nw_extension", zone: "kurast_causeway", side: "northwest", cell: { x: 12, y: 4 }, label: "The northwest extension of the Kurast Causeway" },
    { id: "causeway_se_roof", zone: "kurast_causeway", side: "southeast", cell: { x: 36, y: 12 }, label: "The pillared rectangular roof on the southeast side of the Kurast Causeway" },
  ],
};

/**
 * The six temples in their stable campaign order.  Ruined Temple is the only
 * one whose bookstand carries Lam Esen's Tome; Forgotten Temple is quest-free.
 */
export const KURAST_TEMPLE_DEFINITIONS: readonly KurastTempleDefinition[] = [
  {
    id: "ruined_temple", area: "Ruined Temple",
    parentZone: "kurast_bazaar", parentArea: "Kurast Bazaar",
    hasQuestTome: true, layoutCount: 3, templeExitCell: { x: 12, y: 4 },
  },
  {
    id: "disused_fane", area: "Disused Fane",
    parentZone: "kurast_bazaar", parentArea: "Kurast Bazaar",
    hasQuestTome: false, layoutCount: 2, templeExitCell: { x: 12, y: 4 },
  },
  {
    id: "forgotten_temple", area: "Forgotten Temple",
    parentZone: "upper_kurast", parentArea: "Upper Kurast",
    hasQuestTome: false, layoutCount: 2, templeExitCell: { x: 12, y: 20 },
  },
  {
    id: "forgotten_reliquary", area: "Forgotten Reliquary",
    parentZone: "upper_kurast", parentArea: "Upper Kurast",
    hasQuestTome: false, layoutCount: 2, templeExitCell: { x: 12, y: 4 },
  },
  {
    id: "disused_reliquary", area: "Disused Reliquary",
    parentZone: "kurast_causeway", parentArea: "Kurast Causeway",
    hasQuestTome: false, layoutCount: 2, fixedEntranceSlot: "causeway_nw_extension",
    templeExitCell: { x: 12, y: 4 },
  },
  {
    id: "ruined_fane", area: "Ruined Fane",
    parentZone: "kurast_causeway", parentArea: "Kurast Causeway",
    hasQuestTome: false, layoutCount: 2, fixedEntranceSlot: "causeway_se_roof",
    templeExitCell: { x: 4, y: 12 },
  },
];

export interface DeterministicRng {
  /** The next unsigned 32-bit draw. */
  nextUint(): number;
  /** A deterministic integer in [0, count). */
  nextInt(count: number): number;
  /** Pick an unused surface entrance slot for a zone. */
  pickSlot(zone: KurastTempleZone, kind: KurastTempleEntranceKind): string;
}

/** Mulberry32: small, fast, and identical on every client for a given seed. */
export function createDeterministicRng(seed: number): DeterministicRng {
  let state = (Math.floor(Number.isFinite(seed) ? seed : 1337) >>> 0) || 1;
  const remaining = new Map<KurastTempleZone, KurastTempleEntranceSlot[]>();

  const nextUint = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return (value ^ (value >>> 14)) >>> 0;
  };

  const nextInt = (count: number): number => {
    const size = Math.floor(count);
    if (size <= 1) {
      if (size === 1) nextUint();
      return 0;
    }
    return nextUint() % size;
  };

  const pickSlot = (zone: KurastTempleZone, kind: KurastTempleEntranceKind): string => {
    if (kind !== "temple") throw new Error(`Unknown Kurast temple entrance kind: ${String(kind)}`);
    let slots = remaining.get(zone);
    if (!slots) {
      slots = [...KURAST_TEMPLE_SLOTS[zone]];
      remaining.set(zone, slots);
    }
    if (!slots.length) throw new Error(`No Kurast temple entrance slot left in ${zone}`);
    const index = nextInt(slots.length);
    return slots.splice(index, 1)[0]!.id;
  };

  return { nextUint, nextInt, pickSlot };
}

/** Resolve one surface slot by id. */
export function kurastTempleEntranceSlot(
  zone: KurastTempleZone,
  slotId: string,
): KurastTempleEntranceSlot {
  const slot = KURAST_TEMPLE_SLOTS[zone].find((candidate) => candidate.id === slotId);
  if (!slot) throw new Error(`Unknown Kurast temple entrance slot ${slotId} in ${zone}`);
  return slot;
}

/**
 * Build the six temple placements for a map seed.
 *
 * The seed is used only for placement inside a zone and the interior layout
 * variant.  Every temple keeps its fixed parent zone and quest flag, so seed
 * 1337 (or any other seed) cannot swap temple ownership or move Lam Esen's Tome
 * out of the Ruined Temple.
 */
export function buildKurastTemples(mapSeed = 1337): KurastTemplePlacement[] {
  const rng = createDeterministicRng(mapSeed);
  return KURAST_TEMPLE_DEFINITIONS.map((definition): KurastTemplePlacement => {
    const layoutVariant = rng.nextInt(definition.layoutCount);
    const entranceSlot = definition.fixedEntranceSlot
      ?? rng.pickSlot(definition.parentZone, "temple");
    const slot = kurastTempleEntranceSlot(definition.parentZone, entranceSlot);
    return {
      id: definition.id,
      area: definition.area,
      parentZone: definition.parentZone,
      parentArea: definition.parentArea,
      hasQuestTome: definition.hasQuestTome,
      layoutCount: definition.layoutCount,
      layoutVariant,
      entranceSlot,
      entranceCell: { ...slot.cell },
    };
  });
}

const KURAST_TEMPLES_BY_AREA: ReadonlyMap<string, KurastTemplePlacement> = new Map(
  buildKurastTemples(1337).map((temple) => [temple.area, temple]),
);

/** The seed-1337 placement of an area when it is one of the six temples. */
export function kurastTempleForArea(area: string): KurastTemplePlacement | undefined {
  return KURAST_TEMPLES_BY_AREA.get(area);
}

/** Whether an area's temple carries Lam Esen's Tome bookstand. */
export function hasKurastTempleQuestTome(area: string): boolean {
  return KURAST_TEMPLE_DEFINITIONS.some((temple) => temple.area === area && temple.hasQuestTome);
}
