/**
 * How the campaign's areas are joined: Diablo II's own hybrid of seamless
 * overworld rims and discrete interiors.
 *
 * Every leg is one of three things:
 *
 * - `walk`     the two areas share the same ground. The hero crosses the rim,
 *              gate or bridge and is simply in the next area; nothing is
 *              clicked and nothing loads in a separate step.
 * - `interact` a doorway, staircase, cave mouth or portal on the floor. The
 *              rim between the areas is a wall: the hero has to reach the
 *              object and click it.
 * - `act`      the story's own jumps between acts (Warriv, Meshif, the red
 *              portal, Tyrael). Those are never walked.
 *
 * Which areas connect is not decided here: `d2-campaign-book.ts` holds the
 * book's own map of the campaign, and every leg below is read off it. Where
 * the book's route runs through ground this project has not built, its legs
 * fold onto one `walk` whose `via` names that missing ground. Act I now has a
 * distinct world for every area, including every Jail and Catacombs level.
 *
 * `d2-campaign-book.spec.ts` holds this walk to the book, so an area cannot
 * quietly stop opening onto the next one: the two are checked leg for leg.
 *
 * The `detail` here is only the words the door shows; it is not a connection.
 */

import { campaignBookLegs } from "./d2-campaign-book";

export type CampaignTransitionMethod = "walk" | "interact" | "act";

export interface CampaignAreaLink {
  /** The area at the far end of the leg. */
  readonly to: string;
  readonly method: CampaignTransitionMethod;
  /** What the player does: "Stairs down", "Cave through the Underground Passage". */
  readonly detail: string;
  /** The one leg onward along the act's main progression. */
  readonly main?: boolean;
  /** Ground the original route crossed that this project has no map for. */
  readonly via?: string;
}

/**
 * What each way on is called on the floor, in the direction the hero walks it:
 * `from|to`. A leg the book adds and this table does not name gets a plain
 * label, so a new connection is never a missing label.
 */
