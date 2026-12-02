/**
 * Fursatly — keep a new listing's title and location in English, in ONE place.
 *
 * English mode shows `events.title` and `events.location` exactly as stored, and enrichment
 * only ever translates FROM them. So whatever extraction writes is what English readers see.
 * The extraction prompt now asks for English (LISTING_LANGUAGE_RULES), but the model has
 * ignored explicit rules here before — it labelled CERN and KAIST "Uzbek" — so a prompt
 * alone is not a fix. This is the check behind it: if a title or location still reads as
 * Uzbek or Russian, ask once more, and only ever take an answer that reads as English.
 *
 * Shared by the serverless extractor and scripts/bulk-scrape.mjs. Pure apart from the
 * injected `askJson`, no framework imports.
 */

import { leaksInto } from './language.mjs';
import { englishFieldsPrompt } from './prompts.mjs';

const isEnglish = (value) => !leaksInto(value, 'en');
const usable = (value) => typeof value === 'string' && value.trim() !== '' && isEnglish(value);

/**
 * @param {{ title: string, location?: string | null }} fields as the model extracted them
 * @param {(prompt: string) => Promise<{ title?: string, location?: string } | null>} askJson
 *   one model call whose reply is already parsed (callLLM + parseJSON, or callGroq + parseJSON)
 * @returns {Promise<{ title: string, location: string | null | undefined, changed: boolean }>}
 */
export async function ensureEnglishFields({ title, location }, askJson) {
  if (isEnglish(title) && isEnglish(location)) return { title, location, changed: false };

  let reply = null;
  try {
    reply = await askJson(englishFieldsPrompt({ title, location }));
  } catch {
    // No answer is not a reason to lose a good listing: keep it as it is. The daily audit
    // (scripts/lib/language-audit.mjs) reports it and the agent fixes it.
  }

  // A field that already read as English is never touched, whatever the model replies.
  const pick = (original, candidate) => (isEnglish(original) || !usable(candidate) ? original : candidate.trim());
  const next = { title: pick(title, reply?.title), location: pick(location, reply?.location) };
  return { ...next, changed: next.title !== title || next.location !== location };
}
