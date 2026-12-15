// The Horadric Cube's transmutation table.
//
// Diablo II's cube recipes cover hundreds of lines, but this game only carries
// the ingredients a few of them need: runes, gems and the items built from
// them. The two families that work on nothing but those are here - rune
// upgrades (three of a kind, a gem from Thul up, two from Um) and the gem
// grades (three of one colour and grade make the next) - and they are kept
// free of the component so the table can be read and tested on its own.

import { D2_GEM_BY_NAME } from "./d2-gems.generated";
import { D2_RUNES, d2Rune } from "./d2-runes";

/** The two items the Secret Cow Level's portal is summoned from. */
export const WIRTS_LEG_NAME = "Wirt's Leg";
export const CUBE_TOWN_PORTAL_TOME_NAME = "Tome of Town Portal";

/** The gem grades a recipe climbs, lowest first. */
export const CUBE_GEM_GRADES = ["Chipped", "Flawed", "Normal", "Flawless", "Perfect"] as const;

/**
 * Rune upgrades, keyed by the rune the recipe makes. `runes` is how many of the
 * rune below it are spent and `gem` is the gem the game's table also asks for;
 * the El-to-Thul upgrades need no gem.
 */
export const HORADRIC_RUNE_UPGRADES: Readonly<Record<string, { runes: number; gem?: string }>> = {
  Eld: { runes: 3 }, Tir: { runes: 3 }, Nef: { runes: 3 }, Eth: { runes: 3 }, Ith: { runes: 3 },
  Tal: { runes: 3 }, Ral: { runes: 3 }, Ort: { runes: 3 }, Thul: { runes: 3 },
  Amn: { runes: 3, gem: "Chipped Topaz" }, Sol: { runes: 3, gem: "Chipped Amethyst" },
  Shael: { runes: 3, gem: "Chipped Sapphire" }, Dol: { runes: 3, gem: "Chipped Ruby" },
  Hel: { runes: 3, gem: "Chipped Emerald" }, Io: { runes: 3, gem: "Chipped Diamond" },
  Lum: { runes: 3, gem: "Flawed Topaz" }, Ko: { runes: 3, gem: "Flawed Amethyst" },
  Fal: { runes: 3, gem: "Flawed Sapphire" }, Lem: { runes: 3, gem: "Flawed Ruby" },
  Pul: { runes: 3, gem: "Flawed Emerald" },
  Um: { runes: 2, gem: "Flawed Diamond" }, Mal: { runes: 2, gem: "Topaz" },
  Ist: { runes: 2, gem: "Amethyst" }, Gul: { runes: 2, gem: "Sapphire" },
  Vex: { runes: 2, gem: "Ruby" }, Ohm: { runes: 2, gem: "Emerald" }, Lo: { runes: 2, gem: "Diamond" },
  Sur: { runes: 2, gem: "Flawless Topaz" }, Ber: { runes: 2, gem: "Flawless Amethyst" },
  Jah: { runes: 2, gem: "Flawless Sapphire" }, Cham: { runes: 2, gem: "Flawless Ruby" },
  Zod: { runes: 2, gem: "Flawless Emerald" },
};

/** The part of a pack item a recipe reads: its name and its slot. */
export interface D2CubeIngredient {
  name: string;
  baseName?: string;
  slot?: string;
}

/** What a set of ingredients makes, by name, ready for the item factories. */
export interface D2CubeRecipe {
  rune?: string;
  gem?: string;
  /** A quest item the cube assembles rather than upgrades. */
  quest?: "horadricStaff" | "khalimsWill";
  /** The red portal to the Secret Cow Level, summoned in Rogue Encampment. */
  cowPortal?: boolean;
}

/** The two halves of the Horadric Staff, as the quest names them. */
export const HORADRIC_STAFF_PARTS = {
  shaft: "Staff of Kings",
  head: "Amulet of the Viper",
} as const;

/** Khalim's four relics, as Act III's quest names them. */
export const KHALIM_PARTS = [
  "Khalim's Flail",
  "Khalim's Eye",
  "Khalim's Brain",
  "Khalim's Heart",
] as const;

/**
 * The one recipe these ingredients make, or null. Extra ingredients spoil the
 * recipe, exactly as they do in the game: the cube reads the whole grid.
 */
export function horadricCubeRecipe(items: readonly D2CubeIngredient[]): D2CubeRecipe | null {
  if (!items.length) return null;
  // The quest recipe reads the whole grid too: the shaft and the head together,
  // and nothing else, are the Horadric Staff.
  const partName = (item: D2CubeIngredient): string => item.baseName ?? item.name;
  const shaft = items.filter((item) => partName(item) === HORADRIC_STAFF_PARTS.shaft);
  const head = items.filter((item) => partName(item) === HORADRIC_STAFF_PARTS.head);
  if (items.length === 2 && shaft.length === 1 && head.length === 1) {
    return { quest: "horadricStaff" };
  }
  // Khalim's Will takes all four relics and nothing else.
  if (items.length === KHALIM_PARTS.length) {
    const parts = KHALIM_PARTS.map((name) => items.filter((item) => partName(item) === name));
    if (parts.every((found) => found.length === 1)) return { quest: "khalimsWill" };
  }
  // Wirt's Leg and a Tome of Town Portal open the Secret Cow Level's red
  // portal. The cube reads the whole grid, so a third ingredient spoils it.
  if (items.length === 2) {
    const leg = items.filter((item) => item.name === WIRTS_LEG_NAME || item.baseName === WIRTS_LEG_NAME);
    const tome = items.filter((item) => item.name === CUBE_TOWN_PORTAL_TOME_NAME
      || item.baseName === CUBE_TOWN_PORTAL_TOME_NAME);
    if (leg.length === 1 && tome.length === 1) return { cowPortal: true };
  }
  const runes = items.filter((item) => item.slot === "rune");
  const gems = items.filter((item) => item.slot === "gem");
  if (runes.length + gems.length !== items.length) return null;

  if (runes.length >= 2 && runes.every((rune) => rune.name === runes[0].name)) {
    const source = d2Rune(runes[0].name);
    const next = source ? D2_RUNES[source.order] : undefined;
    const upgrade = next ? HORADRIC_RUNE_UPGRADES[next.name] : undefined;
    if (next && upgrade && runes.length === upgrade.runes) {
      if (!upgrade.gem) {
        if (!gems.length) return { rune: next.name };
      } else if (gems.length === 1 && gems[0].name === upgrade.gem) {
        return { rune: next.name };
      }
    }
  }

  if (gems.length === 3 && gems.every((gem) => gem.name === gems[0].name)) {
    const gem = D2_GEM_BY_NAME[gems[0].name];
    const gradeIndex = gem ? (CUBE_GEM_GRADES as readonly string[]).indexOf(gem.grade) : -1;
    const nextGrade = gradeIndex >= 0 && gradeIndex < CUBE_GEM_GRADES.length - 1
      ? CUBE_GEM_GRADES[gradeIndex + 1] : null;
    if (gem && nextGrade) {
      // Flawed Amethyst -> Amethyst: the normal grade carries no prefix.
      const upgraded = `${nextGrade === "Normal" ? "" : `${nextGrade} `}${gem.color}`;
      if (D2_GEM_BY_NAME[upgraded]) return { gem: upgraded };
    }
  }

  return null;
}
