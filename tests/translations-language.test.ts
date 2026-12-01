/**
 * The interface dictionaries must each be written in their own language. translations.test.mjs
 * proves the three locales have the same keys; this proves the English dictionary is English,
 * the Uzbek one is not English or Cyrillic, and the Russian one is Cyrillic — the same detector
 * the daily audit runs over live pages (src/pipeline/language.mjs).
 */
import { describe, it, expect } from 'vitest';
import { translations } from '../src/lib/translations';
import { leaksInto } from '../src/pipeline/language.mjs';

const strings = (value: unknown, path: string): Array<[string, string]> => {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => strings(v, `${path}.${k}`));
  return [];
};

describe.each(['en', 'uz', 'ru'] as const)('translations.%s', (locale) => {
  it(`reads as ${locale}`, () => {
    const leaks = strings(translations[locale], locale)
      .map(([path, text]) => ({ path, text, leak: leaksInto(text, locale) }))
      .filter((x) => x.leak)
      .map((x) => `${x.path}: "${x.text.slice(0, 60)}" (${x.leak!.why})`);
    expect(leaks).toEqual([]);
  });
});
