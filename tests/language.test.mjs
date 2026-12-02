/**
 * The language detector behind the daily audit. Every positive below is a real
 * string that reached English mode on fursatly.uz (found 2026-12-01); every
 * negative is a real English title or place from the same table, so a false
 * alarm here would be a false alarm in the daily report too.
 */
import { describe, it, expect } from 'vitest';
import { leaksInto } from '../src/pipeline/language.mjs';

describe('leaksInto(text, "en")', () => {
  it.each([
    'Rahimov matematika olimpiadasi',
    'Model United Nations konferensiyalari',
    "Ko'mak loyihasi",
    'Qizlar Biznes Marafoni',
    'Stenford universitetining bakalavriat talabalariga moliyaviy yordam dasturi',
    'AScI internship programme: Bakalavr, magistr va bitirivchilar uchun Finlandiyada xarajatlari qoplanadigan amaliyot dasturi',
    'Amaliyot Ofisi — Yoshlar ishlari agentligida amaliyot dasturi',
  ])('flags the Uzbek title "%s"', (title) => {
    expect(leaksInto(title, 'en')?.kind).toBe('uzbek');
  });

  it.each([
    "O'zbekiston",
    'O‘zbekiston', // typographic apostrophe, as Telegram posts write it
    'Toshkent',
    'AQSH',
    'Finlandiya',
    'Xorazm, Qashqadaryo va Surxondaryo',
    "O'zbekiston (Onlayn)",
  ])('flags the Uzbek place "%s"', (place) => {
    expect(leaksInto(place, 'en')?.kind).toBe('uzbek');
  });

  it('flags Uzbek inside an otherwise English list item', () => {
    expect(leaksInto('5 kunlik bepul amaliy oromgoh', 'en')?.kind).toBe('uzbek');
    expect(leaksInto("O'ZBEKISTON RAHBARLARI (1924-yildan 2022-yilgacha)", 'en')?.kind).toBe('uzbek');
  });

  it('flags Russian and any Cyrillic', () => {
    expect(leaksInto('Конференции Модельных Организаций Объединенных Наций', 'en')?.kind).toBe('cyrillic');
    expect(leaksInto('Ташкент', 'en')?.kind).toBe('cyrillic');
  });

  it.each([
    'Gates Cambridge Scholarships',
    'KAIST Summer Research Internship',
    "Global Youth Forum '27",
    'CCP Fellowships – Strenghtening Civil Societies', // a typo is not a language leak
    'UniSat 4.0 Engineering Program',
    'Cosmo Hacks 2026',
    'Teach for Uzbekistan Fellowship 2026–2028',
    'UzCA Game Fund Investment Opportunity',
    'Contract Payment Assistance for Students',
    'Girls Education Fund',
    'Wergle Flomp Humor Poetry Contest',
    'Tom Howard/John H. Reid Fiction & Essay Contest',
    'Scientific Internships at the Institute of Science and Technology Austria (ISTA)',
    'Radboud Scholarship Programme: 26 Partial Scholarships for Master\'s in the Netherlands',
    'LPI Summer Intern Program: 10-Week Paid Internship for Undergraduates in the USA',
    'A&A Excursion to CERN 2027',
    'O\'Brien Family Foundation Scholarship', // an Irish name, not Uzbek orthography
    'Qatar Foundation Research Fellowship',
  ])('leaves the English title "%s" alone', (title) => {
    expect(leaksInto(title, 'en')).toBeNull();
  });

  it.each([
    'Sweden', 'South Korea', 'Istanbul, Turkey', 'USA (Virtual)', 'International', 'Online',
    'Uzbekistan', 'Tashkent', 'Abu Dhabi, UAE', 'Cyprus & Italy', 'Geneva, Switzerland and Online',
    'Czech Republic', 'United Arab Emirates', 'Samarkand, Uzbekistan',
  ])('leaves the English place "%s" alone', (place) => {
    expect(leaksInto(place, 'en')).toBeNull();
  });

  it('leaves English prose alone, even with an Uzbek proper name in it', () => {
    const prose =
      'The VSRP Amaliyot Dasturi is an internship program in Saudi Arabia that covers all expenses and provides a monthly stipend to selected students.';
    expect(leaksInto(prose, 'en')).toBeNull();
    expect(leaksInto('Secure a full ride to one of the world\'s top universities if your family income is under $150,000.', 'en')).toBeNull();
  });

  it('ignores URLs, emails, handles and numbers', () => {
    expect(leaksInto('https://grantlar.uz/stenford-universitetining-bakalavriat 2026', 'en')).toBeNull();
    expect(leaksInto('@yoshlar_agentligi', 'en')).toBeNull();
    expect(leaksInto('', 'en')).toBeNull();
    expect(leaksInto(null, 'en')).toBeNull();
  });

  it('says why, so the agent can judge a suspect', () => {
    const hit = leaksInto('Qizlar Biznes Marafoni', 'en');
    expect(hit?.why).toMatch(/qizlar/i);
  });
});

describe('leaksInto(text, "uz")', () => {
  it('flags Russian and English prose, not brand names', () => {
    expect(leaksInto('Программа стажировки в Финляндии', 'uz')?.kind).toBe('cyrillic');
    expect(leaksInto('Apply now for the scholarship and get a full tuition waiver', 'uz')?.kind).toBe('english');
    expect(leaksInto('Maker Camp 2026', 'uz')).toBeNull();
    expect(leaksInto("Sun'iy intellekt bo'yicha mega grant", 'uz')).toBeNull();
    expect(leaksInto('Toshkent Yozgi Maktabi', 'uz')).toBeNull();
  });
});

describe('leaksInto(text, "ru")', () => {
  it('flags Latin prose, not brand names or acronyms', () => {
    expect(leaksInto('Apply now for the scholarship and get a full tuition waiver', 'ru')?.kind).toBe('latin');
    expect(leaksInto('Sun\'iy intellekt bo\'yicha mega grant uchun ariza topshirish', 'ru')?.kind).toBe('latin');
    expect(leaksInto('Мегагрант по искусственному интеллекту', 'ru')).toBeNull();
    expect(leaksInto('Maker Camp 2026', 'ru')).toBeNull();
    expect(leaksInto('Программа IOI 2026 для волонтёров', 'ru')).toBeNull();
  });
});
