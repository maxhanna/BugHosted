// Area levels (alvl) for every campaign zone, per D2 difficulty.
// Normal covers Act 1's 1 (Blood Moor) to 43 (Worldstone Chamber); Nightmare
// and Hell continue the same D2 progression. Zones are keyed by lower-case
// name, with "the " stripped for lookups.

export type D2ZoneDifficulty = "normal" | "nightmare" | "hell";
export type D2ZoneAreaLevels = Record<D2ZoneDifficulty, number>;

export const D2_ZONE_LEVELS: Readonly<Record<string, D2ZoneAreaLevels>> = {
  // Act 1
  "rogue encampment": { normal: 1, nightmare: 36, hell: 67 },
  "blood moor": { normal: 1, nightmare: 36, hell: 67 },
  "den of evil": { normal: 1, nightmare: 36, hell: 79 },
  "cold plains": { normal: 2, nightmare: 36, hell: 68 },
  "burial grounds": { normal: 3, nightmare: 36, hell: 80 },
  "the crypt": { normal: 3, nightmare: 37, hell: 83 },
  "crypt": { normal: 3, nightmare: 37, hell: 83 },
  "mausoleum": { normal: 3, nightmare: 37, hell: 85 },
  "the cave level 1": { normal: 2, nightmare: 36, hell: 77 },
  "cave level 1": { normal: 2, nightmare: 36, hell: 77 },
  "the cave level 2": { normal: 2, nightmare: 37, hell: 78 },
  "cave level 2": { normal: 2, nightmare: 37, hell: 78 },
  "stony field": { normal: 4, nightmare: 37, hell: 68 },
  "tristram": { normal: 6, nightmare: 39, hell: 76 },
  "underground passage level 1": { normal: 4, nightmare: 37, hell: 69 },
  "underground passage level 2": { normal: 4, nightmare: 38, hell: 83 },
  "dark wood": { normal: 5, nightmare: 38, hell: 68 },
  "the hole level 1": { normal: 5, nightmare: 38, hell: 80 },
  "hole level 1": { normal: 5, nightmare: 38, hell: 80 },
  "the hole level 2": { normal: 5, nightmare: 39, hell: 81 },
  "hole level 2": { normal: 5, nightmare: 39, hell: 81 },
  "black marsh": { normal: 6, nightmare: 38, hell: 69 },
  "forgotten tower": { normal: 7, nightmare: 38, hell: 75 },
  "tower cellar level 1": { normal: 7, nightmare: 38, hell: 75 },
  "tower cellar level 2": { normal: 7, nightmare: 39, hell: 76 },
  "tower cellar level 3": { normal: 7, nightmare: 40, hell: 77 },
  "tower cellar level 4": { normal: 7, nightmare: 41, hell: 78 },
  "tower cellar level 5": { normal: 7, nightmare: 42, hell: 79 },
  "tamoe highland": { normal: 8, nightmare: 39, hell: 69 },
  "pit level 1": { normal: 7, nightmare: 39, hell: 85 },
  "the pit level 1": { normal: 7, nightmare: 39, hell: 85 },
  "pit level 2": { normal: 7, nightmare: 40, hell: 85 },
  "the pit level 2": { normal: 7, nightmare: 40, hell: 85 },
  "monastery gate": { normal: 8, nightmare: 40, hell: 70 },
  "the monastery gate": { normal: 8, nightmare: 40, hell: 70 },
  "outer cloister": { normal: 9, nightmare: 40, hell: 70 },
  "barracks": { normal: 9, nightmare: 40, hell: 70 },
  "jail level 1": { normal: 10, nightmare: 41, hell: 71 },
  "jail level 2": { normal: 10, nightmare: 41, hell: 71 },
  "jail level 3": { normal: 10, nightmare: 41, hell: 71 },
  "inner cloister": { normal: 10, nightmare: 41, hell: 72 },
  "cathedral": { normal: 11, nightmare: 42, hell: 72 },
  "catacombs level 1": { normal: 11, nightmare: 42, hell: 72 },
  "catacombs level 2": { normal: 11, nightmare: 42, hell: 73 },
  "catacombs level 3": { normal: 12, nightmare: 43, hell: 73 },
  "catacombs level 4": { normal: 12, nightmare: 43, hell: 73 },
  "secret cow level": { normal: 28, nightmare: 64, hell: 81 },

  // Act 2
  "lut gholein": { normal: 13, nightmare: 43, hell: 74 },
  "rocky waste": { normal: 14, nightmare: 43, hell: 75 },
  "dry hills": { normal: 15, nightmare: 44, hell: 76 },
  "halls of the dead": { normal: 12, nightmare: 44, hell: 79 },
  "halls of the dead level 1": { normal: 12, nightmare: 44, hell: 79 },
  "halls of the dead level 2": { normal: 13, nightmare: 45, hell: 81 },
  "halls of the dead level 3": { normal: 13, nightmare: 45, hell: 82 },
  "sewers": { normal: 13, nightmare: 43, hell: 74 },
  "sewers level 1": { normal: 13, nightmare: 43, hell: 74 },
  "sewers level 2": { normal: 13, nightmare: 43, hell: 74 },
  "sewers level 3": { normal: 14, nightmare: 44, hell: 75 },
  "stony tomb": { normal: 12, nightmare: 44, hell: 79 },
  "stony tomb level 1": { normal: 12, nightmare: 44, hell: 78 },
  "stony tomb level 2": { normal: 12, nightmare: 44, hell: 79 },
  "far oasis": { normal: 16, nightmare: 45, hell: 76 },
  "maggot lair": { normal: 17, nightmare: 45, hell: 84 },
  "maggot lair level 1": { normal: 17, nightmare: 45, hell: 84 },
  "maggot lair level 2": { normal: 17, nightmare: 45, hell: 84 },
  "maggot lair level 3": { normal: 17, nightmare: 46, hell: 85 },
  "lost city": { normal: 17, nightmare: 46, hell: 77 },
  "valley of snakes": { normal: 18, nightmare: 46, hell: 77 },
  "claw viper temple": { normal: 14, nightmare: 47, hell: 82 },
  "claw viper temple level 1": { normal: 14, nightmare: 47, hell: 82 },
  "claw viper temple level 2": { normal: 14, nightmare: 47, hell: 83 },
  "harem": { normal: 13, nightmare: 47, hell: 78 },
  "harem level 2": { normal: 13, nightmare: 47, hell: 78 },
  "palace cellar": { normal: 13, nightmare: 47, hell: 78 },
  "palace cellar level 1": { normal: 13, nightmare: 47, hell: 78 },
  "palace cellar level 2": { normal: 13, nightmare: 47, hell: 78 },
  "palace cellar level 3": { normal: 13, nightmare: 48, hell: 78 },
  "arcane sanctuary": { normal: 14, nightmare: 48, hell: 79 },
  "canyon of the magi": { normal: 16, nightmare: 48, hell: 79 },
  "tal rasha's tomb": { normal: 17, nightmare: 49, hell: 80 },
  "tal rasha's chamber": { normal: 17, nightmare: 49, hell: 80 },
  "ancient tunnels": { normal: 17, nightmare: 46, hell: 85 },

  // Act 3
  "kurast docks": { normal: 21, nightmare: 49, hell: 79 },
  "spider forest": { normal: 21, nightmare: 49, hell: 79 },
  "spider cavern": { normal: 21, nightmare: 49, hell: 79 },
  "great marsh": { normal: 21, nightmare: 50, hell: 80 },
  "flayer jungle": { normal: 22, nightmare: 50, hell: 80 },
  "flayer dungeon level 1": { normal: 22, nightmare: 51, hell: 81 },
  "flayer dungeon level 2": { normal: 22, nightmare: 51, hell: 82 },
  "flayer dungeon level 3": { normal: 22, nightmare: 51, hell: 83 },
  "lower kurast": { normal: 22, nightmare: 52, hell: 80 },
  "kurast bazaar": { normal: 22, nightmare: 52, hell: 81 },
  "upper kurast": { normal: 23, nightmare: 52, hell: 81 },
  "kurast sewers level 1": { normal: 23, nightmare: 52, hell: 81 },
  "kurast sewers level 2": { normal: 23, nightmare: 52, hell: 81 },
  "kurast causeway": { normal: 24, nightmare: 53, hell: 81 },
  "travincal": { normal: 24, nightmare: 54, hell: 82 },
  "durance of hate": { normal: 25, nightmare: 55, hell: 83 },
  "swampy pit level 1": { normal: 21, nightmare: 51, hell: 80 },
  "swampy pit level 2": { normal: 21, nightmare: 51, hell: 81 },
  "swampy pit level 3": { normal: 21, nightmare: 51, hell: 82 },
  "ruined temple": { normal: 23, nightmare: 53, hell: 84 },
  "disused fane": { normal: 23, nightmare: 53, hell: 84 },
  "forgotten reliquary": { normal: 23, nightmare: 53, hell: 84 },
  "forgotten temple": { normal: 24, nightmare: 54, hell: 85 },
  "ruined fane": { normal: 24, nightmare: 54, hell: 85 },
  "disused reliquary": { normal: 24, nightmare: 54, hell: 85 },

  // Act 4
  "pandemonium fortress": { normal: 26, nightmare: 56, hell: 82 },
  "outer steppes": { normal: 26, nightmare: 56, hell: 82 },
  "plains of despair": { normal: 26, nightmare: 56, hell: 83 },
  "city of the damned": { normal: 27, nightmare: 57, hell: 84 },
  "river of flame": { normal: 27, nightmare: 57, hell: 85 },
  "chaos sanctuary": { normal: 28, nightmare: 58, hell: 85 },

  // Act 5
  "harrogath": { normal: 24, nightmare: 58, hell: 80 },
  "bloody foothills": { normal: 24, nightmare: 58, hell: 80 },
  "frigid highlands": { normal: 25, nightmare: 59, hell: 81 },
  "arreat plateau": { normal: 26, nightmare: 60, hell: 81 },
  "crystalline passage": { normal: 29, nightmare: 61, hell: 82 },
  "frozen river": { normal: 29, nightmare: 61, hell: 83 },
  "glacial trail": { normal: 29, nightmare: 61, hell: 83 },
  "drifter cavern": { normal: 29, nightmare: 61, hell: 84 },
  "frozen tundra": { normal: 27, nightmare: 60, hell: 81 },
  "ancient's way": { normal: 29, nightmare: 62, hell: 82 },
  "ancients' way": { normal: 29, nightmare: 62, hell: 82 },
  "icy cellar": { normal: 29, nightmare: 62, hell: 83 },
  "nihlathak's temple": { normal: 32, nightmare: 63, hell: 83 },
  "halls of anguish": { normal: 33, nightmare: 63, hell: 83 },
  "halls of pain": { normal: 34, nightmare: 64, hell: 84 },
  "halls of vaught": { normal: 36, nightmare: 64, hell: 84 },
  "arreat summit": { normal: 37, nightmare: 63, hell: 84 },
  "abaddon": { normal: 39, nightmare: 60, hell: 81 },
  "abbadon": { normal: 39, nightmare: 60, hell: 81 },
  "pit of acheron": { normal: 39, nightmare: 61, hell: 82 },
  "infernal pit": { normal: 39, nightmare: 62, hell: 83 },
  "worldstone keep": { normal: 39, nightmare: 65, hell: 85 },
  "worldstone keep level 1": { normal: 39, nightmare: 65, hell: 85 },
  "worldstone keep level 2": { normal: 40, nightmare: 65, hell: 85 },
  "worldstone keep level 3": { normal: 42, nightmare: 66, hell: 85 },
  "throne of destruction": { normal: 43, nightmare: 66, hell: 85 },
  "worldstone chamber": { normal: 43, nightmare: 66, hell: 85 },
};

