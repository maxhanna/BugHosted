/**
 * The book's own map of the campaign: which areas stand in each act, what kind
 * of ground each is, which of them carry a waypoint, and — above all — which
 * areas each one opens onto.
 *
 * This is the campaign's spec. `d2-campaign-traversal.ts` is the walk itself,
 * and `d2-campaign-book.spec.ts` holds the two to each other, so an area
 * cannot quietly stop connecting to the next one the book gives it.
 *
 * `CAMPAIGN_AREA_HOMES` says which of this project's areas a book area's
 * ground is laid on. Act I has a static map for every book area. A few areas
 * in other acts still share a map or fold over ground the project has not
 * built yet.
 *
 * Two kinds of leg are not a direct exit of the book:
 *
 * - `via`  the book's road runs through ground this project has no map for
 *          (such as the Halls of the Dead). The areas either side are joined
 *          by the road instead, and the leg says which ground it stands in for.
 * - unlaid a leg between two areas this project *does* lay, which one fixed
 *          map per area cannot hold (the book rolls the Spider Forest onto
 *          the Flayer Jungle only some games). It is listed with its reason
 *          rather than dropped in silence.
 */

import { D2_WORLDS_BY_AREA } from "./d2-worlds.generated";

/** What the game calls a piece of the campaign: `type` in the book's map. */
export type CampaignAreaKind = "town" | "surface" | "dungeon" | "boss_arena" | "special";

/** How the hero crosses a leg: the same three ways the walk itself knows. */
export type CampaignWayMethod = "walk" | "interact";

/** One area of the book: its row in the act's table. */
export interface CampaignBookArea {
  readonly act: number;
  readonly name: string;
  readonly kind: CampaignAreaKind;
  readonly waypoint: boolean;
  /** The book's exits, exactly as its table lists them, hints and all. */
  readonly exits: readonly string[];
}

/** One step from an area to the next, resolved to the maps this project has. */
export interface CampaignBookLeg {
  readonly from: string;
  readonly to: string;
  readonly method: CampaignWayMethod;
  /** The ground the book's road crossed that this project has no map for. */
  readonly via?: string;
  /** The area's own way on: the first step along the act's road. */
  readonly main: boolean;
}

/**
 * Each act's areas in the book's own order:
 * `[name, kind, waypoint, ...exits]`.
 */
