// ============================================================================
// ACT III QUESTS: "KHALIM'S WILL" (Q3) & "THE BLACKENED TEMPLE" (Q5)
// Complete state machine, drop rules, Cube recipe, and Compelling Orb logic
// ============================================================================

export type QuestStatus =
  | 'NOT_STARTED'
  | 'ACTIVE_COLLECT_RELICS'
  | 'READY_TO_TRANSMUTE'
  | 'READY_TO_SMASH_ORB'
  | 'COMPLETED';

export type RelicItemId =
  | 'khalims_eye'
  | 'khalims_brain'
  | 'khalims_heart'
  | 'khalims_flail'
  | 'khalims_will'
  | 'horadric_cube';

export interface ItemInstance {
  uid: string;
  itemId: RelicItemId | string;
  name: string;
  gridWidth: number;
  gridHeight: number;
  isQuestItem: boolean;
  stats?: {
    levelReq: number;
    strReq: number;
    dexReq: number;
    minDamage: number;
    maxDamage: number;
    iasPercent: number;
    attackRating: number;
    lightningMin: number;
    lightningMax: number;
    lifeLeechPercent: number;
    manaLeechPercent: number;
    damageToUndeadPercent: number;
  };
}

export interface PlayerQuestState {
  khalimsWillStatus: QuestStatus;
  blackenedTempleStatus: 'NOT_STARTED' | 'ACTIVE' | 'COMPLETED';
  councilSuperUniquesKilledInRun: Set<string>;
  compellingOrbSmashed: boolean;
  duranceStairsUnlocked: boolean;
  khalimsFlailPickedUpForDifficulty?: boolean;
  inventory: ItemInstance[];
  personalStash?: ItemInstance[];
  equippedMainHand: ItemInstance | null;
  cubeContents: ItemInstance[];
}

export interface WorldObject {
  id: string;
  type: 'COMPELLING_ORB' | 'DURANCE_STAIRS' | 'GOLDEN_CHEST';
  areaId: string;
  isDestroyed?: boolean;
  isOpen?: boolean;
}

// ----------------------------------------------------------------------------
// 1. ITEM DEFINITIONS
// ----------------------------------------------------------------------------