const FALLBACK_AREA_LEVELS: D2ZoneAreaLevels = { normal: 1, nightmare: 36, hell: 67 };

function zoneKey(areaName: string): string {
  return areaName.trim().toLowerCase().replace(/^the /, "");
}

export function d2ZoneAreaLevels(areaName: string): D2ZoneAreaLevels {
  const key = zoneKey(areaName);
  return D2_ZONE_LEVELS[key] ?? D2_ZONE_LEVELS[areaName.trim().toLowerCase()] ?? { ...FALLBACK_AREA_LEVELS };
}

export function d2ZoneAreaLevel(areaName: string, difficulty: D2ZoneDifficulty): number {
  return d2ZoneAreaLevels(areaName)[difficulty];
}

/** D2's monster Treasure Class cap: ceil(mlvl / 3) * 3, minimum TC 3. */
export function d2MonsterTcCap(mlvl: number): number {
  const level = Math.max(1, Math.floor(mlvl));
  return Math.max(3, Math.ceil(level / 3) * 3);
}

/** D2's base item Treasure Class: ceil(qlvl / 3) * 3, minimum TC 3. */
export function d2BaseTc(qlvl: number): number {
  const level = Math.max(1, Math.floor(qlvl));
  return Math.max(3, Math.ceil(level / 3) * 3);
}

