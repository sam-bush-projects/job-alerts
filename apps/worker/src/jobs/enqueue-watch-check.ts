import { WATCH_CHECK_QUEUE, type WatchCheckPayload } from '@job-alerts/shared';
import type { Queue } from 'bullmq';

/** Queues a check of the watch, unless one is already waiting or active. */
export type EnqueueWatchCheck = (watchId: string) => Promise<void>;

/**
 * One attempt: a check that crashes leaves the watch due, so the next `schedule-checks` run queues
 * it again. No custom job id: deduplication releases the watch when its job completes or fails,
 * while a job id would block it for as long as the finished job is kept.
 */
export function createEnqueueWatchCheck(queue: Queue<WatchCheckPayload>): EnqueueWatchCheck {
  return async (watchId) => {
    await queue.add(
      WATCH_CHECK_QUEUE,
      { watchId },
      {
        deduplication: { id: watchId },
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: 1000,
      },
    );
  };
}
