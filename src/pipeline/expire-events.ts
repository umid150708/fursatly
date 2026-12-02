/**
 * Delete every event whose deadline has passed, live or not.
 *
 * The exact-time delete is a per-minute pg_cron job whose SQL lives in supabase/migrations (git ignores
 * that folder). It has to be pasted into the Supabase SQL editor by hand, and it was not: on 2026-12-02 a
 * listing was still in the table seven hours after its deadline. So the 10-minute enrich run and the daily
 * cleanup both call this, and every page already hides an expired listing at its deadline (src/lib/dates.ts).
 * With the pg_cron job installed this finds nothing to do.
 *
 * deadline is a zone-less UTC timestamp, so it compares correctly with the ISO "now". Deleting an event
 * cascades to saved_opportunities and reminders_sent.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export async function deleteExpiredEvents(
  supabase: SupabaseClient,
  now: Date = new Date(),
): Promise<Array<{ id: string; title: string }>> {
  const { data, error } = await supabase
    .from('events')
    .delete()
    .not('deadline', 'is', null)
    .lte('deadline', now.toISOString())
    .select('id, title');

  if (error) throw new Error(error.message);
  return data ?? [];
}
