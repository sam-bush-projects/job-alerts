import { verifyUnsubscribeToken } from '@job-alerts/shared';
import { describe, expect, it, vi } from 'vitest';
import { createDeliverAlerts } from './deliver-alerts.ts';
import { alertIdempotencyKey } from './idempotency-key.ts';
import type { SendAlertEmail, SendAlertEmailResult } from './send-alert-email.ts';
import type { DeliverAlertsInput } from './types.ts';

// Joins rendering, the unsubscribe token, the idempotency key and sending into the `deliverAlerts`
// that send-alerts calls (docs/specs/alert-email.md). Only the Resend sender is a fake.

const SECRET = 'test-unsubscribe-secret-of-32-characters';
const WATCH_ID = '0194f3a2-7c1e-7b52-9d4a-3f6e8a1b2c3d';
const input: DeliverAlertsInput = {
  to: 'owner@example.com',
  watch: { id: WATCH_ID, url: 'https://example.com/careers' },
  postings: [
    {
      key: 'key-2',
      title: 'Senior Engineer',
      url: 'https://example.com/jobs/2',
      matchedKeywords: ['engineer'],
    },
    {
      key: 'key-1',
      title: 'Data Engineer',
      url: 'https://example.com/jobs/1',
      matchedKeywords: ['engineer'],
    },
  ],
};

function setup(
  result: SendAlertEmailResult = { ok: true, id: 'abc' },
  appUrl = 'https://app.example.com',
) {
  const sendAlertEmail = vi.fn<SendAlertEmail>(async () => result);
  const deliverAlerts = createDeliverAlerts({ sendAlertEmail, appUrl, unsubscribeSecret: SECRET });
  return { sendAlertEmail, deliverAlerts };
}

describe('alert-email', () => {
  it('AC-2: sends one email to the owner that lists every posting', async () => {
    const { sendAlertEmail, deliverAlerts } = setup();

    expect(await deliverAlerts(input)).toMatchObject({ ok: true });

    expect(sendAlertEmail).toHaveBeenCalledTimes(1);
    const sent = sendAlertEmail.mock.calls[0]![0];
    expect(sent.to).toBe('owner@example.com');
    expect(sent.email.subject).toBe('2 new jobs at example.com');
    expect(sent.email.text).toContain('https://example.com/jobs/1');
    expect(sent.email.text).toContain('https://example.com/jobs/2');
  });

  it.each(['https://app.example.com', 'https://app.example.com/'])(
    'AC-14: the unsubscribe link under APP_URL %s carries a token for this watch',
    async (appUrl) => {
      const { sendAlertEmail, deliverAlerts } = setup(undefined, appUrl);

      await deliverAlerts(input);

      const { unsubscribeUrl, email } = sendAlertEmail.mock.calls[0]![0];
      const prefix = 'https://app.example.com/unsubscribe/';
      expect(unsubscribeUrl.startsWith(prefix)).toBe(true);
      expect(await verifyUnsubscribeToken(unsubscribeUrl.slice(prefix.length), SECRET)).toBe(
        WATCH_ID,
      );
      expect(email.text).toContain(unsubscribeUrl);
    },
  );

  it('AC-13: the idempotency key is built from the watch id and the posting keys', async () => {
    const { sendAlertEmail, deliverAlerts } = setup();

    await deliverAlerts(input);

    expect(sendAlertEmail.mock.calls[0]![0].idempotencyKey).toBe(
      alertIdempotencyKey(WATCH_ID, ['key-1', 'key-2']),
    );
  });

  it.each([true, false])('AC-10, AC-11: a failure keeps permanent: %s', async (permanent) => {
    const failure = { ok: false, permanent, message: 'Resend said no' } as const;
    const { deliverAlerts } = setup(failure);

    expect(await deliverAlerts(input)).toEqual(failure);
  });
});
