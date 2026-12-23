// The API's only use of Redis: one `send-sign-in-link` job per accepted sign-in request.

import { SEND_SIGN_IN_LINK_QUEUE, type SendSignInLinkPayload } from '@job-alerts/shared';
import type { ConnectionOptions, Queue } from 'bullmq';
import type { EnqueueSignInLink } from './auth.ts';

const REDIS_TIMEOUT_MS = 1500;

/**
 * Connection options from a `redis://` or `rediss://` URL. Unlike the worker's, commands fail
 * while Redis is down instead of waiting for it; the client keeps reconnecting.
 */
export function signInQueueConnection(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const dbSegment = url.pathname.slice(1);
  if (dbSegment !== '' && !/^\d+$/.test(dbSegment)) {
    throw new Error('REDIS_URL has an invalid db segment: expected a non-negative integer.');
  }
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(dbSegment !== '' ? { db: Number(dbSegment) } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    // BullMQ's default waits up to 20 s between attempts.
    retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
  };
}

/** Rejects when `promise` hasn't settled in time: BullMQ waits forever for a first connection. */
async function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error('sign-in queue: Redis did not answer in time')),
      REDIS_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Retries like `send-alerts`: 3 attempts, 30 s then 60 s apart. */
export function createEnqueueSignInLink(queue: Queue<SendSignInLinkPayload>): EnqueueSignInLink {
  return async (payload) => {
    // Checked first, so a request that already failed doesn't add its job when Redis returns.
    await withTimeout(queue.waitUntilReady());
    await withTimeout(
      queue.add(SEND_SIGN_IN_LINK_QUEUE, payload, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: true,
        removeOnFail: 1000,
      }),
    );
  };
}

/**
 * Closes the queue at shutdown. Closing fails while Redis is down, and nothing is buffered to
 * lose, so a failure is ignored; the caller must then exit, as the client keeps reconnecting.
 */
export async function closeSignInQueue(queue: Queue<SendSignInLinkPayload>): Promise<void> {
  await withTimeout(queue.close()).catch(() => {});
}