const ACT_AREAS: Readonly<Record<number, readonly (readonly [string, CampaignAreaKind, boolean, ...string[]])[]>> = {
  1: [
    ["Rogue Encampment", "town", true, "Blood Moor", "Secret Cow Level (Portal)"],
    ["Blood Moor", "surface", false, "Rogue Encampment", "Den of Evil", "Cold Plains"],
    ["Den of Evil", "dungeon", false, "Blood Moor"],
    ["Cold Plains", "surface", true, "Blood Moor", "Burial Grounds", "The Cave Level 1", "Stony Field"],
    ["Burial Grounds", "surface", false, "Cold Plains", "The Crypt", "Mausoleum"],
    ["The Crypt", "dungeon", false, "Burial Grounds"],
    ["Mausoleum", "dungeon", false, "Burial Grounds"],
    ["The Cave Level 1", "dungeon", false, "Cold Plains", "The Cave Level 2"],
    ["The Cave Level 2", "dungeon", false, "The Cave Level 1"],
    ["Stony Field", "surface", true, "Cold Plains", "Underground Passage Level 1", "Tristram (Cairn Stones Portal)"],
    ["Tristram", "special", false, "Stony Field (Portal)"],
    ["Underground Passage Level 1", "dungeon", false, "Stony Field", "Underground Passage Level 2", "Dark Wood"],
    ["Underground Passage Level 2", "dungeon", false, "Underground Passage Level 1"],
    ["Dark Wood", "surface", true, "Underground Passage Level 1", "Black Marsh"],
    ["Black Marsh", "surface", true, "Dark Wood", "The Hole Level 1", "Forgotten Tower", "Tamoe Highland"],
    ["The Hole Level 1", "dungeon", false, "Black Marsh", "The Hole Level 2"],
    ["The Hole Level 2", "dungeon", false, "The Hole Level 1"],
    ["Forgotten Tower", "dungeon", false, "Black Marsh", "Tower Cellar Level 1"],
    ["Tower Cellar Level 1", "dungeon", false, "Forgotten Tower", "Tower Cellar Level 2"],
    ["Tower Cellar Level 2", "dungeon", false, "Tower Cellar Level 1", "Tower Cellar Level 3"],
    ["Tower Cellar Level 3", "dungeon", false, "Tower Cellar Level 2", "Tower Cellar Level 4"],
    ["Tower Cellar Level 4", "dungeon", false, "Tower Cellar Level 3", "Tower Cellar Level 5"],
    ["Tower Cellar Level 5", "dungeon", false, "Tower Cellar Level 4"],
    ["Tamoe Highland", "surface", false, "Black Marsh", "Pit Level 1", "Monastery Gate"],
    ["Pit Level 1", "dungeon", false, "Tamoe Highland", "Pit Level 2"],
    ["Pit Level 2", "dungeon", false, "Pit Level 1"],
    // The monastery's own stairways, as this project lays them: the gate's
    // courtyard steps go down into the Jail, the Jail's stairs up come out in
    // the Outer Cloister, and the cloister's steps lead down to the Catacombs.
    ["Monastery Gate", "surface", false, "Tamoe Highland", "Outer Cloister", "Jail Level 1"],
    ["Outer Cloister", "surface", true, "Monastery Gate", "Barracks", "Jail Level 1", "Catacombs Level 1"],
    ["Barracks", "dungeon", false, "Outer Cloister", "Jail Level 1"],
    ["Jail Level 1", "dungeon", true, "Barracks", "Jail Level 2", "Monastery Gate", "Outer Cloister"],
    // The Jail's second floor opens two ways: up to Jail Level 1 and on down
    // to Jail Level 3, whose own stairs climb up into the Inner Cloister.
    ["Jail Level 2", "dungeon", false, "Jail Level 1", "Jail Level 3"],
    // The third floor links the second floor to the Inner Cloister: one stair
    // climbs up to the second floor, the other climbs up into the yard.
    ["Jail Level 3", "dungeon", false, "Inner Cloister", "Jail Level 2"],
    ["Inner Cloister", "surface", true, "Jail Level 3", "Cathedral", "Catacombs Level 1"],
    // The Cathedral's door stands across the Inner Cloister yard, so the two
    // share one open seam for co-op players, like two outside areas.
    ["Cathedral", "surface", false, "Inner Cloister", "Catacombs Level 1"],
    ["Catacombs Level 1", "dungeon", false, "Cathedral", "Catacombs Level 2", "Outer Cloister", "Inner Cloister"],
    ["Catacombs Level 2", "dungeon", true, "Catacombs Level 1", "Catacombs Level 3"],
    ["Catacombs Level 3", "dungeon", false, "Catacombs Level 2", "Catacombs Level 4"],
    ["Catacombs Level 4", "boss_arena", false, "Catacombs Level 3"],
    ["Secret Cow Level", "special", false, "Rogue Encampment (Portal)"],
  ],
  2: [
    ["Lut Gholein", "town", true, "Rocky Waste", "Sewers Level 1", "Harem Level 1", "Palace Cellar Level 1"],
    ["Sewers Level 1", "dungeon", false, "Lut Gholein", "Sewers Level 2"],
    ["Sewers Level 2", "dungeon", true, "Sewers Level 1", "Sewers Level 3"],
    ["Sewers Level 3", "dungeon", false, "Sewers Level 2"],
    ["Rocky Waste", "surface", false, "Lut Gholein", "Stony Tomb Level 1", "Dry Hills"],
    ["Stony Tomb Level 1", "dungeon", false, "Rocky Waste", "Stony Tomb Level 2"],
    ["Stony Tomb Level 2", "dungeon", false, "Stony Tomb Level 1"],
    ["Dry Hills", "surface", true, "Rocky Waste", "Halls of the Dead Level 1", "Far Oasis"],
    ["Halls of the Dead Level 1", "dungeon", false, "Dry Hills", "Halls of the Dead Level 2"],
    ["Halls of the Dead Level 2", "dungeon", true, "Halls of the Dead Level 1", "Halls of the Dead Level 3"],
    ["Halls of the Dead Level 3", "dungeon", false, "Halls of the Dead Level 2"],
    ["Far Oasis", "surface", true, "Dry Hills", "Maggot Lair Level 1", "Lost City"],
    ["Maggot Lair Level 1", "dungeon", false, "Far Oasis", "Maggot Lair Level 2"],
    ["Maggot Lair Level 2", "dungeon", false, "Maggot Lair Level 1", "Maggot Lair Level 3"],
    ["Maggot Lair Level 3", "dungeon", false, "Maggot Lair Level 2"],
    ["Lost City", "surface", true, "Far Oasis", "Ancient Tunnels", "Valley of Snakes"],
    ["Ancient Tunnels", "dungeon", false, "Lost City"],
    ["Valley of Snakes", "surface", false, "Lost City", "Claw Viper Temple Level 1"],
    ["Claw Viper Temple Level 1", "dungeon", false, "Valley of Snakes", "Claw Viper Temple Level 2"],
    ["Claw Viper Temple Level 2", "dungeon", false, "Claw Viper Temple Level 1"],
    ["Harem Level 1", "dungeon", false, "Lut Gholein", "Harem Level 2"],
    ["Harem Level 2", "dungeon", false, "Harem Level 1", "Palace Cellar Level 1"],
    // The temple door in Lut Gholein is walked straight into the cellar: the
    // palace's own doorway stands on the town floor, so the dungeon can be
    // entered from the temple as well as from the harem's stairs.
    ["Palace Cellar Level 1", "dungeon", true, "Harem Level 2", "Lut Gholein", "Palace Cellar Level 2"],
    ["Palace Cellar Level 2", "dungeon", false, "Palace Cellar Level 1", "Palace Cellar Level 3"],
    ["Palace Cellar Level 3", "dungeon", false, "Palace Cellar Level 2", "Arcane Sanctuary (Portal)"],
    ["Arcane Sanctuary", "special", true, "Palace Cellar Level 3 (Portal)", "Canyon of the Magi (Portal)"],
    ["Canyon of the Magi", "surface", true, "Arcane Sanctuary (Portal)", "Tal Rasha's Tomb (7 Variations)"],
    ["Tal Rasha's Tomb (False Tombs x6)", "dungeon", false, "Canyon of the Magi"],
    ["Tal Rasha's Tomb (True Tomb)", "dungeon", false, "Canyon of the Magi", "Tal Rasha's Chamber"],
    ["Tal Rasha's Chamber", "boss_arena", false, "Tal Rasha's Tomb (True Tomb)"],
  ],
  3: [
    ["Kurast Docks", "town", true, "Spider Forest"],
    ["Spider Forest", "surface", true, "Kurast Docks", "Spider Cavern", "Arachnid Lair", "Great Marsh", "Flayer Jungle (Map-Dependent)"],
    ["Spider Cavern", "dungeon", false, "Spider Forest"],
    ["Arachnid Lair", "dungeon", false, "Spider Forest"],
    ["Great Marsh", "surface", true, "Spider Forest", "Flayer Jungle"],
    ["Flayer Jungle", "surface", true, "Spider Forest (Map-Dependent)", "Great Marsh", "Swampy Pit Level 1", "Flayer Dungeon Level 1", "Lower Kurast"],
    ["Swampy Pit Level 1", "dungeon", false, "Flayer Jungle", "Swampy Pit Level 2"],
    ["Swampy Pit Level 2", "dungeon", false, "Swampy Pit Level 1", "Swampy Pit Level 3"],
    ["Swampy Pit Level 3", "dungeon", false, "Swampy Pit Level 2"],
    ["Flayer Dungeon Level 1", "dungeon", false, "Flayer Jungle", "Flayer Dungeon Level 2"],
    ["Flayer Dungeon Level 2", "dungeon", false, "Flayer Dungeon Level 1", "Flayer Dungeon Level 3"],
    ["Flayer Dungeon Level 3", "dungeon", false, "Flayer Dungeon Level 2"],
    ["Lower Kurast", "surface", true, "Flayer Jungle", "Kurast Bazaar"],
    ["Kurast Bazaar", "surface", true, "Lower Kurast", "Ruined Temple", "Disused Fane", "Kurast Sewers Level 1", "Upper Kurast"],
    ["Ruined Temple", "dungeon", false, "Kurast Bazaar"],
    ["Disused Fane", "dungeon", false, "Kurast Bazaar"],
    ["Upper Kurast", "surface", true, "Kurast Bazaar", "Forgotten Reliquary", "Forgotten Temple", "Kurast Sewers Level 1", "Kurast Causeway"],
    ["Forgotten Reliquary", "dungeon", false, "Upper Kurast"],
    ["Forgotten Temple", "dungeon", false, "Upper Kurast"],
    ["Kurast Sewers Level 1", "dungeon", false, "Kurast Bazaar", "Upper Kurast", "Kurast Sewers Level 2"],
    ["Kurast Sewers Level 2", "dungeon", false, "Kurast Sewers Level 1"],
    ["Kurast Causeway", "surface", false, "Upper Kurast", "Ruined Fane", "Disused Reliquary", "Travincal"],
    ["Ruined Fane", "dungeon", false, "Kurast Causeway"],
    ["Disused Reliquary", "dungeon", false, "Kurast Causeway"],
    ["Travincal", "surface", true, "Kurast Causeway", "Durance of Hate Level 1"],
    ["Durance of Hate Level 1", "dungeon", false, "Travincal", "Durance of Hate Level 2"],
    ["Durance of Hate Level 2", "dungeon", true, "Durance of Hate Level 1", "Durance of Hate Level 3"],
    ["Durance of Hate Level 3", "boss_arena", false, "Durance of Hate Level 2", "Pandemonium Fortress (Red Portal)"],
  ],
  4: [
    ["The Pandemonium Fortress", "town", true, "Outer Steppes"],
    ["Outer Steppes", "surface", false, "The Pandemonium Fortress", "Plains of Despair"],
    ["Plains of Despair", "surface", false, "Outer Steppes", "City of the Damned"],
    ["City of the Damned", "surface", true, "Plains of Despair", "River of Flame"],
    ["River of Flame", "dungeon", true, "City of the Damned", "Chaos Sanctuary"],
    ["Chaos Sanctuary", "boss_arena", false, "River of Flame"],
  ],
  5: [
    ["Harrogath", "town", true, "Bloody Foothills", "Nihlathak's Temple (Anya Portal)", "Matron's Den (Uber Portal)",
      "Forgotten Sands (Uber Portal)", "Furnace of Pain (Uber Portal)", "Uber Tristram (Uber Portal)"],
    ["Bloody Foothills", "surface", false, "Harrogath", "Frigid Highlands"],
    ["Frigid Highlands", "surface", true, "Bloody Foothills", "Abaddon (Red Portal)", "Arreat Plateau"],
    ["Abaddon", "special", false, "Frigid Highlands (Red Portal)"],
    ["Arreat Plateau", "surface", true, "Frigid Highlands", "Pit of Acheron (Red Portal)", "Crystalline Passage"],
    ["Pit of Acheron", "special", false, "Arreat Plateau (Red Portal)"],
    ["Crystalline Passage", "dungeon", true, "Arreat Plateau", "Frozen River", "Glacial Trail"],
    ["Frozen River", "dungeon", false, "Crystalline Passage"],
    ["Glacial Trail", "dungeon", true, "Crystalline Passage", "Drifter Cavern", "Frozen Tundra"],
    ["Drifter Cavern", "dungeon", false, "Glacial Trail"],
    ["Frozen Tundra", "surface", true, "Glacial Trail", "Infernal Pit (Red Portal)", "The Ancients' Way"],
    ["Infernal Pit", "special", false, "Frozen Tundra (Red Portal)"],
    ["The Ancients' Way", "dungeon", true, "Frozen Tundra", "Icy Cellar", "Arreat Summit"],
    ["Icy Cellar", "dungeon", false, "The Ancients' Way"],
    ["Arreat Summit", "boss_arena", false, "The Ancients' Way", "Worldstone Keep Level 1"],
    ["Nihlathak's Temple", "surface", false, "Harrogath (Red Portal)", "Halls of Anguish"],
    ["Halls of Anguish", "dungeon", false, "Nihlathak's Temple", "Halls of Pain"],
    ["Halls of Pain", "dungeon", true, "Halls of Anguish", "Halls of Vaught"],
    ["Halls of Vaught", "boss_arena", false, "Halls of Pain"],
    ["Worldstone Keep Level 1", "dungeon", false, "Arreat Summit", "Worldstone Keep Level 2"],
    ["Worldstone Keep Level 2", "dungeon", true, "Worldstone Keep Level 1", "Worldstone Keep Level 3"],
    ["Worldstone Keep Level 3", "dungeon", false, "Worldstone Keep Level 2", "Throne of Destruction"],
    ["Throne of Destruction", "dungeon", false, "Worldstone Keep Level 3", "The Worldstone Chamber (Portal)"],
    ["The Worldstone Chamber", "boss_arena", false, "Throne of Destruction"],
    ["Matron's Den", "special", false, "Harrogath (Uber Portal)"],
    ["Forgotten Sands", "special", false, "Harrogath (Uber Portal)"],
    ["Furnace of Pain", "special", false, "Harrogath (Uber Portal)"],
    ["Uber Tristram", "boss_arena", false, "Harrogath (Uber Portal)"],
  ],
};

