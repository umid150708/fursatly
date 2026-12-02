/**
 * The enrich-backfill cron gives each NEW listing one second pass. Before this, "thin"
 * (fewer than three tips / requirements / key details) was true for 51 of the 60 newest
 * listings, because the research prompt itself returns two tips, so the cron re-ran the same
 * three newest listings every morning and overwrote anything corrected by hand.
 */
import { describe, it, expect } from 'vitest';
import { BACKFILL_WINDOW_HOURS, deepPassMark, isThin, pickForBackfill } from '../src/pipeline/backfill-queue';

const NOW = new Date('2026-12-02T04:57:00.000Z');
const hoursBefore = (when: Date, h: number) => new Date(when.getTime() - h * 3_600_000).toISOString();

const full = { competitionTips: ['a', 'b', 'c'], eligibilityCriteria: ['a', 'b', 'c'], keyDetails: ['a', 'b', 'c'] };
const thin = { ...full, competitionTips: ['a', 'b'] }; // what the research prompt returns by design

const row = (id: string, ageHours: number, research_data: unknown = thin, now = NOW) => ({
  id,
  created_at: hoursBefore(now, ageHours),
  research_data,
});

describe('isThin', () => {
  it('is true when any list has fewer than three entries', () => {
    expect(isThin({ ...full, competitionTips: ['a', 'b'] })).toBe(true);
    expect(isThin({ ...full, eligibilityCriteria: [] })).toBe(true);
    expect(isThin({ ...full, keyDetails: ['a'] })).toBe(true);
  });

  it('is false when all three lists have three or more', () => {
    expect(isThin(full)).toBe(false);
    expect(isThin({ competitionTips: ['a', 'b', 'c', 'd'], eligibilityCriteria: ['a', 'b', 'c'], keyDetails: ['a', 'b', 'c'] })).toBe(false);
  });

  it('treats missing research as thin', () => {
    expect(isThin(null)).toBe(true);
    expect(isThin({})).toBe(true);
  });
});

describe('pickForBackfill', () => {
  it('picks fresh thin listings that had no second pass, in the order given, up to the limit', () => {
    const rows = [row('new1', 8), row('new2', 9), row('new3', 10), row('new4', 11)];
    expect(pickForBackfill(rows, NOW, 3).map((r) => r.id)).toEqual(['new1', 'new2', 'new3']);
  });

  it('skips a listing that already had its second pass', () => {
    const done = row('done', 8, { ...thin, deepPassAt: '2026-12-02T04:57:58.000Z' });
    expect(pickForBackfill([done, row('next', 9)], NOW, 3).map((r) => r.id)).toEqual(['next']);
  });

  it('skips listings whose research is not thin', () => {
    expect(pickForBackfill([row('rich', 8, full)], NOW, 3)).toEqual([]);
  });

  it('never sweeps old listings, however thin they are', () => {
    const old = Array.from({ length: 53 }, (_, i) => row(`old${i}`, BACKFILL_WINDOW_HOURS + 24 + i));
    expect(pickForBackfill(old, NOW, 3)).toEqual([]);
  });

  it('keeps a listing eligible up to the window and drops it just after', () => {
    expect(pickForBackfill([row('inside', BACKFILL_WINDOW_HOURS - 0.1)], NOW, 3)).toHaveLength(1);
    expect(pickForBackfill([row('outside', BACKFILL_WINDOW_HOURS + 0.1)], NOW, 3)).toHaveLength(0);
  });

  it('ignores a row with an unreadable creation date', () => {
    expect(pickForBackfill([{ id: 'x', created_at: 'not a date', research_data: thin }], NOW, 3)).toEqual([]);
  });

  it('gives every new listing exactly one second pass over successive mornings', () => {
    // Five listings from last night, each still thin after its first enrichment.
    let rows = [row('a', 8), row('b', 9), row('c', 10), row('d', 11), row('e', 12)];
    const passes = new Map<string, number>();

    for (let day = 0; day < 4; day++) {
      const morning = new Date(NOW.getTime() + day * 24 * 3_600_000);
      const picked = pickForBackfill(rows, morning, 3);
      for (const p of picked) passes.set(p.id, (passes.get(p.id) ?? 0) + 1);
      rows = rows.map((r) =>
        picked.some((p) => p.id === r.id)
          ? { ...r, research_data: { ...thin, deepPassAt: deepPassMark(r.research_data as any, true, morning) } }
          : r,
      );
    }

    expect([...passes.entries()].sort()).toEqual([['a', 1], ['b', 1], ['c', 1], ['d', 1], ['e', 1]]);
  });
});

describe('deepPassMark', () => {
  it('stamps a deep pass with the time it ran', () => {
    expect(deepPassMark({}, true, NOW)).toBe('2026-12-02T04:57:00.000Z');
  });

  it('carries an earlier mark through a pass that is not deep', () => {
    expect(deepPassMark({ deepPassAt: '2026-12-01T04:57:58.000Z' }, false, NOW)).toBe('2026-12-01T04:57:58.000Z');
  });

  it('leaves a listing without a mark unmarked after an ordinary pass', () => {
    expect(deepPassMark({}, false, NOW)).toBeUndefined();
    expect(deepPassMark(null, false, NOW)).toBeUndefined();
  });
});
