import { CUBE_GEM_GRADES, HORADRIC_RUNE_UPGRADES, horadricCubeRecipe } from "./d2-horadric-cube";
import { D2_GEMS } from "./d2-gems.generated";
import { D2_RUNES } from "./d2-runes";

const rune = (name: string) => ({ name, slot: "rune" });
const gem = (name: string) => ({ name, slot: "gem" });
const shaft = () => ({ name: "Staff of Kings", baseName: "Staff of Kings", slot: "weapon" });
const head = () => ({ name: "Amulet of the Viper", baseName: "Amulet of the Viper", slot: "amulet" });
const khalim = (name: string) => ({ name, baseName: name, slot: name === "Khalim's Flail" ? "weapon" : "charm" });
const wirtLeg = () => ({ name: "Wirt's Leg", baseName: "Wirt's Leg", slot: "weapon" });
const townTome = () => ({ name: "Tome of Town Portal", slot: "tome" });
const khalimParts = () => [
  khalim("Khalim's Flail"), khalim("Khalim's Eye"), khalim("Khalim's Brain"), khalim("Khalim's Heart"),
];

describe("Horadric Cube recipes", () => {
  it("assembles the Horadric Staff from the Staff of Kings and the Viper Amulet", () => {
    expect(horadricCubeRecipe([shaft(), head()])).toEqual({ quest: "horadricStaff" });
    // The cube reads the whole grid, so the order of the two does not matter.
    expect(horadricCubeRecipe([head(), shaft()])).toEqual({ quest: "horadricStaff" });
  });

  it("will not assemble the staff from half of it or with a third ingredient", () => {
    expect(horadricCubeRecipe([shaft()])).toBeNull();
    expect(horadricCubeRecipe([head()])).toBeNull();
    expect(horadricCubeRecipe([shaft(), shaft()])).toBeNull();
    expect(horadricCubeRecipe([shaft(), head(), rune("El")])).toBeNull();
  });

  it("assembles Khalim's Will from the flail and all three relics", () => {
    expect(horadricCubeRecipe(khalimParts())).toEqual({ quest: "khalimsWill" });
    // The cube reads the whole grid, so the order of the four does not matter.
    expect(horadricCubeRecipe([...khalimParts()].reverse())).toEqual({ quest: "khalimsWill" });
  });

  it("will not assemble Khalim's Will from three relics or with a fifth ingredient", () => {
    expect(horadricCubeRecipe(khalimParts().slice(0, 3))).toBeNull();
    expect(horadricCubeRecipe([...khalimParts(), rune("El")])).toBeNull();
    expect(horadricCubeRecipe([...khalimParts().slice(0, 3), khalim("Khalim's Eye")])).toBeNull();
  });

  it("opens the Secret Cow Level from Wirt's Leg and a Tome of Town Portal", () => {
    expect(horadricCubeRecipe([wirtLeg(), townTome()])).toEqual({ cowPortal: true });
    // The cube reads the whole grid, so the order of the two does not matter.
    expect(horadricCubeRecipe([townTome(), wirtLeg()])).toEqual({ cowPortal: true });
  });

  it("will not open the cow portal with a third ingredient or only one of the two", () => {
    expect(horadricCubeRecipe([wirtLeg()])).toBeNull();
    expect(horadricCubeRecipe([townTome()])).toBeNull();
    expect(horadricCubeRecipe([wirtLeg(), townTome(), rune("El")])).toBeNull();
  });

  it("upgrades three El into one Eld with no gem", () => {
    expect(horadricCubeRecipe([rune("El"), rune("El"), rune("El")])).toEqual({ rune: "Eld" });
  });

  it("keeps the gem-free upgrades up to Thul", () => {
    expect(horadricCubeRecipe([rune("Ort"), rune("Ort"), rune("Ort")])).toEqual({ rune: "Thul" });
  });

  it("asks for the chipped Topaz on the Thul-to-Amn recipe", () => {
    const runes = [rune("Thul"), rune("Thul"), rune("Thul")];
    expect(horadricCubeRecipe(runes)).toBeNull();
    expect(horadricCubeRecipe(runes)).toBeNull();
    expect(horadricCubeRecipe([...runes, gem("Chipped Topaz")])).toEqual({ rune: "Amn" });
    expect(horadricCubeRecipe([...runes, gem("Chipped Ruby")])).toBeNull();
  });

  it("takes two runes and the gem from Um upward", () => {
    expect(horadricCubeRecipe([rune("Pul"), rune("Pul"), gem("Flawed Diamond")])).toEqual({ rune: "Um" });
    expect(horadricCubeRecipe([rune("Pul"), rune("Pul")])).toBeNull();
    expect(horadricCubeRecipe([rune("Jah"), rune("Jah"), gem("Flawless Ruby")])).toEqual({ rune: "Cham" });
    expect(horadricCubeRecipe([rune("Cham"), rune("Cham"), gem("Flawless Emerald")])).toEqual({ rune: "Zod" });
  });

  it("has no upgrade out of Zod", () => {
    // Zod's own entry is the recipe that makes it; nothing climbs past it.
    expect(HORADRIC_RUNE_UPGRADES["Zod"]).toBeDefined();
    expect(horadricCubeRecipe([rune("Zod"), rune("Zod"), gem("Flawless Emerald")])).toBeNull();
  });

  it("climbs a gem grade within one colour", () => {
    expect(CUBE_GEM_GRADES[0]).toBe("Chipped");
    expect(horadricCubeRecipe([gem("Chipped Amethyst"), gem("Chipped Amethyst"), gem("Chipped Amethyst")]))
      .toEqual({ gem: "Flawed Amethyst" });
    expect(horadricCubeRecipe([gem("Flawed Amethyst"), gem("Flawed Amethyst"), gem("Flawed Amethyst")]))
      .toEqual({ gem: "Amethyst" });
    expect(horadricCubeRecipe([gem("Flawless Ruby"), gem("Flawless Ruby"), gem("Flawless Ruby")]))
      .toEqual({ gem: "Perfect Ruby" });
  });

  it("leaves a Perfect gem alone", () => {
    expect(horadricCubeRecipe([gem("Perfect Ruby"), gem("Perfect Ruby"), gem("Perfect Ruby")])).toBeNull();
  });

  it("does not mix colours, and rejects a recipe with extra ingredients", () => {
    expect(horadricCubeRecipe([gem("Chipped Ruby"), gem("Chipped Ruby"), gem("Chipped Emerald")])).toBeNull();
    expect(horadricCubeRecipe([
      rune("El"), rune("El"), rune("El"), gem("Chipped Ruby"),
    ])).toBeNull();
    expect(horadricCubeRecipe([rune("El"), rune("El")])).toBeNull();
    expect(horadricCubeRecipe([])).toBeNull();
  });

  it("names runes and gems this game actually carries", () => {
    const runeNames = new Set(D2_RUNES.map((entry) => entry.name));
    for (const name of Object.keys(HORADRIC_RUNE_UPGRADES)) {
      expect(runeNames.has(name)).toBe(true);
      const wanted = HORADRIC_RUNE_UPGRADES[name].gem;
      if (wanted) expect(D2_GEMS.some((entry) => entry.name === wanted)).toBe(true);
    }
  });
});