/**
 * A book area opened onto by a name that is not one of its own rows: the
 * Canyon's "7 Variations" is every tomb, true and false alike.
 */
const AREA_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "2|Tal Rasha's Tomb (7 Variations)": [
    "Tal Rasha's Tomb (False Tombs x6)",
    "Tal Rasha's Tomb (True Tomb)",
  ],
};

/** The area this project's map paints a book area's ground on, if it has one. */
const AREA_HOMES: Readonly<Record<string, string>> = {
  // The three Act II sewer floors are three own maps here, all built from the
  // same 3x3 junction rooms; Act III's Kurast sewers are separate maps.
  "2|Sewers Level 1": "Sewers",
  "2|Sewers Level 2": "Sewers Level 2",
  "2|Sewers Level 3": "Sewers Level 3",
  "2|Harem Level 1": "Harem",
  "2|Harem Level 2": "Harem",
  "2|Palace Cellar Level 1": "Palace Cellar",
  "2|Palace Cellar Level 2": "Palace Cellar",
  "2|Palace Cellar Level 3": "Palace Cellar",
  "2|Claw Viper Temple Level 1": "Claw Viper Temple",
  "2|Claw Viper Temple Level 2": "Claw Viper Temple",
  "2|Maggot Lair Level 1": "Maggot Lair",
  "2|Maggot Lair Level 2": "Maggot Lair",
  "2|Maggot Lair Level 3": "Maggot Lair",
  "2|Halls of the Dead Level 1": "Halls of the Dead",
  "2|Halls of the Dead Level 2": "Halls of the Dead",
  "2|Halls of the Dead Level 3": "Halls of the Dead",
  "2|Tal Rasha's Tomb (False Tombs x6)": "Tal Rasha's Tomb",
  "2|Tal Rasha's Tomb (True Tomb)": "Tal Rasha's Tomb",
  // Duriel's chamber is a ground of its own here: it has its own small map, so
  // the book's last room is not folded back into the tomb's nine rooms.
  "2|Tal Rasha's Chamber": "Tal Rasha's Chamber",
  "3|Durance of Hate Level 1": "Durance of Hate",
  "3|Durance of Hate Level 2": "Durance of Hate",
  "3|Durance of Hate Level 3": "Durance of Hate",
  "5|Halls of Anguish": "Halls of Vaught",
  "5|Halls of Pain": "Halls of Vaught",
  "5|Worldstone Keep Level 1": "Worldstone Keep",
  "5|Worldstone Keep Level 2": "Worldstone Keep",
  "5|Worldstone Keep Level 3": "Worldstone Keep",
  // The book's names that this project spells a little differently.
  "4|The Pandemonium Fortress": "Pandemonium Fortress",
  "5|The Ancients' Way": "Ancients' Way",
};

