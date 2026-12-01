/**
 * Shared shape for the homepage events list.
 *
 * The full `research_data` blob is ~800 KB across the list but the homepage
 * only reads three leaves of it (funding_type + uz/ru card titles). This
 * select pulls exactly those via PostgREST JSON paths — ~92% less wire — and
 * `mapEventListRow` folds them back into the `research_data` shape the
 * components already expect, so no component changes are needed.
 *
 * Used by BOTH the server page (ISR seed) and the client re-fetch, so the two
 * paths can never drift apart.
 */

export const EVENT_LIST_SELECT =
  'id,title,description,location,deadline,language,age_min,age_max,source,created_at,' +
  'slug:research_data->>slug,' +
  'funding_type:research_data->>funding_type,' +
  'uz_title:research_data->translations->uz->>title,' +
  'ru_title:research_data->translations->ru->>title';

/** Rebuild the nested research_data shape from the flat aliased columns. */
export function mapEventListRow(row: any): any {
  const { slug, funding_type, uz_title, ru_title, ...rest } = row ?? {};
  return {
    ...rest,
    slug: slug ?? null, // top-level for eventSlug()
    research_data: {
      slug: slug ?? null,
      funding_type: funding_type ?? null,
      translations: {
        ...(uz_title ? { uz: { title: uz_title } } : {}),
        ...(ru_title ? { ru: { title: ru_title } } : {}),
      },
    },
  };
}

/**
 * Uzbek places, in the Uzbek spelling AND the English one. Listings are written in English
 * now (src/pipeline/english-fields.mjs), so "Andijan", "Navoi" and "Kashkadarya" must land
 * in the same bucket "Andijon", "Navoiy" and "Qashqadaryo" always did.
 */
const UZ_RE =
  /o['`´‘’ʻ]?zbek|uzbek|toshkent|tashkent|samarq|samarkand|buxor|bukhara|xorazm|khorezm|qashqa|kashkadar|surxon|surkhandar|farg'?ona|fergana|andijon|andijan|namangan|navoi|jizzax|jizzakh|sirdaryo|syrdar|nukus|qoraqal|karakalpak|urganch|urgench|xiva|khiva|termiz|termez|qo'?qon|kokand|marg'?ilon|margilan|guliston|gulistan/;
const ONLINE_RE = /online|onlayn|remote|masofa|virtual/;

export type LocBucket = 'uz' | 'online' | 'abroad';

/**
 * Classify an event's free-text location into a coarse region bucket so the
 * location filter actually matches the data (the DB has ~40 messy values like
 * "International", "O'zbekiston", "USA (Online)"). Returns null for blank/unknown
 * locations so they only surface under "All".
 */
export function locationBucket(loc?: string | null): LocBucket | null {
  const s = (loc || '').trim().toLowerCase();
  if (!s) return null;
  if (UZ_RE.test(s)) return 'uz'; // local (incl. "O'zbekiston (Onlayn)")
  if (ONLINE_RE.test(s)) return 'online';
  return 'abroad'; // International, USA, Germany, …
}
