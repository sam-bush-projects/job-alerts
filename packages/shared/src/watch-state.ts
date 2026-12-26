import type { Watch } from './watch.ts';

/** Three missed checks: how long without a check before a watch counts as delayed. */
export const OVERDUE_AFTER_MS = 90 * 60 * 1000;

/** How long after a check an `unsupported` watch is due again (spec: unsupported-sites). */
export const UNSUPPORTED_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type WatchState =
  'paused' | 'overdue' | 'waiting' | 'unsupported' | 'failing' | 'retrying' | 'empty' | 'ok';

/** The state a user sees (watch-dashboard). The order is the spec's table: the first match wins. */
export function watchState(
  watch: Pick<Watch, 'paused' | 'createdAt' | 'health'>,
  now: Date,
): WatchState {
  const { status, consecutiveFailures, lastCheckedAt } = watch.health;
  if (watch.paused) return 'paused';
  // An unsupported watch is checked less often, so it may wait that much longer.
  const overdueAfter =
    status === 'unsupported' ? UNSUPPORTED_CHECK_INTERVAL_MS + OVERDUE_AFTER_MS : OVERDUE_AFTER_MS;
  if (now.getTime() - Date.parse(lastCheckedAt ?? watch.createdAt) > overdueAfter) return 'overdue';
  if (lastCheckedAt === null) return 'waiting';
  if (status === 'unsupported') return 'unsupported';
  if (status === 'failing') return 'failing';
  if (consecutiveFailures >= 1) return 'retrying';
  return status;
}