/**
 * Each act's road, step by step, in the order the story walks it: the act's
 * town out to the boss's door, and the side roads the story sends the hero
 * down. A step into ground this project has no map for folds the two areas
 * either side of it into one `via` leg.
 */
const ACT_ROADS: Readonly<Record<number, readonly (readonly [string, string])[]>> = {
  1: [
    ["Rogue Encampment", "Blood Moor"],
    ["Blood Moor", "Cold Plains"],
    ["Cold Plains", "Stony Field"],
    ["Stony Field", "Underground Passage Level 1"],
    ["Underground Passage Level 1", "Dark Wood"],
    ["Dark Wood", "Black Marsh"],
    ["Black Marsh", "Tamoe Highland"],
    ["Tamoe Highland", "Monastery Gate"],
    ["Monastery Gate", "Outer Cloister"],
    ["Outer Cloister", "Barracks"],
    ["Barracks", "Jail Level 1"],
    ["Jail Level 1", "Jail Level 2"],
    ["Jail Level 2", "Jail Level 3"],
    ["Jail Level 3", "Inner Cloister"],
    ["Inner Cloister", "Cathedral"],
    ["Cathedral", "Catacombs Level 1"],
    ["Catacombs Level 1", "Catacombs Level 2"],
    ["Catacombs Level 2", "Catacombs Level 3"],
    ["Catacombs Level 3", "Catacombs Level 4"],
  ],
  2: [
    ["Lut Gholein", "Rocky Waste"],
    ["Rocky Waste", "Dry Hills"],
    ["Dry Hills", "Far Oasis"],
    ["Far Oasis", "Lost City"],
    ["Lost City", "Valley of Snakes"],
    ["Valley of Snakes", "Claw Viper Temple Level 1"],
    ["Claw Viper Temple Level 1", "Claw Viper Temple Level 2"],
    // With the Amulet in hand the hero goes back through town to the palace.
    ["Lut Gholein", "Harem Level 1"],
    ["Harem Level 1", "Harem Level 2"],
    ["Harem Level 2", "Palace Cellar Level 1"],
    ["Palace Cellar Level 1", "Palace Cellar Level 2"],
    ["Palace Cellar Level 2", "Palace Cellar Level 3"],
    ["Palace Cellar Level 3", "Arcane Sanctuary"],
    ["Arcane Sanctuary", "Canyon of the Magi"],
    ["Canyon of the Magi", "Tal Rasha's Tomb (True Tomb)"],
    ["Tal Rasha's Tomb (True Tomb)", "Tal Rasha's Chamber"],
  ],
  3: [
    ["Kurast Docks", "Spider Forest"],
    ["Spider Forest", "Great Marsh"],
    ["Great Marsh", "Flayer Jungle"],
    ["Flayer Jungle", "Lower Kurast"],
    ["Lower Kurast", "Kurast Bazaar"],
    ["Kurast Bazaar", "Upper Kurast"],
    ["Upper Kurast", "Kurast Causeway"],
    ["Kurast Causeway", "Travincal"],
    ["Travincal", "Durance of Hate Level 1"],
    ["Durance of Hate Level 1", "Durance of Hate Level 2"],
    ["Durance of Hate Level 2", "Durance of Hate Level 3"],
  ],
  4: [
    ["The Pandemonium Fortress", "Outer Steppes"],
    ["Outer Steppes", "Plains of Despair"],
    ["Plains of Despair", "City of the Damned"],
    ["City of the Damned", "River of Flame"],
    ["River of Flame", "Chaos Sanctuary"],
  ],
  5: [
    ["Harrogath", "Bloody Foothills"],
    ["Bloody Foothills", "Frigid Highlands"],
    ["Frigid Highlands", "Arreat Plateau"],
    ["Arreat Plateau", "Crystalline Passage"],
    ["Crystalline Passage", "Glacial Trail"],
    ["Glacial Trail", "Frozen Tundra"],
    ["Frozen Tundra", "The Ancients' Way"],
    ["The Ancients' Way", "Arreat Summit"],
    ["Arreat Summit", "Worldstone Keep Level 1"],
    ["Worldstone Keep Level 1", "Worldstone Keep Level 2"],
    ["Worldstone Keep Level 2", "Worldstone Keep Level 3"],
    ["Worldstone Keep Level 3", "Throne of Destruction"],
    ["Throne of Destruction", "The Worldstone Chamber"],
    // Nihlathak's own road, down a red portal from the town.
    ["Harrogath", "Nihlathak's Temple"],
    ["Nihlathak's Temple", "Halls of Anguish"],
    ["Halls of Anguish", "Halls of Pain"],
    ["Halls of Pain", "Halls of Vaught"],
  ],
};

