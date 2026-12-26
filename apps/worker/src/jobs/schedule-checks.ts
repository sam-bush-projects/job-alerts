import {
  SCHEDULE_CHECKS_QUEUE,
  UNSUPPORTED_CHECK_INTERVAL_MS,
  type ScheduleChecksPayload,
} from '@job-alerts/shared';
import type { Queue } from 'bullmq';
import type { Logger } from '../registry.ts';
import type { ListDueWatchIds } from '../store/due-watches.ts';
import type { EnqueueWatchCheck } from './enqueue-watch-check.ts';

/**
 * How long after a check a watch is due again (docs/specs/watch-management.md, Decision 1).
 * An `unsupported` watch waits `UNSUPPORTED_CHECK_INTERVAL_MS`.
 */
export const CHECK_INTERVAL_MS = 30 * 60_000;
/** How often due watches are looked up. */
export const SCHEDULE_EVERY_MS = 60_000;

export interface ScheduleChecksDeps {
  listDueWatchIds: ListDueWatchIds;
  enqueueWatchCheck: EnqueueWatchCheck;
  clock: () => Date;
  logger: Logger;
}

/** Queues a check for every due watch. The database alone decides what is due (Decision 6). */
export async function processScheduleChecks(deps: ScheduleChecksDeps): Promise<void> {
  const { listDueWatchIds, enqueueWatchCheck, clock, logger } = deps;
  const now = clock().getTime();
  const due = await listDueWatchIds(
    new Date(now - CHECK_INTERVAL_MS),
    new Date(now - UNSUPPORTED_CHECK_INTERVAL_MS),
  );
  for (const watchId of due) await enqueueWatchCheck(watchId);
  if (due.length > 0) logger.info({ due: due.length }, 'schedule-checks: due watches queued');
}

/** Makes `schedule-checks` repeat. Safe to call on every start: the same id is one scheduler. */
export async function registerScheduleChecks(queue: Queue<ScheduleChecksPayload>): Promise<void> {
  await queue.upsertJobScheduler(
    SCHEDULE_CHECKS_QUEUE,
    { every: SCHEDULE_EVERY_MS },
    { name: SCHEDULE_CHECKS_QUEUE, data: {}, opts: { removeOnComplete: true, removeOnFail: 100 } },
  );
}
