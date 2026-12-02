/**
 * Fursatly — is this text in the language the page is showing? In ONE place.
 *
 * The site shows a listing's base fields (title, location, overview, key
 * details…) in English mode, and its Uzbek and Russian translations in the other
 * two. Nothing used to check that a base field really was English, so Uzbek titles
 * and place names ("Ko'mak loyihasi", "Toshkent", "AQSH") went out under the English
 * interface. The daily audit (scripts/lib/language-audit.mjs) and the ingestion
 * guard (english-fields.mjs) both ask this module.
 *
 * It is not a general language identifier. It knows three languages — English,
 * Uzbek in Latin script, and Cyrillic (Russian) — and is tuned for short listing
 * text. It reports SUSPECTS with a reason; a person or the agent judges. Pure
 * functions, no imports — identical under Next's bundler and bare `node`.
 */

/** Uzbek writes its apostrophe six ways (o', oʻ, o‘, o’, o`, o´); read them all as '. */
const APOSTROPHES = /[ʻʼ‘’`´]/g;

/**
 * Uzbek (Latin) words that are not English words. Whole-token matches, lower case,
 * apostrophes already folded. "va" ("and") is too short to trust alone, so it counts
 * for one point instead of two (see WEAK).
 */
const UZ_WORDS = new Set((
  'bilan uchun yoki lekin ammo hamda boyicha bo\'yicha haqida orqali barcha ushbu quyidagi yuqoridagi ' +
  'emas yo\'q kerak mumkin zarur qilish qilib qiladi bo\'lgan bo\'lib bo\'ladi bo\'lish boshlanadi tugaydi ' +
  'topshirish topshirayotgan qatnashish o\'tkaziladi o\'tkazilmoqda tashkil etiladi beriladi qoplanadi qoplanadigan ' +
  'kunlik kuni haftalik yillik yil yilda yildan yilgacha yilgi oyda hafta bepul onlayn yoshlar yosh qizlar ayollar ' +
  'ishlari ishlar biznes marafon marafoni ko\'mak yordam bakalavriat sun\'iy intellekt ma\'lumot e\'lon batafsil ' +
  'havola sahifa to\'liq qisman kontrakt daromadi oilaviy oziq ovqat viloyat viloyati tumani yozgi qishki ' +
  'yanvar fevral aprel iyun iyul avgust sentabr sentyabr oktabr oktyabr noyabr dekabr ' +
  // places the ICU country names do not cover: the usual abbreviation, regions and cities
  'aqsh angliya o\'zbekiston toshkent samarqand buxoro xorazm qashqadaryo surxondaryo farg\'ona andijon navoiy jizzax ' +
  'sirdaryo qoraqalpog\'iston urganch xiva termiz qarshi guliston qo\'qon marg\'ilon'
).split(/\s+/));

/** Prefixes of Uzbek words with many forms (dasturi, dasturlari, dasturga…). */
const UZ_STEMS = (
  'konferensiya universitet stipendiya olimpiada amaliyot amaliy bakalavr magistr bitiruv bitirivchi talaba ' +
  'o\'quvchi o\'qituvchi xalqaro tadqiqot tashkilot moliyaviy xarajat imkoniyat dastur loyiha musobaqa tanlov ' +
  'ko\'ngilli rahbar agentlik jamg\'arma matematika fizika kimyo biologiya informatika iqtidor mutaxassis mukofot ' +
  'ishtirok ro\'yxat muddat davlat vazirlik hamkorlik ta\'lim oromgoh'
).split(/\s+/);

/** Endings that mark a long token as Uzbek: "-lari", "-ligida", "-gacha"… */
const UZ_ENDING = /(?:lari|larga|larni|larda|lardan|ligi|ligida|dagi|gacha)$/;

/** Words that only English uses; evidence that a line is English prose. */
const EN_WORDS = new Set((
  'the of and for in to with an on at by from is are be will your you our this that as or it its their who ' +
  'have has can must should all not if than into per each any may also which about during after before between ' +
  'through under over more most only such these those they we he she his her was were been being do does did but ' +
  'so what when where how one two new get apply'
).split(/\s+/));

/** Uzbek q is never followed by u in a native word; English q nearly always is. */
const Q_NAMES = /^(?:qatar|qatari|qantas|qing|qin|qingdao|qwerty|qlik)/;

const tokensOf = (s) => (s.match(/[\p{L}']+/gu) ?? []).map((t) => t.replace(/^'+|'+$/g, '')).filter(Boolean);

/**
 * Uzbek place names the ICU data in this runtime knows ("Finlandiya", "Shveytsariya",
 * "Yaponiya"…), minus any word English also uses. ICU ships with Node, so no hand list
 * of countries to keep in step.
 */
function uzbekPlaceWords() {
  try {
    const uz = new Intl.DisplayNames(['uz'], { type: 'region' });
    const en = new Intl.DisplayNames(['en'], { type: 'region' });
    const fold = (s) => s.replace(APOSTROPHES, "'").toLowerCase();
    const uzbek = new Set();
    const english = new Set();
    for (let a = 65; a <= 90; a += 1) {
      for (let b = 65; b <= 90; b += 1) {
        const code = String.fromCharCode(a, b);
        let u;
        let e;
        try { u = uz.of(code); e = en.of(code); } catch { continue; }
        if (!u || !e || u === code || e === code) continue; // unassigned codes echo themselves
        tokensOf(fold(e)).forEach((t) => english.add(t));
        tokensOf(fold(u)).forEach((t) => uzbek.add(t));
      }
    }
    return [...uzbek].filter((t) => t.length >= 5 && !english.has(t) && !EN_WORDS.has(t));
  } catch {
    return [];
  }
}
const UZ_PLACES = new Set(uzbekPlaceWords());

/** Read a text once: how many Uzbek / English signals, and how much Cyrillic. */
function scan(text) {
  const cleaned = String(text ?? '')
    .replace(APOSTROPHES, "'")
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ') // links are not prose
    .replace(/\S+@\S+\.\S+/g, ' ')
    .replace(/[@#]\w+/g, ' ')
    .replace(/\d+/g, ' ');

  const letters = (cleaned.match(/\p{L}/gu) ?? []).length;
  const cyrillic = (cleaned.match(/[Ѐ-ӿ]/g) ?? []).length;
  const tokens = tokensOf(cleaned).filter((t) => t.length >= 2);

  let points = 0;
  let uzTokens = 0;
  let enHits = 0;
  const uzWords = [];
  for (const raw of tokens) {
    const t = raw.toLowerCase();
    if (EN_WORDS.has(t)) { enHits += 1; continue; }
    const strong =
      UZ_WORDS.has(t) ||
      UZ_PLACES.has(t) ||
      UZ_STEMS.some((s) => t.startsWith(s)) ||
      (t.length >= 7 && UZ_ENDING.test(t));
    // One-point signals: Uzbek spelling (o'/g' before a lower-case letter — "O'Brien" is Irish),
    // a q with no u after it, and the bare conjunction "va".
    const weak =
      t === 'va' ||
      /[oOgG]'[a-z]/.test(raw) ||
      (/q(?!u)/.test(t) && !t.endsWith('q') && !Q_NAMES.test(t));
    if (strong || weak) {
      points += strong ? 2 : 1;
      uzTokens += 1;
      if (uzWords.length < 5 && !uzWords.includes(t)) uzWords.push(t);
    }
  }
  return { letters, cyrillic, tokens: tokens.length, points, uzTokens, enHits, uzWords };
}

/**
 * Does `text` read as the wrong language for a page shown in `locale`?
 *
 * - "en": Cyrillic anywhere that matters, or Uzbek words making up a real share of the
 *   text. Uzbek proper names inside English prose ("The VSRP Amaliyot Dasturi is an
 *   internship…") stay below the share and pass.
 * - "uz": Cyrillic, or English prose (several English words, no Uzbek ones). Short brand
 *   names ("Maker Camp 2026") are never English prose.
 * - "ru": Latin prose (English or Uzbek) where Russian was expected; acronyms and
 *   brand names inside Russian text pass.
 *
 * @param {unknown} text
 * @param {'en' | 'uz' | 'ru'} locale
 * @returns {null | { kind: 'uzbek' | 'cyrillic' | 'english' | 'latin', why: string }}
 */
export function leaksInto(text, locale) {
  const s = scan(text);
  if (s.letters === 0) return null;
  const cyrillicShare = s.cyrillic / s.letters;
  const cyrillicLeak =
    cyrillicShare >= 0.2 || (s.letters < 30 && s.cyrillic >= 3)
      ? { kind: 'cyrillic', why: `Cyrillic letters (${Math.round(cyrillicShare * 100)}%)` }
      : null;

  if (locale === 'en') {
    if (cyrillicLeak) return cyrillicLeak;
    const uzbek = s.points >= 2 && (s.uzTokens / Math.max(s.tokens, 1) >= 0.25 || s.enHits === 0);
    return uzbek ? { kind: 'uzbek', why: `Uzbek words: ${s.uzWords.join(', ')}` } : null;
  }
  if (locale === 'uz') {
    if (cyrillicLeak) return cyrillicLeak;
    const english = s.tokens >= 4 && s.enHits >= 2 && s.points === 0;
    return english ? { kind: 'english', why: 'English prose in Uzbek text' } : null;
  }
  if (locale === 'ru') {
    const latinShare = (s.letters - s.cyrillic) / s.letters;
    const latin = latinShare >= 0.7 && s.tokens >= 4 && (s.enHits >= 2 || s.points >= 2);
    return latin ? { kind: 'latin', why: 'Latin-script prose in Russian text' } : null;
  }
  return null;
}
