/**
 * GET /api/cron/cleanup
 *
 * Deletes every event whose deadline has passed, active or not.
 * Runs daily at 03:00 UTC via Vercel cron, as the backstop: the 10-minute enrich
 * run (cron-job.org) sweeps the same way, and the optional per-minute pg_cron job
 * in supabase/migrations/20261102120000_expire_events_every_minute.sql (git
 * ignores that folder) does it at the exact moment once it is installed.
 * The delete itself is src/pipeline/expire-events.ts.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { deleteExpiredEvents } from '@/pipeline/expire-events';

// Vercel Hobby max timeout (single DELETE query — runs in well under a second).
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

export async function GET(request: Request) {
  const CRON_SECRET = process.env.CRON_SECRET;
  if (!CRON_SECRET) {
    return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 500 });
  }

  const { searchParams } = new URL(request.url);
  const isVercelCron    = request.headers.get('authorization') === `Bearer ${CRON_SECRET}`;
  const isManualTrigger = searchParams.get('secret') === CRON_SECRET;

  if (!isVercelCron && !isManualTrigger) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const deleted = await deleteExpiredEvents(db());
    console.log(`[Cleanup] Deleted ${deleted.length} expired events`);
    return NextResponse.json({ ok: true, deleted: deleted.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Cleanup] Failed:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
