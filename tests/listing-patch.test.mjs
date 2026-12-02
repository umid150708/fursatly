/** The rules behind scripts/fix-listing.mjs: what a patch may change, and what it never touches. */
import { describe, it, expect } from 'vitest';
import { applyPatch } from '../scripts/lib/listing-patch.mjs';

const row = {
  title: 'Qizlar Biznes Marafoni',
  location: "O'zbekiston",
  language: 'Uzbek',
  research_data: {
    slug: 'qizlar-biznes-marafoni',
    keyDetails: ['5 kunlik bepul amaliy oromgoh', 'Free for all participants'],
    translations: { uz: { title: 'Qizlar Biznes Marafoni' }, ru: { title: 'Марафон бизнеса для девушек' } },
  },
};

describe('applyPatch', () => {
  it('changes columns and reports the before/after', () => {
    const out = applyPatch(row, { title: "Girls' Business Marathon", location: 'Uzbekistan', language: 'English' });
    expect(out.columns).toEqual({ title: "Girls' Business Marathon", location: 'Uzbekistan', language: 'English' });
    expect(out.research_data).toBeUndefined();
    expect(out.diff[0]).toEqual({ field: 'title', before: 'Qizlar Biznes Marafoni', after: "Girls' Business Marathon" });
  });

  it('sets a nested research value and replaces an array whole', () => {
    const out = applyPatch(row, {
      'research.keyDetails': ['5 days of free hands-on training', 'Free for all participants'],
      'research.translations.uz.title': 'Qizlar biznes marafoni',
    });
    expect(out.research_data.keyDetails[0]).toBe('5 days of free hands-on training');
    expect(out.research_data.translations.uz.title).toBe('Qizlar biznes marafoni');
    expect(out.research_data.translations.ru.title).toBe('Марафон бизнеса для девушек'); // untouched siblings stay
    expect(out.research_data.slug).toBe('qizlar-biznes-marafoni');
  });

  it('can set one array position', () => {
    const out = applyPatch(row, { 'research.keyDetails.0': '5 days of free hands-on training' });
    expect(out.research_data.keyDetails).toEqual(['5 days of free hands-on training', 'Free for all participants']);
  });

  it('never mutates the row it was given', () => {
    const before = JSON.stringify(row);
    applyPatch(row, { 'research.keyDetails.0': 'x', title: 'y' });
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each(['research.slug', 'research.rejected', 'research.duplicate_of', 'research.rejectedAt'])('refuses %s', (key) => {
    expect(() => applyPatch(row, { [key]: 'x' })).toThrow(/off limits/);
  });

  it('refuses anything else, so a typo cannot write a stray column', () => {
    expect(() => applyPatch(row, { is_active: false })).toThrow(/Unknown key/);
    expect(() => applyPatch(row, { description: 'x' })).toThrow(/Unknown key/);
    expect(() => applyPatch(row, { title: '' })).toThrow(/non-empty/);
    expect(() => applyPatch(row, ['title'])).toThrow(/JSON object/);
  });
});
