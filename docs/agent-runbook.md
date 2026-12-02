# Fursatly daily agent — runbook

The daily agent follows this every morning. It runs as a recurring job inside a Claude session on Umid's Mac (the `fursatly-daily-agent` scheduled task it replaces stopped running after 2026-09-30). Designs: `docs/superpowers/specs/2026-09-30-daily-agent-design.md` (the job) and `docs/superpowers/specs/2026-12-01-daily-agent-language-audit-design.md` (language and quality checks).

**Umid's rule:** fix everything you can yourself, silently. Message him only about what you could not fix, or what only he can do. Keep it to 1–3 short lines, at most one message per run.

## Access (all on this Mac)
- Umid's checkout: `~/Desktop/Coding projects/Fursatly`. It holds his own uncommitted work. **Never edit, checkout, reset or pull in it.** Secrets are in its `.env.local`: Supabase URL and service key, CRON_SECRET, Gemini/Groq keys, TELEGRAM_BOT_TOKEN, OWNER_TELEGRAM_CHAT_ID.
- Vercel: `~/.local/bin/vercel` (logged in; add `--scope team_9PeOgM7qhYAYDQUICbchGVIr`). Project `prj_69Jx8MDClTLVwzaMxha7UyXQVfzZ`. Token in `~/Library/Application Support/com.vercel.cli/auth.json` for the REST API. Never print it.
- GitHub: `gh` (repo umid150708/fursatly). Pushing to `main` deploys production.
- Google Search Console: `node scripts/search-console.mjs status|submit|inspect <url>` acts as the service account `fursatly-seo@fursatly-search.iam.gserviceaccount.com` through gcloud impersonation (no key file).
- Crons by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://fursatly.uz/api/cron/<scrape|enrich|health>`. Put the secret in the header, never in the URL.

## 0. Workspace
Everything runs from a worktree of `origin/main` of its own, reset on every run, so a script merged yesterday is the one that runs today and Umid's checkout is never touched:
```bash
REPO=~/Desktop/Coding\ projects/Fursatly
WT=~/.fursatly-watchdog/repo
git -C "$REPO" fetch -q origin
[ -d "$WT" ] || git -C "$REPO" worktree add --detach "$WT" origin/main
git -C "$WT" checkout -q --detach origin/main && git -C "$WT" reset -q --hard origin/main && git -C "$WT" clean -fdq
ln -sfn "$REPO/.env.local" "$WT/.env.local"; ln -sfn "$REPO/.vercel" "$WT/.vercel"
HASH=$(shasum "$WT/package-lock.json" | cut -d' ' -f1)
[ -d "$WT/node_modules" ] && [ "$(cat ~/.fursatly-watchdog/lock.sha 2>/dev/null)" = "$HASH" ] \
  || (cd "$WT" && npm ci --no-audit --no-fund && echo "$HASH" > ~/.fursatly-watchdog/lock.sha)
```
All commands below run in `$WT`.

## 1. Report
```bash
cd "$WT" && node scripts/watchdog.mjs
```
Read `issues` first, then the details. The report is also saved in `~/.fursatly-watchdog/reports/`. Besides health, pages, deployment, errors, new listings and duplicates it holds:
- `language`: text that is not in the language the page shows — `listings` (data), `pages` (what a visitor sees), `placeholders` (filler such as "not specified", "0-100 years").
- `readThrough`: five live listings, a different slice each day, to read like a visitor.

## 2. Handle each issue

**Health check failed.** Re-run `curl …/api/cron/health` once, since spikes pass. If it still fails:
- A key or model answers 404 "model not found / no longer available": the provider retired the model.
  1. List the models the key can use (Groq `GET /openai/v1/models`, Gemini `GET /v1beta/models`).
  2. Benchmark two or three candidates with the real prompts, including an 8-token answer.
  3. Switch the constant in `src/pipeline/groq.ts` / `scripts/lib/groq.mjs` or `src/pipeline/gemini.ts` via the code-fix protocol. History: llama-3.3 → qwen3.8-27b, gemini-2.5 → 3.5 → 3.6.
- "slow": benchmark the same way and switch if a model is clearly faster on every key. A single key a few hundred ms over the limit once is a spike, not an issue.
- 401/403 or "API key invalid/expired" on one key while the others work: you can't fix this. Tell Umid which key to reissue (Google AI Studio or console.groq.com).
- `env` lists something missing: if the value exists in `.env.local`, restore it with `POST /v10/projects/{id}/env?teamId=…&upsert=true` (type `sensitive`, target `production`). Then run `vercel redeploy <prod url> --target production --scope …`. Otherwise tell Umid.
- pipeline: "no new listing for Nh" or "queued for Nh":
  1. Run scrape, then enrich, by hand.
  2. Read their JSON results.
  3. Read `vercel logs --environment production --since 24h --scope …`.
  4. Find the cause and fix it via the code-fix protocol.

**Page not 200, deployment not READY, or production errors.** Read the logs, reproduce locally (`npm run dev`, port 9002), find the root cause, then use the code-fix protocol. A failed deployment: `vercel inspect <url> --logs --scope …`.

**Language leaks** (`language.*`). The site shows a listing's base fields (title, location, overview, key details…) in English mode and its `translations.uz` / `translations.ru` in the other two, so every base field must be English and each translation must be in its own language. Each finding is a *suspect* with a reason; read it before acting.
- `kind` `uzbek` / `cyrillic` in a base field, or on a page: Uzbek or Russian text reached English mode. `english` / `latin` in `translations.uz|ru`: the translation was never made. `missing`: no translation at all.
- Fix the data with `scripts/fix-listing.mjs` — dry run first, it backs up the old values to `~/.fursatly-watchdog/backups/` and `--restore` undoes it:
  ```bash
  node scripts/fix-listing.mjs <id> '{"title":"Girls Business Marathon","location":"Uzbekistan"}' --dry-run
  ```
  Keys: `title`, `location`, `language`, and `research.<path>` for anything inside `research_data` (an array is replaced whole). It never changes the slug or the take-down markers.
