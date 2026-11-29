import { CITY_COORDS, COUNTRY_COORDS } from './coordinates';

/** How precise a mentioned place is — city pings zoom in further than countries. */
export type PlaceMentionKind = 'city' | 'country';

export interface PlaceMention {
  /** Place name as it should read in a ping label ("Mexico", "Mexico City"). */
  name: string;
  kind: PlaceMentionKind;
  lat: number;
  lon: number;
}

interface PlaceEntry extends PlaceMention {
  /** Lower-cased, accent-stripped words the text has to contain, in order. */
  words: string[];
}

/** Place names that are far more often everyday English or a first name, so a
 *  post using them is usually not talking about the place. */
const EVERYDAY_WORDS = new Set([
  'chad', 'jordan', 'georgia', 'turkey', 'chile', 'nice', 'mobile', 'moss', 'salvador',
]);

/** Short forms people actually type for countries we list. */
const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'United States',
  uk: 'United Kingdom',
  uae: 'United Arab Emirates',
  holland: 'Netherlands',
};

const normalize = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const toWords = (value: string): string[] =>
  normalize(value).split(/[^a-z0-9]+/).filter(Boolean);

/** "Mexico City, Mexico City – Mexico" → "Mexico City". */
const cityName = (key: string): string => key.split(',')[0]?.trim() || key;

function buildIndex(): Map<string, PlaceEntry[]> {
  const byName = new Map<string, PlaceEntry>();
  const consider = (name: string, coords: [number, number], kind: PlaceMentionKind) => {
    const words = toWords(name);
    if (!words.length) return;
    const key = words.join(' ');
    // Countries are added first, so a name shared by a country and a city
    // ("Singapore") keeps the country.
    if (byName.has(key)) return;
    if (words.length === 1 && EVERYDAY_WORDS.has(words[0])) return;
    byName.set(key, { name: name.trim(), kind, lat: coords[0], lon: coords[1], words });
  };

  for (const [name, coords] of Object.entries(COUNTRY_COORDS)) consider(name, coords, 'country');
  // Towns are left out on purpose: their names are mostly everyday words
  // ("Field", "Trinity", "Bath") and would ping far more false hits than real ones.
  for (const [name, coords] of Object.entries(CITY_COORDS)) consider(cityName(name), coords, 'city');

  for (const [alias, country] of Object.entries(COUNTRY_ALIASES)) {
    const target = byName.get(toWords(country).join(' '));
    if (target && !byName.has(alias)) byName.set(alias, { ...target, words: [alias] });
  }

  const index = new Map<string, PlaceEntry[]>();
  for (const entry of byName.values()) {
    const bucket = index.get(entry.words[0]);
    if (bucket) bucket.push(entry);
    else index.set(entry.words[0], [entry]);
  }
  return index;
}

/** First word of every place name → the names that start with it. */
const PLACE_INDEX = buildIndex();

/**
 * Places named in a post's text, matched case- and accent-insensitively on word
 * boundaries. The longest name wins ("Mexico City" does not also ping Mexico),
 * each place appears once, and nothing is returned for unreadable text.
 */
export function findPlaceMentions(text: string | null | undefined, limit = 4): PlaceMention[] {
  const tokens = toWords(text ?? '');
  if (!tokens.length) return [];

  const mentions: PlaceMention[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < tokens.length && mentions.length < limit; i++) {
    const candidates = PLACE_INDEX.get(tokens[i]);
    if (!candidates) continue;
    let best: PlaceEntry | null = null;
    for (const candidate of candidates) {
      if (candidate.words.length > tokens.length - i) continue;
      let j = 1;
      while (j < candidate.words.length && tokens[i + j] === candidate.words[j]) j++;
      if (j === candidate.words.length && (!best || candidate.words.length > best.words.length)) {
        best = candidate;
      }
    }
    if (!best) continue;
    // Step over the whole phrase so it is read once, not word by word.
    i += best.words.length - 1;
    const key = best.words.join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    mentions.push({ name: best.name, kind: best.kind, lat: best.lat, lon: best.lon });
  }
  return mentions;
}
