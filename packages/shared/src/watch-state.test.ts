import { describe, expect, it } from 'vitest';
import { OVERDUE_AFTER_MS, watchState } from './watch-state.ts';
import type { Watch } from './watch.ts';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const MINUTE = 60_000;
const WEEK = 7 * 24 * 60 * MINUTE;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

type Changes = Partial<Watch['health']> & { paused?: boolean; createdAt?: string };

function stateOf({ paused = false, createdAt = ago(WEEK), ...health }: Changes) {
  const healthy = {
    status: 'ok' as const,
    consecutiveFailures: 0,
    lastCheckedAt: ago(MINUTE),
    lastSucceededAt: ago(MINUTE),
    lastChangedAt: null,
    lastPostingCount: 3,
  };
  return watchState({ paused, createdAt, health: { ...healthy, ...health } }, NOW);
}

const stale = ago(91 * MINUTE);
const unchecked = { lastCheckedAt: null, createdAt: ago(MINUTE) };
const broken = { status: 'failing', consecutiveFailures: 5 } as const;

describe('watch-dashboard', () => {
  it.each<[string, string, Changes]>([
    ['paused', 'paused', { paused: true }],
    ['checked too long ago', 'overdue', { lastCheckedAt: stale }],
    ['new and never checked', 'waiting', unchecked],
    ['failing', 'failing', { status: 'failing' }],
    ['failed once', 'retrying', { consecutiveFailures: 1 }],
    ['empty', 'empty', { status: 'empty' }],
    ['healthy', 'ok', {}],
    ['paused for a week', 'paused', { paused: true, lastCheckedAt: ago(WEEK), ...broken }],
    ['paused and never checked', 'paused', { paused: true, lastCheckedAt: null }],
    ['stale and failing', 'overdue', { lastCheckedAt: stale, ...broken }],
    ['stale and empty', 'overdue', { lastCheckedAt: stale, status: 'empty' }],
    ['old and never checked', 'overdue', { lastCheckedAt: null }],
    ['never checked and failing', 'waiting', { ...unchecked, ...broken }],
    ['failing with failures', 'failing', broken],
    ['empty with a failure', 'retrying', { status: 'empty', consecutiveFailures: 1 }],
    ['recently tried, long since it worked', 'ok', { lastSucceededAt: ago(WEEK) }],
  ])('AC-8: a watch that is %s is "%s"', (_case, state, changes) => {
    expect(stateOf(changes)).toBe(state);
  });

  it.each([
    ['last check', (at: string) => ({ lastCheckedAt: at }), 'ok'],
    [
      'creation, if never checked,',
      (at: string) => ({ lastCheckedAt: null, createdAt: at }),
      'waiting',
    ],
  ])('AC-8: the %s is overdue only after more than 90 minutes', (_case, at, onTime) => {
    expect(OVERDUE_AFTER_MS).toBe(90 * MINUTE);
    expect(stateOf(at(ago(90 * MINUTE)))).toBe(onTime);
    expect(stateOf(at(ago(90 * MINUTE + 1000)))).toBe('overdue');
  });
});

describe('unsupported-sites', () => {
  const unsupported = { status: 'unsupported', lastSucceededAt: null } as const;

  it.each<[string, string, Changes]>([
    ['with no failures', 'unsupported', unsupported],
    ['with 1 failure', 'unsupported', { ...unsupported, consecutiveFailures: 1 }],
    ['paused', 'paused', { ...unsupported, paused: true }],
    ['not yet checked', 'waiting', { ...unsupported, lastCheckedAt: null, createdAt: ago(MINUTE) }],
  ])('AC-5: an unsupported watch %s is "%s"', (_case, state, changes) => {
    expect(stateOf(changes)).toBe(state);
  });

  it('AC-7: an unsupported watch is overdue only after more than 25 hours 30 minutes', () => {
    const limit = (24 * 60 + 90) * MINUTE;

    expect(stateOf({ ...unsupported, lastCheckedAt: ago(limit) })).toBe('unsupported');
    expect(stateOf({ ...unsupported, lastCheckedAt: ago(limit + 1000) })).toBe('overdue');
  });
});
