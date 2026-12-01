/**
 * The guard behind the extraction prompt: Uzbek titles and places get one more chance
 * to become English; clean fields are never touched; a failing model never loses a listing.
 */
import { describe, it, expect, vi } from 'vitest';
import { ensureEnglishFields } from '../src/pipeline/english-fields.mjs';
import { englishFieldsPrompt, LISTING_LANGUAGE_RULES, researchPrompt } from '../src/pipeline/prompts.mjs';

describe('ensureEnglishFields', () => {
  it('does not call the model when both fields are already English', async () => {
    const ask = vi.fn();
    const out = await ensureEnglishFields({ title: 'Gates Cambridge Scholarships', location: 'United Kingdom' }, ask);
    expect(ask).not.toHaveBeenCalled();
    expect(out).toEqual({ title: 'Gates Cambridge Scholarships', location: 'United Kingdom', changed: false });
  });

  it('takes the English rewrite of an Uzbek title and place', async () => {
    const ask = vi.fn().mockResolvedValue({ title: "Girls' Business Marathon", location: 'Uzbekistan' });
    const out = await ensureEnglishFields({ title: 'Qizlar Biznes Marafoni', location: "O'zbekiston" }, ask);
    expect(out).toEqual({ title: "Girls' Business Marathon", location: 'Uzbekistan', changed: true });
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0][0]).toContain('Qizlar Biznes Marafoni');
  });

  it('leaves a clean field alone even when only the other one leaks', async () => {
    const ask = vi.fn().mockResolvedValue({ title: 'SOMETHING ELSE ENTIRELY', location: 'Finland' });
    const out = await ensureEnglishFields({ title: 'AScI Internship Programme', location: 'Finlandiya' }, ask);
    expect(out.title).toBe('AScI Internship Programme');
    expect(out.location).toBe('Finland');
  });

  it('refuses a rewrite that is still not English', async () => {
    const ask = vi.fn().mockResolvedValue({ title: "Ko'mak loyihasi", location: 'Toshkent' });
    const out = await ensureEnglishFields({ title: "Ko'mak loyihasi", location: 'Toshkent' }, ask);
    expect(out).toEqual({ title: "Ko'mak loyihasi", location: 'Toshkent', changed: false });
  });

  it('keeps the listing when the model fails or answers nonsense', async () => {
    const failing = vi.fn().mockRejectedValue(new Error('Groq HTTP 500'));
    expect(await ensureEnglishFields({ title: 'Rahimov matematika olimpiadasi', location: 'Online' }, failing))
      .toEqual({ title: 'Rahimov matematika olimpiadasi', location: 'Online', changed: false });
    const nonsense = vi.fn().mockResolvedValue(null);
    expect((await ensureEnglishFields({ title: 'Rahimov matematika olimpiadasi', location: 'Online' }, nonsense)).changed).toBe(false);
  });

  it('handles a missing location', async () => {
    const ask = vi.fn().mockResolvedValue({ title: 'Stanford University Undergraduate Financial Aid', location: '' });
    const out = await ensureEnglishFields({ title: 'Stenford universitetining bakalavriat talabalariga moliyaviy yordam dasturi', location: null }, ask);
    expect(out.title).toBe('Stanford University Undergraduate Financial Aid');
    expect(out.location).toBeNull();
  });
});

describe('the prompts', () => {
  it('ask for English where the site shows English', () => {
    expect(LISTING_LANGUAGE_RULES).toMatch(/title: .*English/);
    expect(LISTING_LANGUAGE_RULES).toMatch(/location: .*English/);
    expect(LISTING_LANGUAGE_RULES).toMatch(/language: the language the programme itself runs in/);
    expect(researchPrompt('t', 'd')).toMatch(/Write every field in English/);
    expect(englishFieldsPrompt({ title: 'a', location: 'b' })).toMatch(/Toshkent → Tashkent/);
  });
});
