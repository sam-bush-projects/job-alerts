import type { Watch } from './watch.ts';

/** Three missed checks: how long without a check before a watch counts as delayed. */
export const OVERDUE_AFTER_MS = 90 * 60 * 1000;

export type WatchState =
  'paused' | 'overdue' | 'waiting' | 'unsupported' | 'failing' | 'retrying' | 'empty' | 'ok';

/** The state a user sees (watch-dashboard). The order is the spec's table: the first match wins. */
export function watchState(
  watch: Pick<Watch, 'paused' | 'createdAt' | 'health'>,
  now: Date,
): WatchState {
  const { status, consecutiveFailures, lastCheckedAt } = watch.health;
  if (watch.paused) return 'paused';
  if (now.getTime() - Date.parse(lastCheckedAt ?? watch.createdAt) > OVERDUE_AFTER_MS)
    return 'overdue';
  if (lastCheckedAt === null) return 'waiting';
  if (status === 'unsupported') return 'unsupported';
  if (status === 'failing') return 'failing';
  if (consecutiveFailures >= 1) return 'retrying';
  return status;
}