/**
 * D2's maximum affix level for an item instance. The runtime item level and
 * the base's static quality level combine first, then the base's magic level
 * (Circlets, Staves, Wands, Orbs) is added, or the quality-level penalty is
 * applied for ordinary bases.
 */
export function d2MaxAffixLevel(itemLevel: number, baseQlvl: number, magicLvl = 0): number {
  const ilvl = Math.max(1, Math.floor(itemLevel));
  const qlvl = Math.max(0, Math.floor(baseQlvl));
  const magic = Math.max(0, Math.floor(magicLvl));
  const effectiveLvl = Math.max(ilvl, qlvl);
  if (magic > 0) return effectiveLvl + magic;
  if (effectiveLvl < 99 - Math.floor(qlvl / 2)) return effectiveLvl - Math.floor(qlvl / 2);
  return 2 * effectiveLvl - 99;
}

/**
 * Charsi's Imbue affix level. storedIlvl is clamped only for a temporary
 * effective item level so high-qlvl bases such as Diadem unlock their affixes
 * without overwriting the persisted stored item level.
 */
export function d2ImbueAffixLevel(storedIlvl: number, baseQlvl: number, magicLvl = 0): number {
  const stored = Math.max(1, Math.floor(storedIlvl));
  const qlvl = Math.max(0, Math.floor(baseQlvl));
  const magic = Math.max(0, Math.floor(magicLvl));
  let effIlvl = Math.min(99, stored);
  if (qlvl > effIlvl) effIlvl = qlvl;
  let alvl: number;
  if (magic > 0) alvl = effIlvl + magic;
  else if (effIlvl < 99 - Math.trunc(qlvl / 2)) alvl = effIlvl - Math.trunc(qlvl / 2);
  else alvl = 2 * effIlvl - 99;
  return Math.min(99, alvl);
}

