/**
 * Diablo II's shrines, as the game's own shrine table gives them: the name a
 * hero reads over the stone, the message it speaks, how long its gift holds and
 * how long the stone waits before it can be used again.
 *
 * A duration of 0 means the shrine pays at once and holds nothing; a recharge
 * of 0 means the stone never comes back, as the book prints for the Portal,
 * Fire, Explosive, Poison, Monster and Gem shrines.
 */

export interface D2ShrineType {
  /** The game's own id for the shrine, used by the run to tell its gifts apart. */
  id: string;
  /** The name shown over the stone. */
  name: string;
  /** The message the shrine speaks when it is used. */
  message: string;
  /** Seconds the gift holds; 0 when the shrine pays at once. */
  durationSeconds: number;
  /** Seconds before the stone can be used again; 0 when it never recharges. */
  rechargeSeconds: number;
}

/** Every shrine in Diablo II's book, keyed by the id this game uses. */
export const D2_SHRINE_TYPES: Record<string, D2ShrineType> = {
  manaRecharge: {
    id: "manaRecharge",
    name: "Mana Recharge Shrine",
    message: "Your spiritual forces recover more quickly",
    durationSeconds: 96,
    rechargeSeconds: 240,
  },
  armor: {
    id: "armor",
    name: "Armor Shrine",
    message: "Your skin hardens...",
    durationSeconds: 96,
    rechargeSeconds: 240,
  },
  combat: {
    id: "combat",
    name: "Combat Shrine",
    message: "You feel ready for combat",
    durationSeconds: 96,
    rechargeSeconds: 240,
  },
  resistFire: {
    id: "resistFire",
    name: "Resist Fire Shrine",
    message: "You no longer fear fire...",
    durationSeconds: 144,
    rechargeSeconds: 240,
  },
  resistCold: {
    id: "resistCold",
    name: "Resist Cold Shrine",
    message: "You no longer fear the cold...",
    durationSeconds: 144,
    rechargeSeconds: 240,
  },
  resistLightning: {
    id: "resistLightning",
    name: "Resist Lightning Shrine",
    message: "You no longer fear lightning..",
    durationSeconds: 144,
    rechargeSeconds: 240,
  },
  resistPoison: {
    id: "resistPoison",
    name: "Resist Poison Shrine",
    message: "You no longer fear poison..",
    durationSeconds: 144,
    rechargeSeconds: 240,
  },
  skill: {
    id: "skill",
    name: "Skill Shrine",
    message: "You feel more skillful",
    durationSeconds: 96,
    rechargeSeconds: 240,
  },
  stamina: {
    id: "stamina",
    name: "Stamina Shrine",
    message: "The weight of the world feels lighter on your shoulders...",
    durationSeconds: 192,
    rechargeSeconds: 240,
  },
  experience: {
    id: "experience",
    name: "Experience Shrine",
    message: "Your experience teaches you well...",
    durationSeconds: 144,
    rechargeSeconds: 0,
  },
  refilling: {
    id: "refilling",
    name: "Refilling Shrine",
    message: "You feel refreshed",
    durationSeconds: 0,
    rechargeSeconds: 96,
  },
  health: {
    id: "health",
    name: "Health Shrine",
    message: "You feel healthy",
    durationSeconds: 0,
    rechargeSeconds: 240,
  },
  mana: {
    id: "mana",
    name: "Mana Shrine",
    message: "You feel recharged",
    durationSeconds: 0,
    rechargeSeconds: 240,
  },
  portal: {
    id: "portal",
    name: "Portal Shrine",
    message: "The freedom to go home...",
    durationSeconds: 0,
    rechargeSeconds: 0,
  },
  fire: {
    id: "fire",
    name: "Fire Shrine",
    message: "A fiery death...",
    durationSeconds: 0,
    rechargeSeconds: 0,
  },
  explosive: {
    id: "explosive",
    name: "Explosive Shrine",
    message: "A circle of flame...",
    durationSeconds: 0,
    rechargeSeconds: 0,
  },
  poison: {
    id: "poison",
    name: "Poison Shrine",
    message: "A circle of death...",
    durationSeconds: 0,
    rechargeSeconds: 0,
  },
  monster: {
    id: "monster",
    name: "Monster Shrine",
    message: "Death's advocate approaches...",
    durationSeconds: 0,
    rechargeSeconds: 0,
  },
  gem: {
    id: "gem",
    name: "Gem Shrine",
    message: "A marvelous gem...",
    durationSeconds: 0,
    rechargeSeconds: 0,
  },
};

/**
 * Each act's own shrine stones. The shrine art and the set a stone can offer
 * change with the act, so the pools do not repeat: a desert stone is not the
 * forest altar, and the hell shrines do not sell a portal home.
 */
export const D2_ACT_SHRINE_POOLS: Record<number, readonly string[]> = {
  1: [
    "armor", "combat", "resistFire", "resistCold", "resistLightning",
    "resistPoison", "skill", "stamina", "experience", "manaRecharge",
    "refilling", "health", "mana", "gem",
  ],
  2: [
    "manaRecharge", "combat", "resistFire", "resistCold", "resistLightning",
    "resistPoison", "skill", "experience", "refilling", "health", "mana",
    "portal", "fire", "poison",
  ],
  3: [
    "armor", "combat", "resistFire", "resistCold", "resistLightning",
    "resistPoison", "skill", "experience", "health", "mana", "monster",
    "gem", "explosive",
  ],
  4: [
    "combat", "resistFire", "resistLightning", "resistPoison", "skill",
    "experience", "health", "mana", "fire", "monster",
  ],
  5: [
    "armor", "combat", "resistCold", "resistPoison", "skill", "stamina",
    "experience", "health", "mana", "portal", "explosive", "gem",
  ],
};

/** The act's pool, as the shrine records the game reads. */
export function shrineTypesForAct(act: number): readonly D2ShrineType[] {
  const pool = D2_ACT_SHRINE_POOLS[act] ?? D2_ACT_SHRINE_POOLS[1];
  return pool.map((id) => D2_SHRINE_TYPES[id]).filter((type): type is D2ShrineType => !!type);
}

/**
 * The slot an area's stone takes from its act's pool. The same area always
 * finds the same shrine, and two names rarely share a slot.
 */
export function shrineIndexForArea(poolLength: number, areaName: string): number {
  if (poolLength <= 0) return 0;
  let hash = 0;
  for (let index = 0; index < areaName.length; index += 1) {
    hash = (hash + areaName.charCodeAt(index)) % 100_000;
  }
  return hash % poolLength;
}

/** The shrine an area's stone offers, read off the act and the area's name. */
export function shrineTypeForArea(act: number, areaName: string): D2ShrineType {
  const types = shrineTypesForAct(act);
  return types[shrineIndexForArea(types.length, areaName)];
}
