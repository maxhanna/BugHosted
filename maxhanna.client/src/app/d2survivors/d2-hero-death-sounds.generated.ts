/**
 * Every player class's recorded death takes, taken from the D2R extraction
 * and re-encoded to tiny mono Ogg/Opus files. Regenerate with
 * ``python tools/build_hero_death_sounds.py``.
 */
export const HERO_DEATH_SOUNDS: Record<string, readonly string[]> = {
  "amazon": [
    "assets/d2survivors/audio/death/amazon/amazon_death_1.ogg",
    "assets/d2survivors/audio/death/amazon/amazon_death_2.ogg",
    "assets/d2survivors/audio/death/amazon/amazon_death_3.ogg",
    "assets/d2survivors/audio/death/amazon/amazon_death_4.ogg",
    "assets/d2survivors/audio/death/amazon/amazon_death_5.ogg",
  ],
  "assassin": [
    "assets/d2survivors/audio/death/assassin/assassin_death_1.ogg",
    "assets/d2survivors/audio/death/assassin/assassin_death_2.ogg",
    "assets/d2survivors/audio/death/assassin/assassin_death_3.ogg",
    "assets/d2survivors/audio/death/assassin/assassin_death_4.ogg",
    "assets/d2survivors/audio/death/assassin/assassin_death_5.ogg",
  ],
  "barbarian": [
    "assets/d2survivors/audio/death/barbarian/barbarian_death_1.ogg",
    "assets/d2survivors/audio/death/barbarian/barbarian_death_2.ogg",
    "assets/d2survivors/audio/death/barbarian/barbarian_death_3.ogg",
  ],
  "druid": [
    "assets/d2survivors/audio/death/druid/druid_death_1.ogg",
    "assets/d2survivors/audio/death/druid/druid_death_2.ogg",
    "assets/d2survivors/audio/death/druid/druid_death_3.ogg",
    "assets/d2survivors/audio/death/druid/druid_death_4.ogg",
  ],
  "necromancer": [
    "assets/d2survivors/audio/death/necromancer/necromancer_death_1.ogg",
    "assets/d2survivors/audio/death/necromancer/necromancer_death_2.ogg",
    "assets/d2survivors/audio/death/necromancer/necromancer_death_3.ogg",
    "assets/d2survivors/audio/death/necromancer/necromancer_death_4.ogg",
  ],
  "paladin": [
    "assets/d2survivors/audio/death/paladin/paladin_death_1.ogg",
    "assets/d2survivors/audio/death/paladin/paladin_death_2.ogg",
    "assets/d2survivors/audio/death/paladin/paladin_death_3.ogg",
    "assets/d2survivors/audio/death/paladin/paladin_death_4.ogg",
  ],
  "sorceress": [
    "assets/d2survivors/audio/death/sorceress/sorceress_death_1.ogg",
    "assets/d2survivors/audio/death/sorceress/sorceress_death_2.ogg",
    "assets/d2survivors/audio/death/sorceress/sorceress_death_3.ogg",
    "assets/d2survivors/audio/death/sorceress/sorceress_death_4.ogg",
    "assets/d2survivors/audio/death/sorceress/sorceress_death_5.ogg",
  ],
  "warlock": [
    "assets/d2survivors/audio/death/warlock/warlock_death_1.ogg",
    "assets/d2survivors/audio/death/warlock/warlock_death_2.ogg",
    "assets/d2survivors/audio/death/warlock/warlock_death_3.ogg",
    "assets/d2survivors/audio/death/warlock/warlock_death_4.ogg",
  ],
};
