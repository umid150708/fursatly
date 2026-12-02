/**
 * Fursatly — the rules of scripts/fix-listing.mjs, pure so they can be tested.
 *
 * A patch is a JSON object whose keys are either a column (title, location, language) or
 * "research.<path>": a value inside research_data, where dots walk into objects and array
 * positions and an array given as a value replaces the old one whole.
 *
 *   { "title": "Girls' Business Marathon",
 *     "research.keyDetails": ["5 days of free hands-on training"],
 *     "research.translations.uz.title": "Qizlar Biznes Marafoni" }
 *
 * What it will not touch: the slug (every link and Telegram post points at it), and the
 * markers take-down.mjs owns. is_active is not patchable at all.
 */

const COLUMNS = new Set(['title', 'location', 'language']);
const OFF_LIMITS = /^(slug|rejected|rejectedAt|duplicate_of)(\.|$)/;

/**
 * @param {{ title?: string, location?: string, language?: string, research_data?: object | null }} row
 * @param {Record<string, unknown>} patch
 * @returns {{ columns: Record<string, string>, research_data: object | undefined,
 *             diff: Array<{ field: string, before: unknown, after: unknown }> }}
 */
export function applyPatch(row, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('The patch must be a JSON object');

  const columns = {};
  const research = structuredClone(row.research_data ?? {});
  const diff = [];
  let touchedResearch = false;

  for (const [key, value] of Object.entries(patch)) {
    if (COLUMNS.has(key)) {
      if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} must be a non-empty string`);
      columns[key] = value.trim();
      diff.push({ field: key, before: row[key], after: columns[key] });
    } else if (key.startsWith('research.')) {
      const path = key.slice('research.'.length);
      if (!path || OFF_LIMITS.test(path)) throw new Error(`${key} is off limits (take-down.mjs owns the take-down markers; the slug never changes)`);
      const steps = path.split('.');
      let node = research;
      for (const step of steps.slice(0, -1)) node = node[step] ??= {};
      const last = steps[steps.length - 1];
      diff.push({ field: key, before: node[last], after: value });
      node[last] = value;
      touchedResearch = true;
    } else {
      throw new Error(`Unknown key "${key}": use title, location, language or research.<path>`);
    }
  }
  return { columns, research_data: touchedResearch ? research : undefined, diff };
}
