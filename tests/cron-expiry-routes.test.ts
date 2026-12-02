/**
 * Wiring: the 10-minute enrich run sweeps expired listings before it reads its queue and never lets a failed
 * sweep stop enrichment; the daily cleanup reports what it deleted and answers 500 on a database error.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  calls: [] as string[],
  deleteResult: { data: [] as Array<{ id: string; title: string }> | null, error: null as { message: string } | null },
}));

// A supabase client whose every query method returns the same awaitable chain. Awaiting a chain that went
// through delete() yields state.deleteResult; any other chain yields an empty result.
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from(table: string) {
      state.calls.push(`from:${table}`);
      let deleting = false;
      const chain: unknown = new Proxy(function () {}, {
        get(_target, prop) {
          if (prop === 'then') {
            return (resolve: (value: unknown) => void) => resolve(deleting ? state.deleteResult : { data: [], error: null });
          }
          return () => {
            state.calls.push(String(prop));
            if (prop === 'delete') deleting = true;
            return chain;
          };
        },
      });
      return chain;
    },
  }),
}));
vi.mock('@/pipeline/enrich', () => ({ enrichEvent: vi.fn() }));

import { GET as enrich } from '../src/app/api/cron/enrich/route';
import { GET as cleanup } from '../src/app/api/cron/cleanup/route';

const call = (path: string) => new Request(`http://localhost/api/cron/${path}?secret=s3cret`);

beforeEach(() => {
  state.calls = [];
  state.deleteResult = { data: [], error: null };
  process.env.CRON_SECRET = 's3cret';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://db.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('/api/cron/enrich', () => {
  it('deletes expired listings before it reads its queue, and says how many', async () => {
    state.deleteResult = { data: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], error: null };

    const res = await enrich(call('enrich'));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, expired: 2 });
    expect(state.calls).toContain('delete');
    expect(state.calls.indexOf('delete')).toBeLessThan(state.calls.indexOf('or')); // the queue query is the one with or()
  });

  it('keeps enriching when the sweep fails', async () => {
    state.deleteResult = { data: null, error: { message: 'database is down' } };

    const res = await enrich(call('enrich'));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, expired: 0 });
  });

  it('still refuses a caller without the secret', async () => {
    const res = await enrich(new Request('http://localhost/api/cron/enrich'));
    expect(res.status).toBe(401);
    expect(state.calls).not.toContain('delete');
  });
});

describe('/api/cron/cleanup', () => {
  it('reports how many expired listings it deleted', async () => {
    state.deleteResult = { data: [{ id: 'a', title: 'A' }], error: null };

    const res = await cleanup(call('cleanup'));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, deleted: 1 });
  });

  it('answers 500 with the database error', async () => {
    state.deleteResult = { data: null, error: { message: 'database is down' } };

    const res = await cleanup(call('cleanup'));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'database is down' });
  });
});