/**
 * The book's legs between two areas this project does lay, which one fixed map
 * per area cannot hold: the game rolls the Spider Forest onto the Flayer
 * Jungle in some games only, and the marsh is always the way through here.
 */
const UNLAID_LEGS: Readonly<Record<string, string>> = {
  "3|Spider Forest|Flayer Jungle": "the book rolls this shortcut only in some games",
};

/**
 * The book's exits that leave the act altogether: the red portal over the
 * Durance's blood bridge. They are the story's own jumps, not a leg of the
 * act's walk, so they are named here instead of resolved to an area.
 */
const CROSS_ACT_EXITS: Readonly<Record<string, number>> = {
  "3|Durance of Hate Level 3|Pandemonium Fortress (Red Portal)": 4,
};

/**
 * The book's legs this project lays as open ground, though the ground at both
 * ends is a dungeon's: the sanctuary's bridge runs up out of the river, and is
 * walked rather than clicked. It is the one way on whose kind the book's own
 * kinds cannot give, so it is named here with its reason.
 */
const WALKED_LEGS: Readonly<Record<string, string>> = {
  "1|Outer Cloister|Barracks": "the monastery's east door is walked through into the barracks",
  "1|Inner Cloister|Cathedral": "the cloister's open cathedral door is walked through into the cathedral",
  "4|River of Flame|Chaos Sanctuary": "the sanctuary's bridge is walked up out of the river",
};

