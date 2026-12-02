/**
 * The enrich-backfill cron's queue: new listings whose research came out thin and that have
 * not had their second pass yet.
 *
 * It used to pick the three newest "thin" active listings every day, with no memory. The
 * research prompt returns two tips by design, so "fewer than three tips" held for 51 of the
 * 60 newest listings and the same three were re-run every morning. Each re-run replaced the
 * listing's whole research_data, which undid anything corrected by hand the day before.
 *
 * Now a listing gets one deep pass, within BACKFILL_WINDOW_HOURS of being created, and is then
 * left alone: enrichEvent stamps research_data.deepPassAt, and anything older than the window
 * is never picked, so listings that already existed when this shipped are not swept.
 */

export const BACKFILL_WINDOW_HOURS = 48;

const HOUR_MS = 3_600_000;

interface Candidate {
  created_at: string;
  research_data: any;
}

/** Fewer than three tips, requirements or key details. The rule the cron has always used. */
export function isThin(rd: any): boolean {
  return (rd?.competitionTips?.length ?? 0) < 3
      || (rd?.eligibilityCriteria?.length ?? 0) < 3
      || (rd?.keyDetails?.length ?? 0) < 3;
}

/**
 * The rows to re-enrich now: thin, created within the window, no deep pass yet. Rows come
 * newest first (as the cron queries them) and keep that order.
 */
export function pickForBackfill<T extends Candidate>(rows: T[], now: Date, limit: number): T[] {
  const oldest = now.getTime() - BACKFILL_WINDOW_HOURS * HOUR_MS;
  return rows
    .filter((r) => {
      const created = Date.parse(r.created_at);
      return Number.isFinite(created) && created >= oldest && !r.research_data?.deepPassAt && isThin(r.research_data);
    })
    .slice(0, limit);
}

/**
 * The deepPassAt to store with a freshly enriched listing: now for a deep pass, otherwise
 * whatever it already had, so an ordinary re-run (the translation backfill) keeps the mark.
 */
export function deepPassMark(
  existing: { deepPassAt?: string } | null | undefined,
  deepPass: boolean,
  now: Date,
): string | undefined {
  return deepPass ? now.toISOString() : existing?.deepPassAt;
}