function createItemUid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `act3-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const RELIC_DEFINITIONS: Record<RelicItemId, () => ItemInstance> = {
  khalims_eye: () => ({
    uid: createItemUid(),
    itemId: 'khalims_eye',
    name: "Khalim's Eye",
    gridWidth: 1,
    gridHeight: 1,
    isQuestItem: true,
  }),
  khalims_brain: () => ({
    uid: createItemUid(),
    itemId: 'khalims_brain',
    name: "Khalim's Brain",
    gridWidth: 1,
    gridHeight: 1,
    isQuestItem: true,
  }),
  khalims_heart: () => ({
    uid: createItemUid(),
    itemId: 'khalims_heart',
    name: "Khalim's Heart",
    gridWidth: 1,
    gridHeight: 1,
    isQuestItem: true,
  }),
  khalims_flail: () => ({
    uid: createItemUid(),
    itemId: 'khalims_flail',
    name: "Khalim's Flail",
    gridWidth: 2,
    gridHeight: 3,
    isQuestItem: true,
    stats: {
      levelReq: 0,
      strReq: 41,
      dexReq: 35,
      minDamage: 1,
      maxDamage: 15,
      iasPercent: 50,
      attackRating: 40,
      lightningMin: 1,
      lightningMax: 20,
      lifeLeechPercent: 0,
      manaLeechPercent: 0,
      damageToUndeadPercent: 50,
    },
  }),
  khalims_will: () => ({
    uid: createItemUid(),
    itemId: 'khalims_will',
    name: "Khalim's Will",
    gridWidth: 2,
    gridHeight: 3,
    isQuestItem: true,
    stats: {
      levelReq: 0,
      strReq: 0,
      dexReq: 0,
      minDamage: 1,
      maxDamage: 15,
      iasPercent: 50,
      attackRating: 40,
      lightningMin: 1,
      lightningMax: 40,
      lifeLeechPercent: 6,
      manaLeechPercent: 6,
      damageToUndeadPercent: 50,
    },
  }),
  horadric_cube: () => ({
    uid: createItemUid(),
    itemId: 'horadric_cube',
    name: 'Horadric Cube',
    gridWidth: 2,
    gridHeight: 2,
    isQuestItem: true,
  }),
};

// ----------------------------------------------------------------------------
// 2. RELIC LOCATIONS & DROP RULES
// ----------------------------------------------------------------------------

const GOLDEN_CHEST_RELIC_MAP: Record<string, RelicItemId> = {
  spider_cavern: 'khalims_eye',       // Spider Forest -> Spider Cavern
  flayer_dungeon_3: 'khalims_brain',  // Flayer Jungle -> Flayer Dungeon Lvl 3
  kurast_sewers_2: 'khalims_heart',   // Kurast Bazaar / Upper Kurast -> Sewers Lvl 2
};

const COUNCIL_SUPER_UNIQUES = new Set([
  'Geleb Flamefinger',
  'Ismail Vilehand',
  'Toorc Icefist',
]);

function playerHasItem(state: PlayerQuestState, itemId: RelicItemId): boolean {
  const allItems = [
    ...state.inventory,
    ...(state.personalStash ?? []),
    ...state.cubeContents,
    ...(state.equippedMainHand ? [state.equippedMainHand] : []),
  ];
  return allItems.some((item) => item.itemId === itemId);
}

/** Holding Khalim's Will counts as owning all four base relics. */
function playerOwnsKhalimRelic(state: PlayerQuestState, itemId: RelicItemId): boolean {
  return playerHasItem(state, itemId) || playerHasItem(state, 'khalims_will');
}

/**
 * Call when a player opens a Golden Chest in any dungeon.
 * Drops the area's corresponding Khalim relic if the quest is incomplete and player lacks it.
 */
export function onGoldenChestOpened(
  state: PlayerQuestState,
  areaId: string
): ItemInstance[] {
  const drops: ItemInstance[] = [];
  if (state.khalimsWillStatus === 'COMPLETED') return drops;

  const relicId = GOLDEN_CHEST_RELIC_MAP[areaId];
  if (!relicId) return drops;

  if (!playerOwnsKhalimRelic(state, relicId)) {
    drops.push(RELIC_DEFINITIONS[relicId]());
  }

  refreshQuestLogState(state);
  return drops;
}

/**
 * Call when a High Council member dies in Travincal.
 * - Second Super Unique killed drops a fallback Horadric Cube if the player doesn't own one.
 * - Killing all 3 Super Uniques drops Khalim's Flail (if needed) and completes "The Blackened Temple".
 */
export function onCouncilMemberKilled(
  state: PlayerQuestState,
  monsterName: string,
  areaId: string
): ItemInstance[] {
  const drops: ItemInstance[] = [];
  if (areaId !== 'travincal') return drops;

  if (COUNCIL_SUPER_UNIQUES.has(monsterName)) {
    state.councilSuperUniquesKilledInRun.add(monsterName);
    const killCount = state.councilSuperUniquesKilledInRun.size;

    // The first Super Unique Council kill is the source for the Flail. An
    // eligible player who lacks the Cube also gets a fallback Cube.
    if (killCount === 1 && state.khalimsWillStatus !== 'COMPLETED') {
      if (!playerOwnsKhalimRelic(state, 'khalims_flail')) {
        drops.push(RELIC_DEFINITIONS.khalims_flail());
      }
      if (!playerHasItem(state, 'horadric_cube')) {
        drops.push(RELIC_DEFINITIONS.horadric_cube());
      }
    }

    if (killCount >= COUNCIL_SUPER_UNIQUES.size) {
      state.blackenedTempleStatus = 'COMPLETED';
    }
  }

  refreshQuestLogState(state);
  return drops;
}

// ----------------------------------------------------------------------------
// 3. HORADRIC CUBE TRANSMUTATION RECIPE
// ----------------------------------------------------------------------------

const REQUIRED_RELICS: RelicItemId[] = [
  'khalims_eye',
  'khalims_brain',
  'khalims_heart',
  'khalims_flail',
];

/**
 * Call when the player clicks "Transmute" inside the Horadric Cube UI.
 * Returns true if Khalim's Will was forged.
 */
export function tryTransmuteKhalimsWill(state: PlayerQuestState): {
  success: boolean;
  message: string;
} {
  if (state.cubeContents.length !== 4) {
    return { success: false, message: 'Invalid Horadric Cube combination.' };
  }

  const presentIds = new Set(state.cubeContents.map((i) => i.itemId));
  const hasAllFour = REQUIRED_RELICS.every((req) => presentIds.has(req));

  if (!hasAllFour) {
    return { success: false, message: 'Missing required Khalim relics.' };
  }

  // Consume all 4 relics and produce Khalim's Will
  state.cubeContents = [RELIC_DEFINITIONS.khalims_will()];
  state.khalimsWillStatus = 'READY_TO_SMASH_ORB';

  return {
    success: true,
    message: "You have forged Khalim's Will. Smash the Compelling Orb in Travincal!",
  };
}

// ----------------------------------------------------------------------------
// 4. SMASHING THE COMPELLING ORB & UNLOCKING DURANCE OF HATE
// ----------------------------------------------------------------------------

/**
 * Call when the player performs a melee swing / interaction against the Compelling Orb
 * inside Travincal's Blackened Temple.
 */
export function onHitCompellingOrb(
  state: PlayerQuestState,
  orb: WorldObject,
  duranceStairs: WorldObject
): {
  smashed: boolean;
  triggerRedMistVfx: boolean;
  message: string;
} {
  if (orb.isDestroyed || state.compellingOrbSmashed) {
    return {
      smashed: false,
      triggerRedMistVfx: false,
      message: 'The Compelling Orb is already shattered.',
    };
  }

  // Must have Khalim's Will equipped in main hand (D2R melee hit requirement)
  if (state.equippedMainHand?.itemId !== 'khalims_will') {
    return {
      smashed: false,
      triggerRedMistVfx: false,
      message: 'I cannot destroy this without Khalim\'s Will.',
    };
  }

  // Destroy Orb, consume Khalim's Will, open Durance of Hate Level 1 stairs
  orb.isDestroyed = true;
  state.equippedMainHand = null; // Consumed on impact
  state.compellingOrbSmashed = true;
  state.duranceStairsUnlocked = true;
  duranceStairs.isOpen = true;
  state.khalimsWillStatus = 'COMPLETED';

  return {
    smashed: true,
    triggerRedMistVfx: true,
    message: 'The Compelling Orb shatters! The passage to the Durance of Hate is open.',
  };
}

/**
 * D2R Patch 2.4+ Progression Gate:
 * Prevents entering Durance of Hate via stairs or Town Portal until the Orb is smashed.
 */
export function canEnterDuranceOfHate(state: PlayerQuestState): boolean {
  return state.compellingOrbSmashed && state.duranceStairsUnlocked;
}

// ----------------------------------------------------------------------------
// 5. QUEST LOG STATE SYNCHRONIZATION
// ----------------------------------------------------------------------------

export function refreshQuestLogState(state: PlayerQuestState): void {
  if (state.compellingOrbSmashed) {
    state.khalimsWillStatus = 'COMPLETED';
    return;
  }

  if (playerHasItem(state, 'khalims_will')) {
    state.khalimsWillStatus = 'READY_TO_SMASH_ORB';
    return;
  }

  const hasAllRelics = REQUIRED_RELICS.every((id) => playerHasItem(state, id));
  if (hasAllRelics) {
    state.khalimsWillStatus = 'READY_TO_TRANSMUTE';
    return;
  }

  const hasAnyRelic = REQUIRED_RELICS.some((id) => playerHasItem(state, id));
  if (hasAnyRelic && state.khalimsWillStatus === 'NOT_STARTED') {
    state.khalimsWillStatus = 'ACTIVE_COLLECT_RELICS';
  }
}
