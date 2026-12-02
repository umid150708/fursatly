/**
 * The daily language audit: what it reports for a listing row and for a rendered page.
 * Fixtures are trimmed copies of real live rows and pages found leaking on 2026-12-01.
 */
import { describe, it, expect } from 'vitest';
import { acceptKey, auditHtml, auditListings, listingTexts, readThrough } from '../scripts/lib/language-audit.mjs';

const englishRow = {
  id: 'aaaaaaaa-0000-0000-0000-000000000001',
  title: 'Gates Cambridge Scholarships',
  location: 'United Kingdom',
  research_data: {
    slug: 'gates-cambridge-scholarships',
    officialWebsite: 'https://www.gatescambridge.org/apply',
    extendedDescription: 'A fully funded postgraduate scholarship at the University of Cambridge.',
    keyDetails: ['Full tuition and a living stipend'],
    translations: {
      uz: { title: "Gates Cambridge stipendiyalari", extendedDescription: "Kembrij universitetida to'liq moliyalashtiriladigan magistratura stipendiyasi." },
      ru: { title: 'Стипендии Gates Cambridge', extendedDescription: 'Полностью финансируемая стипендия магистратуры в Кембриджском университете.' },
    },
  },
};

const leakyRow = {
  id: 'bbbbbbbb-0000-0000-0000-000000000002',
  title: 'Rahimov matematika olimpiadasi',
  location: "O'zbekiston",
  research_data: {
    slug: 'rahimov-matematika-olimpiadasi',
    keyDetails: ['5 kunlik bepul amaliy oromgoh', 'Duration: the exact duration is not specified'],
    preparationResources: [
      { type: 'video', title: "O'ZBEKISTON RAHBARLARI (1924-yildan 2022-yilgacha)", channel: '3D DATA UZ', url: 'https://youtu.be/x' },
      { type: 'guide', title: 'Khan Academy - Mathematics', url: 'https://www.khanacademy.org' },
    ],
    translations: {
      uz: { title: 'Rahimov matematika olimpiadasi' },
      ru: { title: 'Олимпиада по математике Рагимова' },
    },
  },
};

describe('listingTexts', () => {
  it('lists what English mode shows and skips ids, links and other locales', () => {
    const fields = listingTexts(leakyRow).map(([field]) => field);
    expect(fields).toEqual(expect.arrayContaining(['title', 'location', 'keyDetails[0]', 'preparationResources[0].title']));
    expect(fields.some((f) => f.startsWith('translations') || f.includes('slug') || f.includes('url') || f.includes('channel'))).toBe(false);
  });
});

describe('auditListings', () => {
  it('reports nothing for a clean listing', () => {
    expect(auditListings([englishRow])).toEqual([]);
  });

  it('finds the Uzbek title, place, key detail and video title, and the filler', () => {
    const found = auditListings([leakyRow]);
    const at = (field) => found.find((f) => f.field === field);
    expect(at('title')?.kind).toBe('uzbek');
    expect(at('location')?.kind).toBe('uzbek');
    expect(at('keyDetails[0]')?.kind).toBe('uzbek');
    expect(at('preparationResources[0].title')?.kind).toBe('uzbek');
    expect(at('keyDetails[1]')?.kind).toBe('placeholder');
    expect(found.every((f) => f.id === leakyRow.id)).toBe(true);
  });

  it('finds English left in the Uzbek translation, and a missing translation', () => {
    const row = {
      id: 'cccccccc-0000-0000-0000-000000000003',
      title: 'Microsoft Imagine Cup',
      location: 'Online',
      research_data: {
        translations: {
          uz: { keyDetails: ['Up to $250,000 in cash prizes', 'Access to Azure and Microsoft for Startups'] },
        },
      },
    };
    const found = auditListings([row]);
    expect(found.find((f) => f.field === 'translations.uz.keyDetails[0]')?.kind).toBe('english');
    expect(found.find((f) => f.field === 'translations.ru')?.kind).toBe('missing');
  });

  it('skips what the agent has already judged fine', () => {
    const accepted = new Set([acceptKey(leakyRow.id, "O'zbekiston")]);
    const found = auditListings([leakyRow], accepted);
    expect(found.find((f) => f.field === 'location')).toBeUndefined();
    expect(found.find((f) => f.field === 'title')).toBeDefined();
  });
});

describe('auditHtml', () => {
  const page = (body, head = '') =>
    `<html><head><title>Fursatly — Unlock Your Future</title>${head}</head><body>${body}</body></html>`;

  it('reports nothing for an English page', () => {
    expect(auditHtml(page('<main><h1>Unlock Your Future</h1><p>Discover scholarships, competitions and programs.</p></main>'), '/')).toEqual([]);
  });

  it('finds Uzbek in visible text, the <title> and the meta description', () => {
    const html = page(
      '<main><h2>Qizlar Biznes Marafoni</h2><span>Toshkent</span></main>',
      '<meta name="description" content="Rahimov School tomonidan iqtidorli o\'quvchilarni aniqlash uchun matematika olimpiadasi">',
    ).replace('Unlock Your Future', 'Rahimov matematika olimpiadasi');
    const found = auditHtml(html, '/event/x');
    const where = found.map((f) => f.where);
    expect(where).toEqual(expect.arrayContaining(['<title>', 'meta[name="description"]', 'text']));
    expect(found.map((f) => f.text).join(' ')).toMatch(/Qizlar Biznes Marafoni/);
    expect(found.every((f) => f.url === '/event/x')).toBe(true);
  });

  it('ignores scripts: the page payload carries every locale', () => {
    const html = page('<main><p>Hello</p></main><script>self.__next_f.push(["Qizlar Biznes Marafoni — bakalavr va magistr uchun"])</script>');
    expect(auditHtml(html, '/')).toEqual([]);
  });
});

describe('readThrough', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: `id-${String(i).padStart(2, '0')}`, title: `T${i}`, research_data: {} }));

  it('is deterministic and covers every listing in a few days', () => {
    expect(readThrough(rows, 5, 5).map((r) => r.id)).toEqual(readThrough(rows, 5, 5).map((r) => r.id));
    const seen = new Set();
    for (let day = 0; day < 3; day += 1) readThrough(rows, day, 5).forEach((r) => seen.add(r.id));
    expect(seen.size).toBe(12);
  });

  it('summarises what a visitor reads', () => {
    const [item] = readThrough([leakyRow], 0, 5);
    expect(item.videos).toEqual(["O'ZBEKISTON RAHBARLARI (1924-yildan 2022-yilgacha)"]);
    expect(item.keyDetails[0]).toBe('5 kunlik bepul amaliy oromgoh');
  });

  it('copes with an empty table', () => {
    expect(readThrough([], 3)).toEqual([]);
  });
});
