/**
 * What scripts/take-down.mjs was asked to do, read from its command line.
 *
 *   --ad <id>                      paid promotion / advert
 *   --expired <id>                 the programme or its call has ended, and the row has no deadline
 *                                  for the expiry job to act on
 *   --duplicate-of <keepId> <id>   same listing as <keepId>
 *   --dry-run                      anywhere in the line: print the change, write nothing
 *
 * Returns `{ id, dryRun, mark }`, where `mark` is merged into the row's research_data, or null when
 * the line is none of the forms above. The app only tests that `research_data.rejected` is present
 * (the page answers 404 and the enrich cron leaves the row alone), so its value just says why.
 *
 * @param {string[]} args process.argv without node and the script
 * @param {Date} [now]
 */
export function parseTakeDown(args, now = new Date()) {
  const dryRun = args.includes('--dry-run');
  const rest = args.filter((a) => a !== '--dry-run');
  const rejected = (reason) => ({ rejected: reason, rejectedAt: now.toISOString() });

  if (rest[0] === '--ad' && rest.length === 2) return { id: rest[1], dryRun, mark: rejected('advertisement') };
  if (rest[0] === '--expired' && rest.length === 2) return { id: rest[1], dryRun, mark: rejected('expired') };
  if (rest[0] === '--duplicate-of' && rest.length === 3) return { id: rest[2], dryRun, mark: { duplicate_of: rest[1] } };
  return null;
}