/** Weapon and armour racks drop at alvl - 1, capped at ilvl 84. */
export function d2RackItemLevel(areaLevel: number): number {
  return Math.max(1, Math.min(84, Math.floor(areaLevel) - 1));
}

/** Gambling creates items from clvl - 5 through clvl + 4. */
export function d2GambleItemLevel(clvl: number, roll = Math.random()): number {
  const level = Math.max(1, Math.floor(clvl));
  const offset = Math.min(9, Math.max(0, Math.floor(roll * 10)));
  return Math.max(1, level - 5 + offset);
}

export const D2_NORMAL_VENDOR_LEVEL_CAPS = [12, 20, 28, 36, 45] as const;

/**
 * NPC vendors sell at clvl + 5. In Normal, Acts 1-5 cap that item level at
 * 12, 20, 28, 36 and 45 respectively.
 */
export function d2VendorItemLevel(
  clvl: number,
  act = 1,
  difficulty: D2ZoneDifficulty = "normal",
): number {
  const base = Math.max(1, Math.floor(clvl)) + 5;
  if (difficulty !== "normal") return base;
  const index = Math.max(0, Math.min(D2_NORMAL_VENDOR_LEVEL_CAPS.length - 1, Math.floor(act) - 1));
  return Math.min(base, D2_NORMAL_VENDOR_LEVEL_CAPS[index]);
}

/** Horadric Cube crafting/reroll output item level. */
export function d2CubeOutputItemLevel(clvl: number, oldItemLevel: number): number {
  const level = Math.max(1, Math.floor(clvl));
  const old = Math.max(1, Math.floor(oldItemLevel));
  return Math.max(1, Math.floor(level * 0.5) + Math.floor(old * 0.5));
}
