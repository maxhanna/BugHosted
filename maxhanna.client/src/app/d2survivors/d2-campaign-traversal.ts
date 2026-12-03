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
 * Legs that run from a parent area to a side dungeon are `interact` and are
 * not marked `main`: the side area's only way out is the same door back.
 *
 * Where the original route passes through an area this project never built
 * (the Underground Passage, the Halls of the Dead, the Maggot Lair and so on)
 * the leg is folded into one `interact` leg whose `via` names the missing
 * ground it stands in for.
 */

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

const leg = (
  to: string,
  method: CampaignTransitionMethod,
  detail: string,
  main = false,
  via?: string,
): CampaignAreaLink => ({ to, method, detail, main, via });

/** One leg in each direction, so the graph is the same read either way. */
const pair = (
  from: string,
  to: string,
  method: CampaignTransitionMethod,
  detail: string,
  options: { main?: boolean; back?: string; via?: string } = {},
): [string, CampaignAreaLink, string, CampaignAreaLink] => [
  from,
  leg(to, method, detail, options.main === true, options.via),
  to,
  leg(from, method, options.back ?? detail, false, options.via),
];

/** The area at the end of each act's road: the act's boss waits there. */
export const CAMPAIGN_BOSS_AREAS: ReadonlySet<string> = new Set([
  "Catacombs",
  "Tal Rasha's Tomb",
  "Durance of Hate",
  "Chaos Sanctuary",
  "Throne of Destruction",
]);

/** The story's leaps between acts. */
export const CAMPAIGN_ACT_TRANSITIONS: ReadonlyArray<{ from: string; to: string; detail: string }> = [
  { from: "Catacombs", to: "Lut Gholein", detail: "Return to town and talk to Warriv" },
  { from: "Tal Rasha's Tomb", to: "Kurast Docks", detail: "Talk to Jerhyn, then Meshif, in Lut Gholein" },
  { from: "Durance of Hate", to: "Pandemonium Fortress", detail: "The red portal over the blood bridge" },
  { from: "Chaos Sanctuary", to: "Harrogath", detail: "Talk to Tyrael for the red portal" },
];

