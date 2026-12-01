/**
 * Fursatly — the daily language audit (see docs/agent-runbook.md, "Language leaks").
 *
 * Pure: rows and HTML go in, findings come out. scripts/watchdog.mjs does the fetching.
 * Every finding is a SUSPECT with a reason — src/pipeline/language.mjs is a detector, not a
 * judge. The agent reads each one and either fixes it (scripts/fix-listing.mjs) or accepts it
 * (`watchdog.mjs --accept-language`) when it is a proper name that must stay as written.
 */

import * as cheerio from 'cheerio';
import { leaksInto } from '../../src/pipeline/language.mjs';
import { placeholderMarker } from '../../src/pipeline/quality.mjs';

/** research_data keys that hold ids, links, flags or another locale — not English prose. */
const NOT_PROSE = new Set([
  'translations', 'slug', 'officialWebsite', 'url', 'link', 'linkStatus', 'linkResolvedFrom', 'linkCheckedAt',
  'lastEnrichedAt', 'researchEnrichedAt', 'postedToTelegramAt', 'funding_type', 'type', 'channel', 'rejected',
  'duplicate_of', 'applyLabel',
]);

const clip = (s, n = 110) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The key under which the agent's "this is fine" verdict is remembered. */
export const acceptKey = (where, text) => `${where}|${clip(String(text).replace(/\s+/g, ' ').trim(), 120)}`;

/** Every string of `value`, as [path, text]. Arrays index as `keyDetails[0]`. */
function strings(value, path = '', skip = NOT_PROSE) {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`, skip));
  if (value && typeof value === 'object') {
    return Object.entries(value)
      .filter(([k]) => !skip.has(k))
      .flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k, skip));
  }
  return [];
}

/** What English mode shows of one listing: [path, text] for the base fields. */
export function listingTexts(row) {
  return [['title', row.title], ['location', row.location], ...strings(row.research_data ?? {})]
    .filter(([, text]) => typeof text === 'string' && text.trim());
}

/**
 * Suspect texts across the live table.
 *  - base fields (shown in English mode) must be English;
 *  - the uz and ru translations must exist and be in their own language;
 *  - placeholder filler is reported apart, as kind "placeholder".
 *
 * @param {Array<{ id: string, title: string, location?: string, research_data?: object }>} rows
 * @param {Set<string>} [accepted] acceptKey() values the agent has judged fine
 */
export function auditListings(rows, accepted = new Set()) {
  const found = [];
  const add = (row, field, text, kind, why) => {
    if (accepted.has(acceptKey(row.id, text))) return;
    found.push({ id: row.id, title: clip(row.title ?? '', 70), field, text: clip(text), kind, why });
  };

  for (const row of rows) {
    for (const [field, text] of listingTexts(row)) {
      const leak = leaksInto(text, 'en');
      if (leak) add(row, field, text, leak.kind, leak.why);
      const marker = placeholderMarker(text);
      if (marker) add(row, field, text, 'placeholder', `"${marker}"`);
    }
    for (const locale of ['uz', 'ru']) {
      const translation = row.research_data?.translations?.[locale];
      if (!translation) {
        add(row, `translations.${locale}`, '(none)', 'missing', `no ${locale} translation`);
        continue;
      }
      for (const [field, text] of strings(translation, '', new Set())) {
        const leak = leaksInto(text, locale);
        if (leak) add(row, `translations.${locale}.${field}`, text, leak.kind, leak.why);
      }
    }
  }
  return found;
}

/**
 * Suspect texts in one server-rendered page — what a visitor sees in English mode (a
 * guest's default): <title>, the meta descriptions, and every visible text node.
 * @param {string} html
 * @param {string} url
 */
export function auditHtml(html, url, accepted = new Set()) {
  const $ = cheerio.load(html);
  const found = [];
  const seen = new Set();
  const check = (where, text) => {
    const t = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (t.length < 3 || seen.has(t) || accepted.has(acceptKey(url, t))) return;
    seen.add(t);
    const leak = leaksInto(t, 'en');
    if (leak) found.push({ url, where, text: clip(t), kind: leak.kind, why: leak.why });
    const marker = placeholderMarker(t);
    if (marker) found.push({ url, where, text: clip(t), kind: 'placeholder', why: `"${marker}"` });
  };

  check('<title>', $('title').first().text());
  for (const sel of ['meta[name="description"]', 'meta[property="og:title"]', 'meta[property="og:description"]']) {
    check(sel, $(sel).attr('content'));
  }
  $('script, style, noscript, svg, template').remove();
  $('body *').each((_, el) => {
    for (const node of el.children ?? []) if (node.type === 'text') check('text', node.data);
  });
  return found;
}

/**
 * A few live listings for the agent to read as a visitor would — the rest of "problems like
 * this" (an off-topic video, a wrong language label, filler) that no regex finds. A different
 * slice each day, so every listing gets read within a few weeks.
 * @param {Array<object>} rows
 * @param {number} dayIndex whole days since the epoch
 */
export function readThrough(rows, dayIndex, count = 5) {
  const sorted = [...rows].sort((a, b) => a.id.localeCompare(b.id));
  if (!sorted.length) return [];
  const start = (dayIndex * count) % sorted.length;
  return Array.from({ length: Math.min(count, sorted.length) }, (_, i) => sorted[(start + i) % sorted.length]).map((e) => {
    const rd = e.research_data ?? {};
    const prose = (v) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? x : x?.text ?? '')).filter(Boolean);
    return {
      id: e.id,
      title: e.title,
      location: e.location,
      language: e.language,
      ages: `${e.age_min ?? '?'}–${e.age_max ?? '?'}`,
      overview: clip(String(rd.extendedDescription ?? ''), 220),
      keyDetails: prose(rd.keyDetails).slice(0, 3).map((s) => clip(s, 100)),
      eligibility: prose(rd.eligibilityCriteria).slice(0, 2).map((s) => clip(s, 100)),
      videos: (rd.preparationResources ?? []).filter((r) => r?.type === 'video').map((r) => clip(String(r.title ?? ''), 80)),
    };
  });
}