/** How many areas of a road may be folded into one leg before it gives up. */
const MAX_FOLDED_STEPS = 8;

/** The key a book area stands under, act by act: the Sewers of two acts differ. */
export function bookAreaKey(act: number, name: string): string {
  return `${act}|${name}`;
}

/** Strips the book's own hint off an exit: "Dark Wood (Portal)" is Dark Wood. */
function exitName(label: string): string {
  return label.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

/**
 * Whether the book's exit is a portal rather than a rim: the town's red portal
 * to Nihlathak's Temple is opened, never walked, however the two grounds read.
 */
function isPortalExit(label: string): boolean {
  return /\(([^)]*)\bportal\b([^)]*)\)\s*$/i.test(label);
}

/** Every area of the book, in its act's own order. */
export const CAMPAIGN_BOOK_AREAS: Readonly<Record<string, CampaignBookArea>> = (() => {
  const areas: Record<string, CampaignBookArea> = {};
  for (const [act, rows] of Object.entries(ACT_AREAS)) {
    for (const [name, kind, waypoint, ...exits] of rows) {
      areas[bookAreaKey(Number(act), name)] = { act: Number(act), name, kind, waypoint, exits };
    }
  }
  return areas;
})();

/** The book's name for an exit, resolved to the row it names. */
export function campaignBookExitTargets(act: number, label: string): readonly CampaignBookArea[] {
  const alias = AREA_ALIASES[`${act}|${label}`];
  if (alias) {
    return alias.map((name) => CAMPAIGN_BOOK_AREAS[bookAreaKey(act, name)]).filter(
      (area): area is CampaignBookArea => !!area,
    );
  }
  // The book's own rows carry their hints in their names (the tombs are told
  // apart by theirs), so the whole label is looked up before it is stripped.
  const exact = CAMPAIGN_BOOK_AREAS[bookAreaKey(act, label)]
    ?? CAMPAIGN_BOOK_AREAS[bookAreaKey(act, exitName(label))];
  return exact ? [exact] : [];
}

/**
 * The grounds of this project's own extra acts, the Pandemonium Event, which
 * borrow the book's names: the Forgotten Sands are act V's red portal in the
 * book and an act of their own here, and Matron's Den and Tristram likewise.
 * A name shared across acts is that act's ground, never this one's.
 */
export const CAMPAIGN_PANDEMONIUM_AREAS: Readonly<Record<string, number>> = {
  "Forgotten Sands": 6,
  "Matron's Den": 7,
  Tristram: 8,
};

/** This project's map that paints a book area's ground, if it has one. */
export function campaignAreaHome(area: CampaignBookArea): string | undefined {
  const key = bookAreaKey(area.act, area.name);
  const home = AREA_HOMES[key] ?? area.name;
  if (!Object.prototype.hasOwnProperty.call(D2_WORLDS_BY_AREA, home)) return undefined;
  // A name another act of this project already holds is not this act's ground.
  const extra = CAMPAIGN_PANDEMONIUM_AREAS[home];
  return extra === undefined || extra === area.act ? home : undefined;
}

/** The book areas this project's map is laid on, in the book's order. */
export function campaignBookAreasOf(home: string): readonly CampaignBookArea[] {
  return Object.values(CAMPAIGN_BOOK_AREAS).filter((area) => campaignAreaHome(area) === home);
}

