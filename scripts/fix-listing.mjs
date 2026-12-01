/**
 * Fursatly — correct one live listing's text, reversibly.
 *
 *   node scripts/fix-listing.mjs <id> '<json patch>' [--dry-run]
 *   node scripts/fix-listing.mjs --restore <backup file> [--dry-run]
 *
 * The patch format and what is off limits are in scripts/lib/listing-patch.mjs. Before any
 * write the old values go to ~/.fursatly-watchdog/backups/<time>-<id8>.json, and --restore
 * puts them back. Add --dry-run to see the change without making it.
 *
 * Used by the daily agent to fix Uzbek text in English mode (docs/agent-runbook.md,
 * "Language leaks"). Taking a listing down stays with take-down.mjs.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { loadEnv } from './lib/env.mjs';
import { applyPatch } from './lib/listing-patch.mjs';
import { leaksInto } from '../src/pipeline/language.mjs';

const BACKUPS = join(homedir(), '.fursatly-watchdog', 'backups');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const rest = args.filter((a) => a !== '--dry-run');
const fail = (msg) => { console.error(msg); process.exit(1); };

const env = loadEnv();
const base = `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/events`;
const headers = {
  apikey: env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};

const find = async (id) => {
  const res = await fetch(`${base}?select=id,title,location,language,research_data&id=eq.${encodeURIComponent(id)}`, { headers });
  const rows = res.ok ? await res.json() : [];
  return Array.isArray(rows) ? rows[0] : undefined;
};
const write = async (id, body) => {
  const res = await fetch(`${base}?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=minimal' },
    body: JSON.stringify(body),
  });
  if (!res.ok) fail(`Update failed: ${res.status} ${await res.text()}`);
};
const show = (v) => { const s = JSON.stringify(v) ?? 'undefined'; return s.length > 140 ? `${s.slice(0, 139)}…` : s; };

if (rest[0] === '--restore') {
  if (rest.length !== 2) fail('Usage: --restore <backup file>');
  const { id, before } = JSON.parse(readFileSync(rest[1], 'utf8'));
  console.log(`${dryRun ? '[dry run] ' : ''}Restoring ${id}: ${show(before.title)} @ ${show(before.location)}`);
  if (!dryRun) { await write(id, before); console.log('Done.'); }
  process.exit(0);
}

if (rest.length !== 2) fail("Usage: fix-listing.mjs <id> '<json patch>' [--dry-run]  |  --restore <backup file>");
const [id, patchText] = rest;
let patch;
try { patch = JSON.parse(patchText); } catch { fail('The patch is not valid JSON.'); }

const row = await find(id);
if (!row) fail(`No listing ${id}`);

let plan;
try { plan = applyPatch(row, patch); } catch (err) { fail(String(err.message ?? err)); }

console.log(`${dryRun ? '[dry run] ' : ''}"${row.title}" (${id})`);
for (const d of plan.diff) console.log(`  ${d.field}: ${show(d.before)} → ${show(d.after)}`);
for (const key of ['title', 'location']) {
  const leak = plan.columns[key] && leaksInto(plan.columns[key], 'en');
  if (leak) console.warn(`  ! the new ${key} still reads as ${leak.kind} (${leak.why}) — fine only if it is a proper name`);
}
if (dryRun) process.exit(0);

mkdirSync(BACKUPS, { recursive: true });
const backup = join(BACKUPS, `${new Date().toISOString().replace(/[:.]/g, '-')}-${id.slice(0, 8)}.json`);
writeFileSync(backup, JSON.stringify({
  id,
  at: new Date().toISOString(),
  before: { title: row.title, location: row.location, language: row.language, research_data: row.research_data },
  patch,
}, null, 2));

await write(id, { ...plan.columns, ...(plan.research_data ? { research_data: plan.research_data } : {}) });
console.log(`Done. Backup: ${backup}`);
