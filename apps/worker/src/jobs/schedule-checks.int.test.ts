import { randomUUID } from 'node:crypto';
import { createDb, schema } from '@job-alerts/db';
import type { ScheduleChecksPayload, WatchCheckPayload } from '@job-alerts/shared';
import { Queue, Worker } from 'bullmq';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { redisConnectionOptions } from '../redis.ts';
import { createDueWatches } from '../store/due-watches.ts';
import { createEnqueueWatchCheck } from './enqueue-watch-check.ts';
import { processScheduleChecks, registerScheduleChecks } from './schedule-checks.ts';

// Queuing checks for due watches with real Postgres and Redis (docs/specs/watch-management.md).
// Each test runs in a transaction that is rolled back, on its own queue, and looks only at its own
// watches.

const connection = redisConnectionOptions(inject('redisUrl'));
const logger = { info() {}, warn() {}, error() {}, debug() {} };
const NOW = new Date('2026-12-01T12:00:00.000Z');
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

describe('watch-management', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  const cleanup: Array<() => Promise<unknown>> = [close];
  afterAll(async () => {
    for (const fn of cleanup.reverse()) await fn();
  });

  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
  class Rollback extends Error {}
  const inTransaction = async (body: (tx: Tx) => Promise<void>) => {
    try {
      await db.transaction(async (tx) => {
        await body(tx);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  };

  const addWatch = async (tx: Tx, values: Partial<typeof schema.watch.$inferInsert> = {}) => {
    const email = `schedule-checks-${randomUUID()}@example.com`;
    const [owner] = await tx.insert(schema.user).values({ email }).returning();
    const [row] = await tx
      .insert(schema.watch)
      .values({ userId: owner!.id, url: 'https://example.com/careers', ...values })
      .returning();
    return row!.id;
  };

  const newQueue = <T>(label: string): Queue<T, unknown, string> => {
    const queue = new Queue<T, unknown, string>(`test-${label}-${randomUUID()}`, { connection });
    cleanup.push(async () => {
      await queue.obliterate({ force: true });
      await queue.close();
    });
    return queue;
  };

  const setup = (tx: Tx) => {
    const queue = newQueue<WatchCheckPayload>('watch-check');
    const run = () =>
      processScheduleChecks({
        listDueWatchIds: createDueWatches(tx),
        enqueueWatchCheck: createEnqueueWatchCheck(queue),
        clock: () => NOW,
        logger,
      });
    const pending = async (watchId: string) =>
      (await queue.getJobs(['waiting', 'delayed', 'active'])).filter(
        (job) => job.data.watchId === watchId,
      );
    return { queue, run, pending };
  };

  it('AC-1: a watch that was never checked gets exactly 1 job', () =>
    inTransaction(async (tx) => {
      const watchId = await addWatch(tx);
      const { run, pending } = setup(tx);

      await run();

      const jobs = await pending(watchId);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]!.data).toEqual({ watchId });
      expect(jobs[0]!.opts.attempts).toBe(1);
    }));

  it('AC-2: a watch is due 30 minutes after its last check, not at 29', () =>
    inTransaction(async (tx) => {
      const recent = await addWatch(tx, { lastCheckedAt: minutesAgo(29) });
      const due = await addWatch(tx, { lastCheckedAt: minutesAgo(30) });
      const { run, pending } = setup(tx);

      await run();

      expect(await pending(recent)).toHaveLength(0);
      expect(await pending(due)).toHaveLength(1);
    }));

  it('AC-3: a paused watch is not queued', () =>
    inTransaction(async (tx) => {
      const watchId = await addWatch(tx, { pausedAt: minutesAgo(5) });
      const { run, pending } = setup(tx);

      await run();

      expect(await pending(watchId)).toHaveLength(0);
    }));

  it('AC-4: a watch whose job is still waiting is not queued twice', () =>
    inTransaction(async (tx) => {
      const watchId = await addWatch(tx);
      const { run, pending } = setup(tx);

      await run();
      await run();

      expect(await pending(watchId)).toHaveLength(1);
    }));

  it('AC-5: registering the scheduler twice leaves 1, every 60 s', async () => {
    const queue = newQueue<ScheduleChecksPayload>('schedule-checks');

    await registerScheduleChecks(queue);
    await registerScheduleChecks(queue);

    const schedulers = await queue.getJobSchedulers();
    expect(schedulers).toHaveLength(1);
    expect(Number(schedulers[0]!.every)).toBe(60_000);
  });

  it('AC-6: a watch whose check failed before recording lastCheckedAt is queued again', () =>
    inTransaction(async (tx) => {
      const watchId = await addWatch(tx);
      const { queue, run, pending } = setup(tx);
      await run();

      const worker = new Worker(
        queue.name,
        async () => {
          throw new Error('crashed');
        },
        { connection },
      );
      await new Promise<void>((resolve) =>
        worker.on('failed', (job) => {
          if (job?.data.watchId === watchId) resolve();
        }),
      );
      await worker.close();
      expect(await pending(watchId)).toHaveLength(0);

      await run();

      expect(await pending(watchId)).toHaveLength(1);
    }));

  describe('unsupported-sites', () => {
    it('AC-6: an unsupported watch is due 24 hours after its last check, others after 30 minutes', () =>
      inTransaction(async (tx) => {
        const unsupported = (minutes: number) =>
          ({ status: 'unsupported', lastCheckedAt: minutesAgo(minutes) }) as const;
        const early = await addWatch(tx, unsupported(24 * 60 - 1));
        const due = await addWatch(tx, unsupported(24 * 60));
        const paused = await addWatch(tx, { ...unsupported(48 * 60), pausedAt: minutesAgo(5) });
        const ok = await addWatch(tx, { status: 'ok', lastCheckedAt: minutesAgo(30) });
        const failing = await addWatch(tx, { status: 'failing', lastCheckedAt: minutesAgo(30) });
        const empty = await addWatch(tx, { status: 'empty', lastCheckedAt: minutesAgo(30) });
        const added = await addWatch(tx);
        const { run, pending } = setup(tx);

        await run();

        const queued = async (id: string) => (await pending(id)).length;
        expect({
          early: await queued(early),
          due: await queued(due),
          paused: await queued(paused),
          ok: await queued(ok),
          failing: await queued(failing),
          empty: await queued(empty),
          added: await queued(added),
        }).toEqual({ early: 0, due: 1, paused: 0, ok: 1, failing: 1, empty: 1, added: 1 });
      }));
  });
});
