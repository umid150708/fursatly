/**
 * What scripts/take-down.mjs is asked to do, read from its command line
 * (scripts/lib/take-down-args.mjs). The script itself talks to the database and
 * is not run here.
 */
import { describe, it, expect } from 'vitest';
import { parseTakeDown } from '../scripts/lib/take-down-args.mjs';

const NOW = new Date('2026-12-01T10:00:00.000Z');
const STAMP = '2026-12-01T10:00:00.000Z';
const ID = '91ae811c-28d7-42bb-9161-f26aff3c8a88';
const KEEP = '0f090f65-1adc-4a85-a1c4-e6fb905272a9';

describe('parseTakeDown', () => {
  it('--ad marks an advertisement', () => {
    expect(parseTakeDown(['--ad', ID], NOW)).toEqual({
      id: ID, dryRun: false, mark: { rejected: 'advertisement', rejectedAt: STAMP },
    });
  });

  it('--expired marks a listing whose programme or call has ended, and never calls it an advert', () => {
    expect(parseTakeDown(['--expired', ID], NOW)).toEqual({
      id: ID, dryRun: false, mark: { rejected: 'expired', rejectedAt: STAMP },
    });
  });

  it('--duplicate-of keeps the first id and retires the second', () => {
    expect(parseTakeDown(['--duplicate-of', KEEP, ID], NOW)).toEqual({
      id: ID, dryRun: false, mark: { duplicate_of: KEEP },
    });
  });

  it('--dry-run can come anywhere and changes nothing else', () => {
    expect(parseTakeDown(['--dry-run', '--expired', ID], NOW)).toMatchObject({ id: ID, dryRun: true, mark: { rejected: 'expired' } });
    expect(parseTakeDown(['--expired', ID, '--dry-run'], NOW)).toMatchObject({ id: ID, dryRun: true, mark: { rejected: 'expired' } });
    expect(parseTakeDown(['--ad', '--dry-run', ID], NOW)).toMatchObject({ id: ID, dryRun: true, mark: { rejected: 'advertisement' } });
  });

  it('stamps the time it is given, and the current time by default', () => {
    const before = Date.now();
    const { mark } = parseTakeDown(['--expired', ID]);
    expect(Date.parse(mark.rejectedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(mark.rejectedAt)).toBeLessThanOrEqual(Date.now());
  });

  it.each([
    [[]],
    [['--expired']],
    [['--expired', ID, KEEP]],
    [['--ad']],
    [['--ad', ID, KEEP]],
    [['--duplicate-of', KEEP]],
    [['--duplicate-of', KEEP, ID, ID]],
    [['--gone', ID]],
    [[ID]],
    [['--dry-run']],
  ])('refuses %j, so the script prints its usage', (args) => {
    expect(parseTakeDown(args, NOW)).toBeNull();
  });
});
