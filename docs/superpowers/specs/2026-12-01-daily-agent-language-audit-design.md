# Daily agent: language and quality audit

**Date:** 2026-12-01 · **Status:** built; the daily run lives in a Claude session on Umid's Mac

## Why
Umid met Uzbek text on fursatly.uz while the site was in English. The live table confirmed it, on the home page and on event pages:
- 7 listings with an Uzbek or mixed title ("Ko'mak loyihasi", "Qizlar Biznes Marafoni", "Rahimov matematika olimpiadasi"…).
- 8 with an Uzbek place name ("O'zbekiston", "Toshkent", "AQSH", "Finlandiya", "Xorazm, Qashqadaryo va Surxondaryo"), plus an Uzbek key detail and four Uzbek video titles, one of them off-topic.
- Four international programmes (CERN, KAIST, UNESCO, ICYF) labelled "Uzbek" as their language, and Microsoft Imagine Cup's whole Uzbek translation in English.

**Cause.** English mode shows `events.title` and `events.location` as stored, and enrichment only translates *from* them. Extraction never said they must be English (`title: use original if present`, no rule for `location`), in two copies of the prompt. Nothing checked the result. Some old rows were hand-edited to English at some point (their Uzbek slugs and `translations.uz.title` still carry the original); nothing in the code does that.

**Nobody was watching.** The `fursatly-daily-agent` scheduled task (2026-09-30) is gone from the scheduler, and `~/.fursatly-watchdog` was not written after that date. Its watchdog also checked only status codes, never language.

## What was built
1. `src/pipeline/language.mjs` — `leaksInto(text, locale)`: is this English / Uzbek (Latin) / Cyrillic text wrong for the page's language? Word list, word stems and Uzbek spelling, plus Uzbek country names read from the runtime's own ICU data. A share threshold keeps English prose that quotes one Uzbek name from being flagged.
2. `scripts/lib/language-audit.mjs` + `scripts/watchdog.mjs` — the report gains `language` (every string of every live listing, in all three locales, and the server-rendered text, `<title>` and meta of `/`, `/auth`, the 404 page, the newest event pages and the leaking ones), `placeholders`, and `readThrough` (five live listings a day for the agent to judge). `--accept-language` remembers "this proper name is fine".
3. Root cause: `LISTING_LANGUAGE_RULES` in both extraction prompts, "write every field in English" in the research prompt, and `ensureEnglishFields` — if a title or location still reads as Uzbek or Russian, ask once more and accept only an answer that reads as English. A failing model never loses a listing.
4. `scripts/fix-listing.mjs` — reversible data fixes (backup + `--restore`, dry run, slug and take-down markers off limits).
5. `locationBucket` moved to `src/lib/event-list.ts` and given the English spellings of Uzbek regions, so English locations keep filtering as "Uzbekistan". `tests/translations-language.test.ts` pins the UI dictionaries to their own language.
6. The runbook: workspace in a worktree reset to `origin/main` each run (Umid's checkout is never touched), the language playbook with a policy for proper names, the read-through, the code-fix protocol.

## Evidence
- The detector over the live table (74 listings, all three locales): 32 findings, **0 false positives** — every Uzbek title and place, the key detail, the video titles, 4 filler phrases and the English-in-Uzbek translation. The UI dictionaries (≈800 strings, 3 locales) and clean pages (`/auth`, Gates Cambridge, the 404 page) produce nothing.
- Extraction prompt, old rules vs new, on 30 real raw posts from the channels the pipeline scrapes (23 valid under both): **5 of 23 came back with an Uzbek title or location before, 0 of 23 after.** The guard was not needed in that sample and is covered by unit tests only. Small sample; the daily audit is the standing check.

## Decisions
- Base fields stay English and the other locales are translations of them; the alternative (a per-locale title everywhere) is a schema change for no gain.
- The guard asks the model again rather than transliterating by rule: Uzbek-to-English needs meaning, not letters.
- Dedupe is unchanged. Re-translated English titles can differ between reposts of one Uzbek post, which weakens the title match; the link match (`linkKey`) and the model check still cover most reposts. Cross-language duplicates already in the table (Uzbek "Stenford…" next to English "Stanford…") are found by the agent when it translates a title.
- Video titles are third-party text. The agent removes off-topic or non-English entries; it does not try to translate them.

## Limits
- Pages are audited in English mode only (a guest's default, and what the server renders). Uzbek and Russian chrome is covered by the dictionary test and the translation audit, not by rendered pages.
- The programme `language` label ("Uzbek" on CERN) has no deterministic check; the read-through catches it, and the extraction prompt now says what the field means.
- The daily run is a cron job inside one Claude session: it fires only while that session is open and idle, and expires after 30 days.
