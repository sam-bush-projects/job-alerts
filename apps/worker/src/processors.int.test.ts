import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { createDb, eq, schema } from '@job-alerts/db';
import {
  SCHEDULE_CHECKS_QUEUE,
  SEND_ALERTS_QUEUE,
  SEND_SIGN_IN_LINK_QUEUE,
  WATCH_CHECK_QUEUE,
  type SendAlertsPayload,
  type WatchCheckPayload,
} from '@job-alerts/shared';
import { Queue, QueueEvents } from 'bullmq';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { createPageFetcher } from './fetch/fetch-page.ts';
import { createEnqueueSendAlerts } from './jobs/enqueue-send-alerts.ts';
import { createEnqueueWatchCheck } from './jobs/enqueue-watch-check.ts';
import { createDeliverAlerts } from './notify/deliver-alerts.ts';
import { createAlertEmailSender, createSignInEmailSender } from './notify/send-alert-email.ts';
import { createRegistry } from './processors.ts';
import { redisConnectionOptions } from './redis.ts';
import { startWorkers } from './runtime.ts';

// The registered processors with their real parts (docs/specs/watch-check.md, Decision 5): page
// fetcher, extractor, keyword matching, Postgres stores, BullMQ queues and email sender. The only
// stand-ins are a local career page and Resend's HTTP API. Queue names are unique to the run, so a
// worker started with `pnpm dev` never takes these jobs.

const connection = redisConnectionOptions(inject('redisUrl'));
const logger = { info() {}, warn() {}, error() {}, debug() {} };

const jobPage = (titles: string[]) =>
  `<!doctype html><html><head>${titles
    .map(
      (title) =>
        `<script type="application/ld+json">${JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'JobPosting',
          title,
          url: `/jobs/${title.toLowerCase().replaceAll(' ', '-')}`,
        })}</script>`,
    )
    .join('')}</head><body></body></html>`;

describe('watch-check', () => {
  const cleanup: Array<() => Promise<unknown>> = [];
  afterAll(async () => {
    for (const fn of cleanup.reverse()) await fn();
  });

  it('AC-1, AC-5, AC-6, AC-9: the registered workers baseline a live page, then email only the new matching job, once', async () => {
    const { db, close: closeDb } = createDb(inject('databaseUrl'));
    cleanup.push(closeDb);

    let titles = ['Backend Engineer'];
    const server = createServer((request, response) => {
      if (request.url !== '/careers') return void response.writeHead(404).end();
      response.writeHead(200, { 'content-type': 'text/html' }).end(jobPage(titles));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanup.push(() => new Promise((resolve) => server.close(resolve)));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const email = `processors-${randomUUID()}@example.com`;
    const [owner] = await db.insert(schema.user).values({ email }).returning();
    cleanup.push(() => db.delete(schema.user).where(eq(schema.user.id, owner!.id)));
    const [watch] = await db
      .insert(schema.watch)
      .values({ userId: owner!.id, url: `${origin}/careers`, includeKeywords: ['engineer'] })
      .returning();
    const watchId = watch!.id;

    const checkName = `test-watch-check-${randomUUID()}`;
    const sendName = `test-send-alerts-${randomUUID()}`;
    const checks = new Queue<WatchCheckPayload>(checkName, { connection });
    const sends = new Queue<SendAlertsPayload>(sendName, { connection });
    const checkEvents = new QueueEvents(checkName, { connection });
    await checkEvents.waitUntilReady();
    cleanup.push(async () => {
      for (const queue of [checks, sends]) {
        await queue.obliterate({ force: true });
        await queue.close();
      }
      await checkEvents.close();
    });

    const resend = vi.fn<typeof fetch>(async () => Response.json({ id: 'email-1' }));
    const registry = createRegistry({
      fetchPage: createPageFetcher({
        botInfoUrl: 'https://example.com/bot',
        allowLocal: ['127.0.0.1'],
        // Skip the 10 s per-host gap; keep the real deadline timer, which passes a signal.
        sleep: async (ms, signal) => {
          if (signal) await delay(ms, undefined, { signal });
        },
      }).fetchPage,
      enqueueSendAlerts: createEnqueueSendAlerts(sends),
      enqueueWatchCheck: createEnqueueWatchCheck(checks),
      deliverAlerts: createDeliverAlerts({
        sendAlertEmail: createAlertEmailSender({
          apiKey: 'test-key',
          from: 'Job Alerts <alerts@example.com>',
          fetch: resend,
        }),
        appUrl: 'https://app.example.com',
        unsubscribeSecret: 'test-unsubscribe-secret-of-32-characters',
      }),
      sendSignInEmail: createSignInEmailSender({
        apiKey: 'test-key',
        from: 'Job Alerts <alerts@example.com>',
        fetch: resend,
      }),
      appUrl: 'https://app.example.com',
    });
    expect(Object.keys(registry).sort()).toEqual(
      [SCHEDULE_CHECKS_QUEUE, SEND_ALERTS_QUEUE, SEND_SIGN_IN_LINK_QUEUE, WATCH_CHECK_QUEUE].sort(),
    );

    const runtime = await startWorkers({
      connection,
      registry: {
        [checkName]: registry[WATCH_CHECK_QUEUE]!,
        [sendName]: registry[SEND_ALERTS_QUEUE]!,
      },
      deps: { db, logger, clock: () => new Date() },
    });
    cleanup.push(() => runtime.close());

    const runCheck = async () => {
      const job = await checks.add(WATCH_CHECK_QUEUE, { watchId });
      await job.waitUntilFinished(checkEvents, 8000);
    };
    const alerts = () => db.select().from(schema.alert).where(eq(schema.alert.watchId, watchId));
    const postings = () =>
      db.select().from(schema.posting).where(eq(schema.posting.watchId, watchId));

    await runCheck();
    expect(await postings()).toHaveLength(1);
    expect(await alerts()).toHaveLength(0);

    titles = ['Backend Engineer', 'Data Engineer', 'Office Manager'];
    await runCheck();
    await vi.waitFor(async () => expect((await alerts())[0]?.sentAt).toBeInstanceOf(Date), {
      timeout: 8000,
      interval: 50,
    });
    expect(await postings()).toHaveLength(3);
    expect(await alerts()).toHaveLength(1);

    // The page changes but has no new job, so nothing more is sent.
    titles = ['Data Engineer', 'Office Manager'];
    await runCheck();
    expect(await sends.getJobCountByTypes('waiting', 'delayed')).toBe(0);

    expect(resend).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(resend.mock.calls[0]![1]!.body));
    expect(body.to).toEqual([email]);
    expect(body.subject).toBe('1 new job: Data Engineer');
    expect(body.text).toContain(`${origin}/jobs/data-engineer`);
    expect(body.text).toContain('Matched: engineer');
  }, 30_000);
});