export const CAMPAIGN_LEG_DETAILS: Readonly<Record<string, string>> = {
  // ---------------------------------------------------------------- Act I
  "Rogue Encampment|Secret Cow Level": "The red portal to the Secret Cow Level",
  "Rogue Encampment|Blood Moor": "Town exit bridge",
  "Blood Moor|Rogue Encampment": "Town exit bridge",
  "Blood Moor|Cold Plains": "The trail east",
  "Cold Plains|Blood Moor": "The trail east",
  "Cold Plains|Stony Field": "The road past the stones",
  "Stony Field|Cold Plains": "The road past the stones",
  "Stony Field|Tristram": "The red portal to Tristram",
  "Stony Field|Underground Passage Level 1": "The cave entrance to the Underground Passage",
  "Underground Passage Level 1|Stony Field": "The cave exit to the Stony Field",
  "Underground Passage Level 1|Underground Passage Level 2": "The stairs down into the passage",
  "Underground Passage Level 2|Underground Passage Level 1": "The stairs back up",
  "Underground Passage Level 1|Dark Wood": "The cave exit into the Dark Wood",
  "Dark Wood|Underground Passage Level 1": "The cave entrance to the passage",
  "Dark Wood|Black Marsh": "The marsh road",
  "Black Marsh|Dark Wood": "The marsh road",
  "Black Marsh|Tamoe Highland": "The highland path",
  "Tamoe Highland|Black Marsh": "The highland path",
  "Tamoe Highland|Monastery Gate": "The monastery's stone archway",
  "Monastery Gate|Tamoe Highland": "The monastery's stone archway",
  "Monastery Gate|Outer Cloister": "Through the gate",
  "Outer Cloister|Monastery Gate": "Through the gate",
  "Monastery Gate|Jail Level 1": "Stairs down to the Jail",
  "Jail Level 1|Monastery Gate": "Stairs up to the Monastery Gate",
  "Jail Level 1|Outer Cloister": "Stairs up to the Outer Cloister",
  "Outer Cloister|Jail Level 1": "Stairs down to the Jail",
  "Outer Cloister|Barracks": "The monastery door",
  "Barracks|Outer Cloister": "The monastery door",
  "Outer Cloister|Catacombs Level 1": "Stairs down to the Catacombs",
  "Catacombs Level 1|Outer Cloister": "Stairs up to the Outer Cloister",
  "Barracks|Jail Level 1": "Stairs down to the Jail",
  "Jail Level 1|Barracks": "Stairs up to the Barracks",
  "Jail Level 1|Jail Level 2": "Stairs down to Jail Level 2",
  "Jail Level 2|Jail Level 1": "Stairs up to Jail Level 1",
  "Jail Level 2|Jail Level 3": "Stairs down to Jail Level 3",
  "Jail Level 3|Jail Level 2": "Stairs up to Jail Level 2",
  "Jail Level 3|Inner Cloister": "Stairs up to the Inner Cloister",
  "Inner Cloister|Jail Level 3": "Stairs down to Jail Level 3",
  "Inner Cloister|Cathedral": "The Cathedral doors",
  "Cathedral|Inner Cloister": "The Cathedral doors",
  "Inner Cloister|Catacombs Level 1": "Stairs down to the Catacombs",
  "Catacombs Level 1|Inner Cloister": "Stairs up to the Inner Cloister",
  "Cathedral|Catacombs Level 1": "Stairs down to the Catacombs",
  "Catacombs Level 1|Cathedral": "Stairs up to the Cathedral",
  "Catacombs Level 1|Catacombs Level 2": "Stairs down to Catacombs Level 2",
  "Catacombs Level 2|Catacombs Level 1": "Stairs up to Catacombs Level 1",
  "Catacombs Level 2|Catacombs Level 3": "Stairs down to Catacombs Level 3",
  "Catacombs Level 3|Catacombs Level 2": "Stairs up to Catacombs Level 2",
  "Catacombs Level 3|Catacombs Level 4": "Stairs down to Catacombs Level 4",
  "Catacombs Level 4|Catacombs Level 3": "Stairs up to Catacombs Level 3",

  // --------------------------------------------------------------- Act II
  "Lut Gholein|Rocky Waste": "The north-west gate to the Rocky Waste",
  "Rocky Waste|Lut Gholein": "The north-west gate back into Lut Gholein",
  "Lut Gholein|Sewers": "The trapdoor to the Sewers",
  "Sewers|Lut Gholein": "The ladder back to Lut Gholein",
  "Sewers|Sewers Level 2": "Stairs down to Sewers Level 2",
  "Sewers Level 2|Sewers": "Stairs up to Sewers Level 1",
  "Sewers Level 2|Sewers Level 3": "Stairs down to Radament's lair",
  "Sewers Level 3|Sewers Level 2": "Stairs up to Sewers Level 2",
  "Lut Gholein|Harem": "The palace door (after the Claw Viper Temple)",
  "Harem|Lut Gholein": "The palace door back into town",
  "Rocky Waste|Dry Hills": "The hills road",
  "Dry Hills|Rocky Waste": "The hills road",
  "Dry Hills|Halls of the Dead": "The stairs down into the Halls of the Dead",
  "Halls of the Dead|Dry Hills": "The stairs back up to the Dry Hills",
  "Halls of the Dead|Halls of the Dead Level 2": "Stairs down to Halls of the Dead Level 2",
  "Halls of the Dead Level 2|Halls of the Dead": "Stairs up to Halls of the Dead Level 1",
  "Halls of the Dead Level 2|Halls of the Dead Level 3": "Stairs down to Halls of the Dead Level 3",
  "Halls of the Dead Level 3|Halls of the Dead Level 2": "Stairs up to Halls of the Dead Level 2",
  "Dry Hills|Far Oasis": "The road to the oasis",
  "Far Oasis|Dry Hills": "The road to the oasis",
  "Far Oasis|Lost City": "The path to the lost city",
  "Lost City|Far Oasis": "The path to the lost city",
  "Far Oasis|Maggot Lair": "The hole down into the Maggot Lair",
  "Maggot Lair|Far Oasis": "The climb back up into the Far Oasis",
  "Maggot Lair|Maggot Lair Level 2": "Stairs down to Maggot Lair Level 2",
  "Maggot Lair Level 2|Maggot Lair": "Stairs up to Maggot Lair Level 1",
  "Maggot Lair Level 2|Maggot Lair Level 3": "Stairs down to Maggot Lair Level 3",
  "Maggot Lair Level 3|Maggot Lair Level 2": "Stairs up to Maggot Lair Level 2",
  "Lost City|Valley of Snakes": "The valley path",
  "Valley of Snakes|Lost City": "The valley path",
  "Valley of Snakes|Claw Viper Temple": "The temple entrance",
  "Claw Viper Temple|Valley of Snakes": "The temple exit",
  "Claw Viper Temple|Claw Viper Temple Level 2": "Stairs down to Claw Viper Temple Level 2",
  "Claw Viper Temple Level 2|Claw Viper Temple": "Stairs up to Claw Viper Temple",
  "Harem|Palace Cellar": "Stairs down to the Palace Cellar",
  "Palace Cellar|Harem": "Stairs up to the Harem",
  "Palace Cellar|Palace Cellar Level 2": "Stairs down to Palace Cellar Level 2",
  "Palace Cellar Level 2|Palace Cellar": "Stairs up to the Palace Cellar",
  "Palace Cellar Level 2|Palace Cellar Level 3": "Stairs down to Palace Cellar Level 3",
  "Palace Cellar Level 3|Palace Cellar Level 2": "Stairs up to Palace Cellar Level 2",
  "Palace Cellar Level 3|Arcane Sanctuary": "The portal to the Arcane Sanctuary",
  "Arcane Sanctuary|Palace Cellar Level 3": "The portal back to the Palace Cellar",
  "Arcane Sanctuary|Canyon of the Magi": "The red portal to the Canyon",
  "Canyon of the Magi|Arcane Sanctuary": "The red portal back to the Arcane Sanctuary",
  "Canyon of the Magi|Tal Rasha's Tomb": "To Tal Rasha's Tomb",
  "Tal Rasha's Tomb|Canyon of the Magi": "Back out to the Canyon",
  "Tal Rasha's Tomb|Tal Rasha's Chamber": "The red portal to Duriel's chamber",
  "Tal Rasha's Chamber|Tal Rasha's Tomb": "The red portal back to the tomb",

  // -------------------------------------------------------------- Act III
  "Kurast Docks|Spider Forest": "The wooden bridge",
  "Spider Forest|Kurast Docks": "The wooden bridge",
  "Spider Forest|Spider Cavern": "The cave mouth to the Spider Cavern",
  "Spider Cavern|Spider Forest": "The cave exit to the Spider Forest",
  "Spider Forest|Arachnid Lair": "The cave mouth to the Arachnid Lair",
  "Arachnid Lair|Spider Forest": "The cave exit to the Spider Forest",
  "Spider Forest|Great Marsh": "The marsh trail",
  "Great Marsh|Spider Forest": "The marsh trail",
  "Great Marsh|Flayer Jungle": "The jungle trail",
  "Flayer Jungle|Great Marsh": "The jungle trail",
  "Flayer Jungle|Flayer Dungeon Level 1": "The stairs down into the Flayer Dungeon",
  "Flayer Dungeon Level 1|Flayer Jungle": "The stairs back up to the Flayer Jungle",
  "Flayer Dungeon Level 1|Flayer Dungeon Level 2": "Stairs down to Flayer Dungeon Level 2",
  "Flayer Dungeon Level 2|Flayer Dungeon Level 1": "Stairs up to Flayer Dungeon Level 1",
  "Flayer Dungeon Level 2|Flayer Dungeon Level 3": "Stairs down to Flayer Dungeon Level 3",
  "Flayer Dungeon Level 3|Flayer Dungeon Level 2": "Stairs up to Flayer Dungeon Level 2",
  "Flayer Jungle|Lower Kurast": "The road into Lower Kurast",
  "Lower Kurast|Flayer Jungle": "The road into Lower Kurast",
  "Lower Kurast|Kurast Bazaar": "The bazaar road",
  "Kurast Bazaar|Lower Kurast": "The bazaar road",
  "Kurast Bazaar|Kurast Sewers Level 1": "Stairs down into the Kurast Sewers",
  "Kurast Sewers Level 1|Kurast Bazaar": "Stairs up to Kurast Bazaar",
  "Kurast Bazaar|Upper Kurast": "The road to Upper Kurast",
  "Upper Kurast|Kurast Bazaar": "The road to Upper Kurast",
  "Upper Kurast|Kurast Sewers Level 1": "Stairs down into the Kurast Sewers",
  "Kurast Sewers Level 1|Upper Kurast": "Stairs up to Upper Kurast",
  "Kurast Sewers Level 1|Kurast Sewers Level 2": "Stairs down to Kurast Sewers Level 2",
  "Kurast Sewers Level 2|Kurast Sewers Level 1": "Stairs up to Kurast Sewers Level 1",
  "Upper Kurast|Kurast Causeway": "The causeway road",
  "Kurast Causeway|Upper Kurast": "The causeway road",
  "Kurast Causeway|Travincal": "The causeway into Travincal",
  "Travincal|Kurast Causeway": "The causeway into Travincal",
  "Travincal|Durance of Hate": "Stairs down to the Durance (smash the Compelling Orb)",
  "Durance of Hate|Travincal": "Stairs up to Travincal",

  // --------------------------------------------------------------- Act IV
  "Pandemonium Fortress|Outer Steppes": "The stone stairway",
  "Outer Steppes|Pandemonium Fortress": "The stone stairway",
  "Outer Steppes|Plains of Despair": "The plateau road",
  "Plains of Despair|Outer Steppes": "The plateau road",
  "Plains of Despair|City of the Damned": "The road to the damned city",
  "City of the Damned|Plains of Despair": "The road to the damned city",
  "City of the Damned|River of Flame": "The stairway down to the River of Flame",
  "River of Flame|City of the Damned": "The stairway up to the City",
  "River of Flame|Chaos Sanctuary": "The bridge into the Chaos Sanctuary",
  "Chaos Sanctuary|River of Flame": "The bridge back to the River of Flame",

  // ---------------------------------------------------------------- Act V
  "Harrogath|Bloody Foothills": "The fortress gate",
  "Bloody Foothills|Harrogath": "The fortress gate",
  "Harrogath|Nihlathak's Temple": "The red portal to Nihlathak's Temple",
  "Nihlathak's Temple|Harrogath": "The portal back to Harrogath",
  "Bloody Foothills|Frigid Highlands": "The mountain road",
  "Frigid Highlands|Bloody Foothills": "The mountain road",
  "Frigid Highlands|Arreat Plateau": "The plateau road",
  "Arreat Plateau|Frigid Highlands": "The plateau road",
  "Arreat Plateau|Crystalline Passage": "The ice cave entrance",
  "Crystalline Passage|Arreat Plateau": "The cave mouth back to the Plateau",
  "Crystalline Passage|Glacial Trail": "The cave exit",
  "Glacial Trail|Crystalline Passage": "The cave back to the Crystalline Passage",
  "Crystalline Passage|Frozen River": "The frozen river's cave exit",
  "Frozen River|Crystalline Passage": "The cave back to the Crystalline Passage",
  "Nihlathak's Temple|Halls of Vaught": "Stairs down to the Halls of Vaught",
  "Halls of Vaught|Nihlathak's Temple": "Stairs up to the Temple",
  "Glacial Trail|Frozen Tundra": "The cave exit to the tundra",
  "Frozen Tundra|Glacial Trail": "The cave back to the Glacial Trail",
  "Frozen Tundra|Ancients' Way": "The ice cave entrance",
  "Ancients' Way|Frozen Tundra": "The exit back to the tundra",
  "Ancients' Way|Arreat Summit": "The exit to the summit",
  "Arreat Summit|Ancients' Way": "The way back down from the summit",
  "Arreat Summit|Worldstone Keep": "The Worldstone Keep's door",
  "Worldstone Keep|Arreat Summit": "The way back up to the summit",
  "Worldstone Keep|Throne of Destruction": "Stairs down to the Throne",
  "Throne of Destruction|Worldstone Keep": "Stairs up to the Keep",
};