const LEGS: ReadonlyArray<[string, CampaignAreaLink, string, CampaignAreaLink]> = [
  // ---------------------------------------------------------------- Act I
  pair("Rogue Encampment", "Blood Moor", "walk", "Town exit bridge", { main: true }),
  pair("Blood Moor", "Cold Plains", "walk", "The trail east", { main: true }),
  pair("Cold Plains", "Stony Field", "walk", "The road past the stones", { main: true }),
  // The original route dives through the Underground Passage; the passage
  // itself has no map here, so the fields are joined by the road instead, and
  // its trees are cut open along the way on the hero walks.
  pair("Stony Field", "Dark Wood", "walk", "The path from the stones into the wood", {
    main: true, back: "The path back to the stones", via: "Underground Passage",
  }),
  pair("Dark Wood", "Black Marsh", "walk", "The marsh road", { main: true }),
  pair("Black Marsh", "Tamoe Highland", "walk", "The highland path", { main: true }),
  pair("Tamoe Highland", "Monastery Gate", "walk", "The monastery's stone archway", { main: true }),
  pair("Monastery Gate", "Outer Cloister", "walk", "Through the gate", { main: true }),
  pair("Outer Cloister", "Barracks", "interact", "The monastery door", { main: true }),
  pair("Barracks", "Jail", "interact", "Stairs down to the Jail", { main: true, back: "Stairs up to the Barracks" }),
  pair("Jail", "Inner Cloister", "interact", "Stairs up to the Inner Cloister", { main: true, back: "Stairs down to the Jail" }),
  pair("Inner Cloister", "Cathedral", "interact", "The Cathedral doors", { main: true }),
  pair("Cathedral", "Catacombs", "interact", "Stairs down to the Catacombs", { main: true, back: "Stairs up to the Cathedral" }),

  // --------------------------------------------------------------- Act II
  pair("Lut Gholein", "Rocky Waste", "walk", "The main desert gate", { main: true }),
  pair("Lut Gholein", "Sewers", "interact", "The trapdoor to the Sewers", { back: "The ladder back to Lut Gholein" }),
  pair("Lut Gholein", "Harem", "interact", "The palace door (after the Claw Viper Temple)", { back: "The palace door back into town" }),
  pair("Rocky Waste", "Dry Hills", "walk", "The hills road", { main: true }),
  pair("Dry Hills", "Far Oasis", "walk", "The road to the oasis", { main: true }),
  pair("Far Oasis", "Lost City", "walk", "The path to the lost city", { main: true }),
  pair("Lost City", "Valley of Snakes", "walk", "The valley path", { main: true }),
  pair("Valley of Snakes", "Claw Viper Temple", "interact", "The temple entrance", { main: true, back: "The temple exit" }),
  pair("Harem", "Palace Cellar", "interact", "Stairs down to the Palace Cellar", { main: true, back: "Stairs up to the Harem" }),
  pair("Palace Cellar", "Arcane Sanctuary", "interact", "The portal to the Arcane Sanctuary", { main: true }),
  pair("Arcane Sanctuary", "Canyon of the Magi", "interact", "The red portal to the Canyon", { main: true }),
  pair("Canyon of the Magi", "Tal Rasha's Tomb", "interact", "The true tomb's entrance", { main: true, back: "Back out to the Canyon" }),

  // -------------------------------------------------------------- Act III
  pair("Kurast Docks", "Spider Forest", "walk", "The wooden bridge", { main: true }),
  // Map generation sometimes joins the Spider Forest straight to the Flayer
  // Jungle, but each area here is one fixed map, so the marsh is always the
  // way through and the shortcut has nowhere to spawn.
  pair("Spider Forest", "Great Marsh", "walk", "The marsh trail", { main: true }),
  pair("Great Marsh", "Flayer Jungle", "walk", "The jungle trail", { main: true }),
  pair("Flayer Jungle", "Lower Kurast", "walk", "The road into Lower Kurast", { main: true }),
  pair("Lower Kurast", "Kurast Bazaar", "walk", "The bazaar road", { main: true }),
  pair("Kurast Bazaar", "Upper Kurast", "walk", "The road to Upper Kurast", { main: true }),
  pair("Upper Kurast", "Kurast Causeway", "walk", "The causeway road", { main: true }),
  pair("Kurast Causeway", "Travincal", "walk", "The causeway into Travincal", { main: true }),
  pair("Travincal", "Durance of Hate", "interact", "Stairs down to the Durance (smash the Compelling Orb)", {
    main: true, back: "Stairs up to Travincal",
  }),

  // --------------------------------------------------------------- Act IV
  pair("Pandemonium Fortress", "Outer Steppes", "walk", "The stone stairway", { main: true }),
  pair("Outer Steppes", "Plains of Despair", "walk", "The plateau road", { main: true }),
  pair("Plains of Despair", "City of the Damned", "walk", "The road to the damned city", { main: true }),
  pair("City of the Damned", "River of Flame", "interact", "The stairway down to the River of Flame", {
    main: true, back: "The stairway up to the City",
  }),
  pair("River of Flame", "Chaos Sanctuary", "walk", "The bridge into the Chaos Sanctuary", { main: true }),

  // ---------------------------------------------------------------- Act V
  pair("Harrogath", "Bloody Foothills", "walk", "The fortress gate", { main: true }),
  pair("Harrogath", "Nihlathak's Temple", "interact", "The red portal to Nihlathak's Temple", {
    back: "The portal back to Harrogath",
  }),
  pair("Bloody Foothills", "Frigid Highlands", "walk", "The mountain road", { main: true }),
  pair("Frigid Highlands", "Arreat Plateau", "walk", "The plateau road", { main: true }),
  pair("Arreat Plateau", "Crystalline Passage", "interact", "The ice cave entrance", {
    main: true, back: "The cave mouth back to the Plateau",
  }),
  pair("Crystalline Passage", "Glacial Trail", "interact", "The cave exit", { main: true }),
  pair("Crystalline Passage", "Frozen River", "interact", "The frozen river's cave exit", {
    back: "The cave back to the Crystalline Passage",
  }),
  pair("Nihlathak's Temple", "Halls of Vaught", "interact", "Stairs down to the Halls of Vaught", {
    main: true, back: "Stairs up to the Temple",
  }),
  pair("Glacial Trail", "Frozen Tundra", "interact", "The cave exit to the tundra", { main: true }),
  pair("Frozen Tundra", "Ancients' Way", "interact", "The ice cave entrance", { main: true }),
  pair("Ancients' Way", "Arreat Summit", "interact", "The exit to the summit", { main: true }),
  pair("Arreat Summit", "Worldstone Keep", "interact", "The Worldstone Keep's door", { main: true }),
  pair("Worldstone Keep", "Throne of Destruction", "interact", "Stairs down to the Throne", { main: true, back: "Stairs up to the Keep" }),
];

/** Every leg, listed under the area it leaves. */
export const CAMPAIGN_AREA_LINKS: Readonly<Record<string, readonly CampaignAreaLink[]>> = (() => {
  const links: Record<string, CampaignAreaLink[]> = {};
  for (const [from, forward, to, back] of LEGS) {
    (links[from] ??= []).push(forward);
    (links[to] ??= []).push(back);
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
