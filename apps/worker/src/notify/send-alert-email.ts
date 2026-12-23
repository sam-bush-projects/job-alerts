// Sends one rendered email (alert or sign-in link) through Resend's HTTP API (docs/specs/alert-email.md, AC-8..AC-12).

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const DEFAULT_TIMEOUT_MS = 10_000;

export interface AlertEmailSenderOptions {
  /** Resend API key. Never logged and never put in a result message. */
  apiKey: string;
  /** `from` address, e.g. `Job Alerts <alerts@example.com>` (ALERT_FROM_EMAIL). */
  from: string;
  /** Defaults to the global `fetch`, looked up at send time. */
  fetch?: typeof fetch;
  /** Defaults to 10 seconds. */
  timeoutMs?: number;
}

export interface SendAlertEmailInput {
  to: string;
  email: { subject: string; text: string; html: string };
  unsubscribeUrl: string;
  idempotencyKey: string;
}

export type SendAlertEmailResult =
  { ok: true; id: string } | { ok: false; permanent: boolean; message: string };

export type SendAlertEmail = (input: SendAlertEmailInput) => Promise<SendAlertEmailResult>;

export type SendSignInEmail = (
  input: Omit<SendAlertEmailInput, 'unsubscribeUrl'>,
) => Promise<SendAlertEmailResult>;

/** `createResendSender` plus the one-click unsubscribe headers. */
export function createAlertEmailSender(options: AlertEmailSenderOptions): SendAlertEmail {
  const send = createResendSender(options);
  return ({ unsubscribeUrl, ...input }) =>
    send({
      ...input,
      headers: {
        'List-Unsubscribe': `<${unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });
}

/** Sign-in links have nothing to unsubscribe from, so they take no extra headers. */
export const createSignInEmailSender: (options: AlertEmailSenderOptions) => SendSignInEmail =
  createResendSender;

/**
 * Returns a send function, bound to one API key and sender. It never throws: a network error,
 * a timeout, HTTP 408, 429, 5xx or an in-progress 409 is temporary (`permanent: false`); any
 * other 4xx is permanent.
 */
function createResendSender(options: AlertEmailSenderOptions) {
  const { apiKey, from, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const redact = (message: string) => (apiKey ? message.replaceAll(apiKey, '[redacted]') : message);

  return async function send(
    input: Parameters<SendSignInEmail>[0] & { headers?: Record<string, string> },
  ): Promise<SendAlertEmailResult> {
    const doFetch = options.fetch ?? globalThis.fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error(`Resend request timed out after ${timeoutMs} ms`));
    }, timeoutMs);

    try {
      const response = await doFetch(RESEND_EMAILS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': input.idempotencyKey,
        },
        body: JSON.stringify({
          from,
          to: [input.to],
          subject: input.email.subject,
          text: input.email.text,
          html: input.email.html,
          headers: input.headers,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const error = await readError(response);
        return {
          ok: false,
          permanent: isPermanentFailure(response.status, error.name),
          message: redact(
            `Resend answered HTTP ${response.status}${error.detail ? `: ${error.detail}` : ''}`,
          ),
        };
      }

      const body: unknown = await response.json();
      const id = (body as { id?: unknown } | null)?.id;
      if (typeof id !== 'string' || id === '') {
        // Resend accepted the request; a retry with the same idempotency key won't send twice.
        return { ok: false, permanent: false, message: 'Resend answered 2xx without an email id' };
      }
      return { ok: true, id };
    } catch (error) {
      const reason = controller.signal.aborted
        ? `Resend request timed out after ${timeoutMs} ms`
        : `Resend request failed: ${error instanceof Error ? error.message : String(error)}`;
      return { ok: false, permanent: false, message: redact(reason) };
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * Temporary: 408, 429, 5xx, and the 409 Resend sends while another request with the same
 * idempotency key is still in progress. Any other 4xx is permanent: retrying can't help.
 */
function isPermanentFailure(status: number, errorName: string | undefined): boolean {
  if (status === 408 || status === 429 || status >= 500) return false;
  if (status === 409) return errorName !== 'concurrent_idempotent_requests';
  return status >= 400;
}

/** Resend's error `name` and `message`, or a short slice of the body. Never throws. */
async function readError(
  response: Response,
): Promise<{ name?: string | undefined; detail: string }> {
  try {
    const text = await response.text();
    try {
      const parsed = JSON.parse(text) as { name?: unknown; message?: unknown };
      const name = typeof parsed.name === 'string' ? parsed.name : undefined;
      if (typeof parsed.message === 'string') return { name, detail: parsed.message.slice(0, 200) };
      return { name, detail: text.slice(0, 200) };
    } catch {
      // Not JSON: fall through to the raw text.
    }
    return { detail: text.slice(0, 200) };
  } catch {
    return { detail: '' };
  }
}