/** The area at the end of each act's road: the act's boss waits there. */
export const CAMPAIGN_BOSS_AREAS: ReadonlySet<string> = new Set([
  "Catacombs Level 4",
  "Tal Rasha's Chamber",
  "Durance of Hate",
  "Chaos Sanctuary",
  "Throne of Destruction",
]);

/** The story's leaps between acts. */
export const CAMPAIGN_ACT_TRANSITIONS: ReadonlyArray<{ from: string; to: string; detail: string }> = [
  { from: "Catacombs Level 4", to: "Lut Gholein", detail: "Return to town and talk to Warriv" },
  { from: "Tal Rasha's Tomb", to: "Kurast Docks", detail: "Talk to Jerhyn, then Meshif, in Lut Gholein" },
  { from: "Durance of Hate", to: "Pandemonium Fortress", detail: "The red portal over the blood bridge" },
  { from: "Chaos Sanctuary", to: "Harrogath", detail: "Talk to Tyrael for the red portal" },
];

/** Every leg, listed under the area it leaves, in the book's own order. */
export const CAMPAIGN_AREA_LINKS: Readonly<Record<string, readonly CampaignAreaLink[]>> = (() => {
  const links: Record<string, CampaignAreaLink[]> = {};
  for (const leg of campaignBookLegs()) {
    const detail = CAMPAIGN_LEG_DETAILS[`${leg.from}|${leg.to}`] ?? `The way on to ${leg.to}`;
    (links[leg.from] ??= []).push({
      to: leg.to,
      method: leg.method,
      detail,
      main: leg.main,
      via: leg.via,
    });
  }
  return links;
})();

