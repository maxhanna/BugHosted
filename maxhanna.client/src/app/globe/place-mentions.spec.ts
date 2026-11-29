import { findPlaceMentionSpans, findPlaceMentions, linkPlaceMentionsInText } from './place-mentions';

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

  it('reports where the match sits so a link can wrap it', () => {
    const text = 'I wanna go to Mexico';
    const spans = findPlaceMentionSpans(text);
    expect(spans.length).toBe(1);
    expect(text.slice(spans[0].index, spans[0].index + spans[0].length)).toBe('Mexico');

    const html = linkPlaceMentionsInText(text);
    expect(html).toContain('class="globeLocationLink"');
    expect(html).toContain('data-lat="23.63"');
    expect(html).toContain('>Mexico</span>');
    expect(html.startsWith('I wanna go to ')).toBeTrue();
  });

  it('leaves handles, tags and plain text alone when linking', () => {
    expect(linkPlaceMentionsInText('hi @mexico and #mexico')).toBe('hi @mexico and #mexico');
    expect(linkPlaceMentionsInText('nothing to see')).toBe('nothing to see');
  });

  it('returns nothing for empty or unreadable text', () => {
    expect(findPlaceMentions('')).toEqual([]);
    expect(findPlaceMentions(undefined)).toEqual([]);
    expect(findPlaceMentions('!!! 123 ...')).toEqual([]);
  });
});

describe('linking place names', () => {
  const linkCount = (html: string): number => html.split('class="globeLocationLink"').length - 1;
  const longText = 'Tokyo, Paris, Brazil, Montreal and Berlin, then Vienna';

  it('links more than four places in one comment', () => {
    expect(linkCount(linkPlaceMentionsInText(longText))).toBe(6);
  });

  it('keeps the globe ping list at four places', () => {
    expect(findPlaceMentions(longText).length).toBe(4);
    expect(findPlaceMentions(longText, 1).length).toBe(1);
  });

  it('carries styling that sits inside the name into the link instead of splitting it', () => {
    const html = linkPlaceMentionsInText('**Mexico** City was warm');
    expect(linkCount(html)).toBe(1);
    expect(html).toContain('>**Mexico** City</span>');

    const italic = linkPlaceMentionsInText('*Mexico* City was warm');
    expect(linkCount(italic)).toBe(1);
    expect(italic).toContain('>*Mexico* City</span>');
  });

  it('leaves styling that wraps the whole name around the link', () => {
    expect(linkPlaceMentionsInText('I loved **Paris** last spring')).toContain('**<span class="globeLocationLink"');
    expect(linkPlaceMentionsInText('I loved **Paris** last spring')).toContain('>Paris</span>**');
    expect(linkPlaceMentionsInText('Saw [i]Berlin[/i] once')).toContain('[i]<span class="globeLocationLink"');
  });

  it('does not link a place named inside a tag', () => {
    const text = '<a href="https://example.test/Mexico">click</a>';
    expect(linkPlaceMentionsInText(text)).toBe(text);
  });
});
