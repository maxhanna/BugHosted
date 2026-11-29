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

/** A place named in some text, and where that name sits in it. */
export interface PlaceMentionSpan {
  /** Offset of the match in the text it was found in. */
  index: number;
  /** Length of the matched text, separators between its words included. */
  length: number;
  mention: PlaceMention;
}

interface PlaceEntry extends PlaceMention {
  /** Lower-cased, accent-stripped words the text has to contain, in order. */
  words: string[];
}

interface WordToken {
  /** Lower-cased, accent-stripped word. */
  word: string;
  index: number;
  length: number;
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

/** Words keep their own accents here, so a match can be sliced out of the text. */
const WORD_PATTERN = /[\p{L}\p{N}]+/gu;

const normalize = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const toWords = (value: string): string[] =>
  normalize(value).split(/[^a-z0-9]+/).filter(Boolean);

const toWordTokens = (value: string): WordToken[] => {
  const tokens: WordToken[] = [];
  for (const match of value.matchAll(WORD_PATTERN)) {
    tokens.push({ word: normalize(match[0]), index: match.index ?? 0, length: match[0].length });
  }
  return tokens;
};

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
 * Places named in some text, matched case- and accent-insensitively on word
 * boundaries, with the offsets of the matches. The longest name wins ("Mexico
 * City" does not also match Mexico), each place appears once, handles and tags
 * ("@mexico", "#mexico") are skipped, and nothing is returned for unreadable
 * text.
 */
export function findPlaceMentionSpans(text: string | null | undefined, limit = 4): PlaceMentionSpan[] {
  const source = text ?? '';
  const tokens = toWordTokens(source);
  if (!tokens.length) return [];

  const spans: PlaceMentionSpan[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < tokens.length && spans.length < limit; i++) {
    const candidates = PLACE_INDEX.get(tokens[i].word);
    if (!candidates) continue;
    let best: PlaceEntry | null = null;
    for (const candidate of candidates) {
      if (candidate.words.length > tokens.length - i) continue;
      let j = 1;
      while (j < candidate.words.length && tokens[i + j].word === candidate.words[j]) j++;
      if (j === candidate.words.length && (!best || candidate.words.length > best.words.length)) {
        best = candidate;
      }
    }
    if (!best) continue;
    // A handle or a hashtag is not a reference to the place.
    const before = source[tokens[i].index - 1];
    if (before === '@' || before === '#') continue;
    const start = tokens[i].index;
    const last = tokens[i + best.words.length - 1];
    // Step over the whole phrase so it is read once, not word by word.
    i += best.words.length - 1;
    const key = best.words.join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    spans.push({
      index: start,
      length: last.index + last.length - start,
      mention: { name: best.name, kind: best.kind, lat: best.lat, lon: best.lon },
    });
  }
  return spans;
}

/** The places named in some text, without their offsets. */
export function findPlaceMentions(text: string | null | undefined, limit = 4): PlaceMention[] {
  return findPlaceMentionSpans(text, limit).map(span => span.mention);
}

/** Escapes text so it can be placed inside element content or an attribute. */
export function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The same text with every place name wrapped in a link that opens the globe
 * on it. The surrounding text is left exactly as it came in, so callers that
 * build HTML themselves (the post renderer) keep their own markup, and callers
 * with plain text escape it first.
 */
export function linkPlaceMentionsInText(text: string, limit = 4): string {
  const spans = findPlaceMentionSpans(text, limit);
  if (!spans.length) return text;
  let html = '';
  let cursor = 0;
  for (const span of spans) {
    const label = escapeHtmlText(span.mention.name);
    html += text.slice(cursor, span.index);
    html += `<span class="globeLocationLink" role="link" tabindex="0" title="Open ${label} on the globe"`
      + ` data-lat="${span.mention.lat}" data-lon="${span.mention.lon}" data-label="${label}">`
      + text.slice(span.index, span.index + span.length)
      + '</span>';
    cursor = span.index + span.length;
  }
  return html + text.slice(cursor);
}
