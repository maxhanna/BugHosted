import { TestBed } from '@angular/core/testing';
import { LocationLinksPipe } from './location-links.pipe';

describe('LocationLinksPipe', () => {
  let pipe: LocationLinksPipe;

  const html = (value: string): string =>
    (pipe.transform(value) as unknown as { changingThisBreaksApplicationSecurity: string })
      .changingThisBreaksApplicationSecurity;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [LocationLinksPipe] });
    pipe = TestBed.inject(LocationLinksPipe);
  });

  it('links the place a line of metadata names', () => {
    const out = html('Lima, Peru · Mar 3, 2026 · ID: 42');
    expect(out).toContain('data-label="Lima"');
    expect(out).toContain('>Peru</span>');
    expect(out).toContain('ID: 42');
  });

  it('escapes the text before adding link markup', () => {
    const out = html('<img src=x onerror=alert(1)> Mexico');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img');
    expect(out).toContain('>Mexico</span>');
  });

  it('leaves text without a place untouched', () => {
    expect(html('ID: 7')).toBe('ID: 7');
    expect(html('')).toBe('');
  });
});