- Policy for names:
  - **Title:** the English name. Translate a descriptive Uzbek or Russian name; keep brand names, acronyms and proper nouns, and correct a transliterated one ("Stenford" → "Stanford"). Before overwriting, make sure `research.translations.uz.title` holds the Uzbek original (set it if it is empty or English).
  - **Location:** English; a place inside Uzbekistan ends ", Uzbekistan" (the location filter buckets on it). "AQSH" → "USA", "Toshkent" → "Tashkent, Uzbekistan".
  - **Overview, key details, tips, eligibility:** English, naming the programme by its English title. Do not quote an Uzbek or Russian name.
  - **Video or resource titles** (`preparationResources[n].title`) are third-party. Remove an entry that is off-topic or not in English by setting `research.preparationResources` without it.
  - **A proper name with no English form** (an organisation such as "Najot Ta'lim"): leave it, then `node scripts/watchdog.mjs --accept-language <id|/page/path> "<text>"`.
- After translating a title, look for a duplicate in the other language (the dedupe cannot compare a Uzbek title with an English one): `node scripts/watchdog.mjs`, then read the suspects. Same programme → take-down below.
- A *page* finding with no data behind it is code: a hard-coded string in a component, an untranslated dictionary entry, a fallback that picks the wrong language. Use the code-fix protocol and add a test.
- New listings that leak again mean the extraction guard failed (`src/pipeline/english-fields.mjs`, `LISTING_LANGUAGE_RULES` in `src/pipeline/prompts.mjs`): find out why before patching rows.

**Read-through** (`readThrough`). Read each listing as a visitor would and judge it: wrong language label (an international programme labelled "Uzbek"), an off-topic or foreign-language video, filler ("not specified", "0-100 years old"), a typo in the title, an apply link that goes nowhere. Fix with `fix-listing.mjs`. When the same kind of problem turns up on a second day, add a deterministic check for it (`src/pipeline/language.mjs`, `src/pipeline/quality.mjs` or `scripts/lib/language-audit.mjs`) with a test, so the report finds it from then on.

**New listings.** Read every one. Take it down when it is advertising rather than an opportunity:
- an admission campaign or open day of one institution
- a tuition discount called a grant ("20% grant for all applicants")
- paid courses, SAT/IELTS prep, paid mentorship or consulting
- a pay-to-attend summit, forum or trip ("travel scholarship" discounts)
- a channel or webinar promo
- a paid-placement link (utm …paid/cpc, gclid)

Keep genuine programmes even if they charge fees (LaunchX, Wolfram, Babson).
```bash
node scripts/take-down.mjs --ad <id>      # add --dry-run first if unsure
```
If an ad got through because of a gap in `src/pipeline/promo.mjs` or the prompts (`src/ai/flows/extract-event-details-flow.ts`, `src/pipeline/prompts.mjs`), close the gap with the code-fix protocol.

**Duplicates.** Sure matches: run `node scripts/dedupe-events.mjs` (dry run), then `--apply`. For each suspect pair, read both listings.
- Same listing: `node scripts/take-down.mjs --duplicate-of <keepId> <dropId>`. Keep the older one, since Telegram links point at it.
- Different: `node scripts/watchdog.mjs --not-duplicate <idA> <idB>`.

If a real duplicate slipped past, add its pattern to `src/pipeline/dedupe.mjs` with a test.

## 3. Code-fix protocol
1. Work in the workspace (§0) on a branch of its own: `git -C "$WT" switch -c agent/<topic>`. `node_modules` is already installed.
2. Find the root cause before changing anything.
3. Write a failing test in `tests/`, then fix it.
4. Check: `npx vitest run tests/`, `npx tsc --noEmit -p .`, `npx next build`. All must pass.
5. Commit with a message saying why, ending with the Co-Authored-By line. Then `git push -u origin HEAD`, `gh pr create`, and `gh pr merge --merge`.
6. Wait for the production deployment of the merge commit (GitHub deployments API, `environment=Production`) to reach `success`.
7. Re-run the health check and watchdog to confirm the fix.
8. Return the workspace to main: `git -C "$WT" checkout -q --detach origin/main`.

If the checks still fail after two honest attempts, don't merge. Tell Umid what broke and link the branch.

## 4. Finish
- `node scripts/indexnow.mjs` pushes pages changed in the last 2 days to Bing and Yandex. Weekly (Mondays), also run `node scripts/search-console.mjs status`: if the sitemap shows errors or the homepage reads anything other than indexed after mid-October 2026, find out why.
- `node scripts/watchdog.mjs --mark-reviewed`, but only after every new listing and suspect was handled.
- Append one line to `~/.fursatly-watchdog/log.md`: `YYYY-MM-DD — found … — fixed … — notified: yes/no`.
- Only if something is still wrong or needs Umid: `node scripts/notify-owner.mjs "<1–3 short lines: what's wrong, what you tried, what he must do>"`.

## Never
- Hard-delete rows, post to the Fursatly Telegram channel, or run the broadcast cron.
- Change a listing's slug, or touch Umid's own checkout.
- Force-push, merge with failing checks, or edit other repos.
- Change secrets other than restoring one that exists in `.env.local`.
- Message Umid about things you fixed.
