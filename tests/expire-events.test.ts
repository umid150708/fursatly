/**
 * A listing is deleted once its deadline has passed. The per-minute pg_cron job that does it at the exact
 * moment is optional (its SQL is kept outside git and was never installed: on 2026-12-02 a listing was still
 * in the table seven hours after its deadline), so the 10-minute enrich run and the daily cleanup both do it.
 */
import { describe, it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { deleteExpiredEvents } from '../src/pipeline/expire-events';

const NOW = new Date('2026-12-02T11:30:00.000Z');

/** A real supabase client whose network is a stub, so the request it builds can be inspected. */
function clientThatAnswers(status: number, body: unknown) {
  const seen: Array<{ method: string; url: URL }> = [];
  const stub = async (input: unknown, init?: { method?: string }) => {
    seen.push({ method: init?.method ?? 'GET', url: new URL(String(input)) });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient('http://db.test', 'anon', { global: { fetch: stub as typeof fetch } });
  return { seen, client };
}

describe('deleteExpiredEvents', () => {
  it('deletes every event whose deadline is at or before now, live or not, and returns what it removed', async () => {
    const { seen, client } = clientThatAnswers(200, [{ id: 'a', title: 'Old A' }, { id: 'b', title: 'Old B' }]);

    const deleted = await deleteExpiredEvents(client, NOW);

    expect(deleted).toEqual([{ id: 'a', title: 'Old A' }, { id: 'b', title: 'Old B' }]);
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe('DELETE');
    expect(seen[0].url.pathname).toBe('/rest/v1/events');
    expect(seen[0].url.searchParams.getAll('deadline')).toEqual(['not.is.null', 'lte.2026-12-02T11:30:00.000Z']);
    expect(seen[0].url.searchParams.get('select')).toBe('id,title');
    expect(seen[0].url.searchParams.has('is_active')).toBe(false);
  });

  it('returns an empty list when nothing has expired', async () => {
    const { client } = clientThatAnswers(200, []);
    await expect(deleteExpiredEvents(client, NOW)).resolves.toEqual([]);
  });

  it('throws the database error so the caller can report it', async () => {
    const { client } = clientThatAnswers(500, { message: 'database is down' });
    await expect(deleteExpiredEvents(client, NOW)).rejects.toThrow('database is down');
  });
});