/** Whether a book exit is a walk out into the next area or a way to be taken. */
function wayMethod(area: CampaignBookArea, target: CampaignBookArea, label: string): CampaignWayMethod {
  if (isPortalExit(label)) return "interact";
  if (WALKED_LEGS[`${area.act}|${area.name}|${target.name}`]
    || WALKED_LEGS[`${area.act}|${target.name}|${area.name}`]) return "walk";
  const walkable = (kind: CampaignAreaKind): boolean => kind === "town" || kind === "surface";
  return walkable(area.kind) && walkable(target.kind) ? "walk" : "interact";
}

/** The ground a road's fold stands in for, named the way the world names it. */
function viaName(name: string): string {
  return name.replace(/\s*Level\s+\d+$/, "").trim();
}

/** What the act's road says about one leg: its ground, and whose way on it is. */
interface RoadWay {
  readonly via?: string;
  readonly method: CampaignWayMethod;
  readonly main: boolean;
}

/** The ground this world folds away on each area of an act's road. */
interface RoadFolds {
  /** The way each map's own area steps onward, by the home it steps onto. */
  readonly ways: ReadonlyMap<string, ReadonlyMap<string, RoadWay>>;
  /**
   * The ground a map's road dives into when it has no map here, and the area
   * it comes out on.
   */
  readonly folds: ReadonlyMap<string, { ground: string; to: string; via: string }>;
}

/**
 * The act's road walked end to end and folded onto this project's maps: a run
 * of book areas with no map here joins the two areas either side of it.
 */
function roadFolds(act: number): RoadFolds {
  const steps = ACT_ROADS[act] ?? [];
  const ways = new Map<string, Map<string, RoadWay>>();
  const folds = new Map<string, { ground: string; to: string; via: string }>();
  const firstStep = new Set<string>();
  const note = (from: string, to: string, way: RoadWay): void => {
    const row = ways.get(from) ?? new Map<string, RoadWay>();
    ways.set(from, row);
    const existing = row.get(to);
    // The way on outranks the way back: a road has only one of the first.
    if (!existing || (way.main && !existing.main)) row.set(to, way);
  };
  for (const [fromName, toName] of steps) {
    const from = CAMPAIGN_BOOK_AREAS[bookAreaKey(act, fromName)];
    const first = CAMPAIGN_BOOK_AREAS[bookAreaKey(act, toName)];
    if (!from || !first) continue;
    const home = campaignAreaHome(from);
    if (!home) continue;
    // Absorb the run of ground this project has no map for, one step at a time.
    let target = first;
    let ground: CampaignBookArea | undefined;
    let guard = 0;
    while (!campaignAreaHome(target) && guard < MAX_FOLDED_STEPS) {
      guard += 1;
      ground ??= target;
      const onward = steps.find(([stepFrom]) => stepFrom === target.name);
      if (!onward) break;
      const next = CAMPAIGN_BOOK_AREAS[bookAreaKey(act, onward[1])];
      if (!next) break;
      target = next;
    }
    const targetHome = campaignAreaHome(target);
    if (!targetHome) continue;
    if (home === targetHome) continue;
    const main = !firstStep.has(home);
    if (main) firstStep.add(home);
    const via = ground ? viaName(ground.name) : undefined;
    const method = wayMethod(from, target, "");
    note(home, targetHome, { via, method, main });
    // The same ground is the way back the hero came, and it is walked back
    // into the map it dives from, so each side of the fold knows its stake.
    note(targetHome, home, { via, method, main: false });
    if (ground) {
      folds.set(home, { ground: ground.name, to: targetHome, via: viaName(ground.name) });
      folds.set(targetHome, { ground: ground.name, to: home, via: viaName(ground.name) });
    }
  }
  return { ways, folds };
}

/**
 * Every way on the book's own map gives this project's areas, in the order the
 * book lists them: from each area's own exits, folded onto the maps here, so
 * each area's open doorways keep their places on its rim.
 */
export function campaignBookLegs(): readonly CampaignBookLeg[] {
  const legs: CampaignBookLeg[] = [];
  const seen = new Set<string>();
  const add = (leg: CampaignBookLeg): void => {
    const key = `${leg.from}|${leg.to}`;
    if (seen.has(key)) return;
    seen.add(key);
    legs.push(leg);
  };
  const roads = new Map<number, RoadFolds>();
  for (const act of Object.keys(ACT_AREAS).map(Number)) roads.set(act, roadFolds(act));
  for (const area of Object.values(CAMPAIGN_BOOK_AREAS)) {
    const home = campaignAreaHome(area);
    if (!home) continue;
    const road = roads.get(area.act);
    for (const label of area.exits) {
      for (const target of campaignBookExitTargets(area.act, label)) {
        const targetHome = campaignAreaHome(target);
        if (targetHome === home) continue;
        if (targetHome) {
          if (campaignBookUnlaidReason(area.act, area.name, target.name)) continue;
          // The book's own exit decides how the ground is crossed: a portal
          // is opened however the floor reads, and the road only says which
          // leg is the way on and which ground it stands in for.
          const way = road?.ways.get(home)?.get(targetHome);
          add({
            from: home,
            to: targetHome,
            method: wayMethod(area, target, label),
            via: way?.via,
            main: way?.main === true,
          });
          continue;
        }
        // Ground with no map here: the road folds through it to the area on
        // the far side, and only the first of its steps is the way out.
        const fold = road?.folds.get(home);
        if (!fold || fold.ground !== target.name) continue;
        const way = road?.ways.get(home)?.get(fold.to);
        add({
          from: home,
          to: fold.to,
          method: way?.method ?? wayMethod(area, target, label),
          via: fold.via,
          main: way?.main === true,
        });
      }
    }
  }
  // A road the book's exits do not spell out still has to be walked, so any
  // step the exits above missed is laid down rather than lost.
  for (const road of roads.values()) {
    for (const [from, targets] of road.ways) {
      for (const [to, way] of targets) {
        add({ from, to, method: way.method, via: way.via, main: way.main });
      }
    }
  }
  return legs;
}

