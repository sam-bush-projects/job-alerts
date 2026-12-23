import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { SendSignInLinkPayload } from '@job-alerts/shared';
import { Queue } from 'bullmq';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { createEnqueueSignInLink, signInQueueConnection } from './enqueue-sign-in-link.ts';

// The API's side of the send-sign-in-link queue, against real Redis. Each test uses its own
// queue name.

const ROW_ID = '0194f3a2-7c1e-7b52-9d4a-3f6e8a1b2c3d';

/** A local port with nothing listening on it. */
async function closedPort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

describe('auth-magic-link', () => {
  const cleanup: (() => Promise<unknown>)[] = [];

  afterAll(async () => {
    for (const fn of cleanup) await fn();
  });

  function setup(redisUrl: string) {
    const queue = new Queue<SendSignInLinkPayload>(`test-sign-in-${randomUUID()}`, {
      connection: signInQueueConnection(redisUrl),
    });
    queue.on('error', () => {});
    return { queue, enqueue: createEnqueueSignInLink(queue) };
  }

  it('sign-in enqueue: adds one job with 3 attempts and exponential backoff from 30 s', async () => {
    const { queue, enqueue } = setup(inject('redisUrl'));
    cleanup.push(async () => {
      await queue.obliterate({ force: true });
      await queue.close();
    });

    await enqueue({ signInTokenId: ROW_ID });

    const jobs = await queue.getJobs(['waiting', 'delayed', 'active']);
    expect(jobs.map((job) => job.data)).toEqual([{ signInTokenId: ROW_ID }]);
    expect(jobs[0]!.opts).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: 1000,
    });
  });

  it('sign-in enqueue: rejects promptly when Redis is unreachable', async () => {
    const { queue, enqueue } = setup(`redis://127.0.0.1:${await closedPort()}`);
    cleanup.push(() => Promise.race([queue.disconnect(), delay(1000)]));

    const outcome = await Promise.race([
      enqueue({ signInTokenId: ROW_ID }).then(
        () => 'resolved',
        () => 'rejected',
      ),
      delay(4000, 'still waiting'),
    ]);

    expect(outcome).toBe('rejected');
  }, 10_000);

  it('sign-in enqueue: reads credentials, database and TLS from REDIS_URL', () => {
    expect(signInQueueConnection('rediss://user:p%40ss@redis:6380/2')).toMatchObject({
      host: 'redis',
      port: 6380,
      username: 'user',
      password: 'p@ss',
      db: 2,
      tls: {},
    });
  });
});
