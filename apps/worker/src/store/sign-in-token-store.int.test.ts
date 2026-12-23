import { createHash, randomUUID } from 'node:crypto';
import { createDb, eq, schema } from '@job-alerts/db';
import { SEND_SIGN_IN_LINK_QUEUE } from '@job-alerts/shared';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { createSignInEmailSender } from '../notify/send-alert-email.ts';
import { createRegistry, type Services } from '../processors.ts';

describe('auth-magic-link', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  afterAll(() => close());

  // The registered processor with the real Postgres store; only Resend's HTTP API is mocked.
  async function sendFor(attempt: number) {
    const email = `worker-store-${randomUUID()}@example.com`;
    const [owner] = await db.insert(schema.user).values({ email }).returning();
    try {
      const [row] = await db
        .insert(schema.signInToken)
        .values({
          userId: owner!.id,
          requestIp: '203.0.113.7',
          expiresAt: new Date(Date.now() + 15 * 60_000),
        })
        .returning();
      const resend = vi.fn<typeof fetch>(async () => Response.json({ id: 'email-1' }));
      const registry = createRegistry({
        sendSignInEmail: createSignInEmailSender({
          apiKey: 'test-key',
          from: 'Job Alerts <alerts@example.com>',
          fetch: resend,
        }),
        appUrl: 'https://app.example.com',
      } as Partial<Services> as Services);
      const logger = { info() {}, warn() {}, error() {}, debug() {} };

      await registry[SEND_SIGN_IN_LINK_QUEUE]!.process(
        { signInTokenId: row!.id } as never,
        { db, logger, clock: () => new Date() },
        { attempt },
      );

      const init = resend.mock.calls[0]![1]!;
      const body = JSON.parse(String(init.body)) as { to: string[]; text: string };
      const [saved] = await db
        .select()
        .from(schema.signInToken)
        .where(eq(schema.signInToken.id, row!.id));
      return {
        rowId: row!.id,
        email,
        to: body.to,
        key: new Headers(init.headers).get('idempotency-key'),
        token: /verify\/([\w-]{43})/.exec(body.text)![1]!,
        tokenHash: saved!.tokenHash,
      };
    } finally {
      await db.delete(schema.user).where(eq(schema.user.id, owner!.id));
    }
  }

  it("AC-5: the registered processor stores the emailed token's hash in Postgres", async () => {
    const { email, to, token, tokenHash } = await sendFor(1);

    expect(to).toEqual([email]);
    expect(tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
  });

  it("AC-19: the registered processor puts the job's attempt in the idempotency key", async () => {
    const { rowId, key } = await sendFor(2);

    expect(key).toBe(`sign-in/${rowId}/2`);
  });
});