/**
 * Each act's roads as the hero actually walks them, in order: the act's own
 * road from its town to the boss, and any road that forks off it. Act II's
 * palace road sets out from Lut Gholein again once the Amulet is in hand,
 * and Nihlathak's road sets out from Harrogath, so an act is not one
 * straight line and the fork is written down rather than lost.
 */
export function campaignBookRoads(act: number): readonly (readonly string[])[] {
  const steps = ACT_ROADS[act] ?? [];
  const roads: string[][] = [];
  let road: string[] = [];
  let last = "";
  for (const [fromName, toName] of steps) {
    const from = CAMPAIGN_BOOK_AREAS[bookAreaKey(act, fromName)];
    const home = from ? campaignAreaHome(from) : undefined;
    if (!home) continue;
    // A step out of anywhere but where the last one came in starts a road of
    // its own: the story forks, and both branches leave ground it names.
    if (road.length && home !== last) {
      roads.push(road);
      road = [];
    }
    if (!road.length) road.push(home);
    // Absorb the run of ground this project has no map for, as roadFolds does.
    let target: CampaignBookArea | undefined = CAMPAIGN_BOOK_AREAS[bookAreaKey(act, toName)];
    let guard = 0;
    while (target && !campaignAreaHome(target) && guard < MAX_FOLDED_STEPS) {
      guard += 1;
      const onward = steps.find(([stepFrom]) => stepFrom === target?.name);
      target = onward ? CAMPAIGN_BOOK_AREAS[bookAreaKey(act, onward[1])] : undefined;
    }
    const targetHome = target ? campaignAreaHome(target) : undefined;
    if (!targetHome) continue;
    if (targetHome !== road[road.length - 1]) road.push(targetHome);
    last = targetHome;
  }
  if (road.length) roads.push(road);
  return roads;
}

/** The reason a book leg is walked here, if it is one of the walked ones. */
export function campaignBookWalkedLeg(act: number, from: string, to: string): string | undefined {
  return WALKED_LEGS[`${act}|${from}|${to}`] ?? WALKED_LEGS[`${act}|${to}|${from}`];
}

/** The book's legs this project cannot lay, with the reason each one is out. */
export function campaignBookUnlaidLegs(): readonly { act: number; from: string; to: string; reason: string }[] {
  return Object.entries(UNLAID_LEGS).map(([key, reason]) => {
    const [act, from, to] = key.split("|");
    return { act: Number(act), from: from ?? "", to: to ?? "", reason };
  });
}

/**
 * The reason a book leg is not laid here, if it is one of the unlaid ones. A
 * leg is the same ground read either way, so both directions are looked up.
 */
export function campaignBookUnlaidReason(act: number, from: string, to: string): string | undefined {
  return UNLAID_LEGS[`${act}|${from}|${to}`] ?? UNLAID_LEGS[`${act}|${to}|${from}`];
}

/** The act an exit jumps to, when it leaves its own act's walk altogether. */
export function campaignBookCrossActExit(act: number, area: string, label: string): number | undefined {
  return CROSS_ACT_EXITS[`${act}|${area}|${label}`];
}

/** The book's areas an act's road folds away, because there is no map here. */
export function campaignBookFoldedGrounds(): ReadonlySet<string> {
  const grounds = new Set<string>();
  for (const act of Object.keys(ACT_AREAS).map(Number)) {
    for (const fold of roadFolds(act).folds.values()) grounds.add(fold.ground);
  }
  return grounds;
}

/**
 * The book's areas one act's road crosses that this project has no map for.
 * The ground the road *ends* in is not crossed: the act simply ends there.
 */
export function campaignBookRoadGrounds(act: number): readonly string[] {
  const steps = ACT_ROADS[act] ?? [];
  const grounds: string[] = [];
  for (const [, toName] of steps) {
    const area = CAMPAIGN_BOOK_AREAS[bookAreaKey(act, toName)];
    if (!area || campaignAreaHome(area)) continue;
    if (!steps.some(([fromName]) => fromName === area.name)) continue;
    grounds.push(area.name);
  }
  return grounds;
}
