import { findPlaceMentions } from './place-mentions';

describe('findPlaceMentions', () => {
  it('finds a country named in the middle of a sentence, ignoring case', () => {
    const mentions = findPlaceMentions('Something happened in MEXICO yesterday');
    expect(mentions.map(mention => mention.name)).toEqual(['Mexico']);
    expect(mentions[0].kind).toBe('country');
    expect(mentions[0].lat).toBeCloseTo(23.63, 1);
  });

  it('pings the longest name so a city is not also reported as its country', () => {
    const mentions = findPlaceMentions('Protests in Mexico City this week');
    expect(mentions.map(mention => mention.name)).toEqual(['Mexico City']);
    expect(mentions[0].kind).toBe('city');
  });

  it('reports a place once and matches across accents', () => {
    const mentions = findPlaceMentions('Montreal, then MONTREAL again, and Montréal once more');
    expect(mentions.map(mention => mention.name)).toEqual(['Montréal']);
  });

  it('finds several places in one post', () => {
    const names = findPlaceMentions('Flew from Tokyo to Brazil, then on to Paris')
      .map(mention => mention.name);
    expect(names).toEqual(['Tokyo', 'Brazil', 'Paris']);
  });

  it('does not ping everyday words that happen to be place names', () => {
    expect(findPlaceMentions('Turkey dinner with chile and a nice view')).toEqual([]);
  });

  it('reads common short forms for countries', () => {
    expect(findPlaceMentions('Back in the USA').map(mention => mention.name)).toEqual(['United States']);
    expect(findPlaceMentions('a quiet week in the UK').map(mention => mention.name)).toEqual(['United Kingdom']);
  });

  it('only matches whole words', () => {
    expect(findPlaceMentions('Mexican food and Brazilian music')).toEqual([]);
  });

  it('returns nothing for empty or unreadable text', () => {
    expect(findPlaceMentions('')).toEqual([]);
    expect(findPlaceMentions(undefined)).toEqual([]);
    expect(findPlaceMentions('!!! 123 ...')).toEqual([]);
  });
});