export function campaignLinks(area: string): readonly CampaignAreaLink[] {
  return CAMPAIGN_AREA_LINKS[area] ?? [];
}

export function campaignLinkBetween(from: string, to: string): CampaignAreaLink | undefined {
  return campaignLinks(from).find((link) => link.to === to);
}

/**
 * The seamless leg out of an area: the main route's own walk. The leg back the
 * way the hero came is not a way on, so an area whose only walk is that return
 * leg (the Outer Cloister's gate to the Monastery Gate) has no walk out at all.
 */
export function campaignWalkOn(area: string): CampaignAreaLink | undefined {
  return campaignLinks(area).find((link) => link.method === "walk" && link.main === true);
}

/** The seamless leg back the way the hero came. */
export function campaignWalkBack(area: string): CampaignAreaLink | undefined {
  return campaignLinks(area).find((link) => link.method === "walk" && link.main !== true);
}

/** Every door, staircase, cave mouth and portal standing in an area. */
export function campaignInteractLinks(area: string): readonly CampaignAreaLink[] {
  return campaignLinks(area).filter((link) => link.method === "interact");
}

/** The act's next step, whether it is walked or entered through a door. */
export function campaignMainNext(area: string): CampaignAreaLink | undefined {
  return campaignLinks(area).find((link) => link.main === true);
}

export function campaignActTransitionFrom(area: string): { to: string; detail: string } | undefined {
  return CAMPAIGN_ACT_TRANSITIONS.find((entry) => entry.from === area);
}
