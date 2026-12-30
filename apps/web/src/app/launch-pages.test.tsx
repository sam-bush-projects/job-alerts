// @vitest-environment jsdom
import { SESSION_TTL_MS, type Watch } from '@job-alerts/shared';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as Shared from '@job-alerts/shared';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DashboardPage from './page.tsx';
import { Providers } from './providers.tsx';
import SignInPage from './sign-in/page.tsx';

// `Providers` reads the router, which exists only inside a running Next.js app.
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

// Imported by a variable, so that a missing page fails only the tests that render it.
const PRIVACY_PAGE = './privacy/page.tsx';

async function renderPrivacyPage() {
  const page = (await import(/* @vite-ignore */ PRIVACY_PAGE)) as { default: () => ReactNode };
  render(<page.default />);
}

const DAY = 24 * 60 * 60_000;

/** The copy may use either apostrophe. */
const plain = (text: string) => text.replaceAll('’', "'").replace(/\s+/g, ' ');

const INTRODUCTION = [
  'Get an email when a company posts a job that matches your keywords.',
  "Paste a link to a company's job list on Greenhouse, Lever or Ashby. Some other careers pages work too, and your dashboard shows which ones.",
  "We check each page about every 30 minutes. New here? Enter your email and we'll create your account.",
];

const follows = (later: Node, earlier: Node) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

const privacyLink = () => screen.getByRole('link', { name: 'Privacy' });

/** The text under one level-2 heading, up to the next one, however the page wraps it. */
function sectionText(topic: string) {
  const headings = screen.getAllByRole('heading', { level: 2 });
  const index = headings.findIndex((heading) => heading.textContent === topic);
  expect(index, `a level-2 heading "${topic}"`).toBeGreaterThanOrEqual(0);
  const range = document.createRange();
  range.selectNodeContents(document.body);
  range.setStartAfter(headings[index]!);
  const next = headings[index + 1];
  if (next) range.setEndBefore(next);
  return plain(range.toString());
}

describe('launch-pages', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.doUnmock('@job-alerts/shared');
    vi.resetModules();
  });

  it('AC-1: says what the site does before the email field, and links to /privacy', () => {
    render(<SignInPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    const field = screen.getByLabelText('Email address');
    const range = document.createRange();
    range.selectNodeContents(document.body);
    range.setEndBefore(field);
    const above = plain(range.toString());
    const positions = INTRODUCTION.map((sentence) => above.indexOf(sentence));
    for (const [index, position] of positions.entries()) {
      expect(position, INTRODUCTION[index]).toBeGreaterThanOrEqual(0);
    }
    expect(positions).toEqual([...positions].sort((a, b) => a - b));

    expect(privacyLink().getAttribute('href')).toBe('/privacy');
    const send = screen.getByRole('button', { name: 'Send sign-in link' });
    expect(follows(privacyLink(), send)).toBe(true);
  });

  it('AC-1: after a link is requested, "Check your email" is shown as before', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ok: true }, { status: 202 })),
    );
    render(<SignInPage />);
    expect(privacyLink().getAttribute('href')).toBe('/privacy');

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Email address'), 'person@example.com');
    await user.click(screen.getByRole('button', { name: 'Send sign-in link' }));

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeTruthy();
    expect(screen.queryByLabelText('Email address')).toBeNull();
    expect(privacyLink().getAttribute('href')).toBe('/privacy');
  });

  it('AC-3: names the cookie and its days, Resend, Cloudflare, IP addresses and "Delete account"', async () => {
    await renderPrivacyPage();

    const text = plain(document.body.textContent ?? '');
    for (const name of ['ja_session', 'Resend', 'Cloudflare', 'IP address', 'Delete account']) {
      expect(text).toContain(name);
    }
    const cookie = sectionText('Cookie');
    expect(cookie).toContain('ja_session');
    expect(cookie).toContain(`${SESSION_TTL_MS / DAY} days`);
    expect(SESSION_TTL_MS / DAY).toBe(30);
    // The one way to ask a question: public issues, so it warns about personal details.
    const issues = 'https://github.com/sam-bush-projects/job-alerts/issues';
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toContain(issues);
    expect(sectionText('Your ways')).toContain('personal details');
  });

  it("AC-3: the cookie's number of days comes from SESSION_TTL_MS", async () => {
    vi.resetModules();
    vi.doMock('@job-alerts/shared', async (importOriginal) => ({
      ...(await importOriginal<typeof Shared>()),
      SESSION_TTL_MS: 45 * DAY,
    }));

    await renderPrivacyPage();

    const cookie = sectionText('Cookie');
    expect(cookie).toContain('45 days');
    expect(cookie).not.toContain('30 days');
  });

  const watch: Watch = {
    id: '0198a1b2-c3d4-7e5f-8a9b-000000000001',
    url: 'https://example.com/careers',
    include: ['engineer'],
    exclude: [],
    paused: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    health: {
      status: 'ok',
      consecutiveFailures: 0,
      lastCheckedAt: null,
      lastSucceededAt: null,
      lastChangedAt: null,
      lastPostingCount: null,
    },
  };

  it.each([
    ['without watches', [], () => screen.findByText(/no watches yet/)],
    ['with 1 watch', [watch], () => screen.findByRole('link', { name: watch.url })],
  ])('AC-4: the dashboard %s links to /privacy', async (_case, watches, loaded) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(watches)),
    );
    render(
      <Providers>
        <DashboardPage />
      </Providers>,
    );

    const content = await loaded();

    expect(privacyLink().getAttribute('href')).toBe('/privacy');
    // At the bottom of the page.
    expect(follows(privacyLink(), content)).toBe(true);
  });

  const QUESTION =
    "Delete your account? Your watches and their history are deleted too. This can't be undone.";
  const button = (name: string) => screen.getByRole('button', { name });
  const asked = () => plain(document.body.textContent ?? '').includes(QUESTION);
  const opened = () => [...router.push.mock.calls, ...router.replace.mock.calls];

  /** The dashboard with 1 watch; `remove` answers `DELETE /auth/account`. */
  async function openAccount(remove: () => Promise<Response>) {
    router.push.mockClear();
    router.replace.mockClear();
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const request = `${init?.method ?? 'GET'} ${String(input)}`;
        sent.push(request);
        return request === 'DELETE /auth/account' ? remove() : Response.json([watch]);
      }),
    );
    render(
      <Providers>
        <DashboardPage />
      </Providers>,
    );
    await screen.findByRole('link', { name: watch.url });
    return { sent, user: userEvent.setup() };
  }

  it('AC-7: "Delete account" asks first, and cancelling sends nothing', async () => {
    const { sent, user } = await openAccount(async () => new Response(null, { status: 204 }));
    expect(asked()).toBe(false);

    await user.click(button('Delete account'));

    expect(asked()).toBe(true);
    expect(document.activeElement).toBe(button('Cancel'));
    expect(sent).toEqual(['GET /watches']);

    await user.click(button('Cancel'));

    expect(asked()).toBe(false);
    expect(document.activeElement).toBe(button('Delete account'));
    expect(sent).toEqual(['GET /watches']);
  });

  it('AC-7: confirming twice quickly sends 1 DELETE /auth/account', async () => {
    const answer = Promise.withResolvers<Response>();
    const { sent, user } = await openAccount(() => answer.promise);
    await user.click(button('Delete account'));

    // Both clicks land before React renders again.
    const confirm = button('Yes, delete account');
    await act(async () => {
      confirm.click();
      confirm.click();
    });

    expect(sent).toEqual(['GET /watches', 'DELETE /auth/account']);
    await act(async () => answer.resolve(new Response(null, { status: 204 })));
    await waitFor(() => expect(opened()).toEqual([['/sign-in']]));
    expect(sent).toHaveLength(2);
  });

  it.each([
    ['a 500', async () => new Response(null, { status: 500 })],
    ['a network failure', async () => Promise.reject(new TypeError('fetch failed'))],
  ])('AC-7: after %s, stays on the dashboard, says so and can retry', async (_case, fail) => {
    let answer: () => Promise<Response> = fail;
    const { sent, user } = await openAccount(() => answer());
    await user.click(button('Delete account'));

    await user.click(button('Yes, delete account'));

    const alert = await screen.findByRole('alert');
    expect(plain(alert.textContent ?? '')).toBe("We couldn't delete your account. Try again.");
    expect(opened()).toEqual([]);
    expect(screen.getByRole('link', { name: watch.url })).toBeTruthy();

    answer = async () => new Response(null, { status: 204 });
    // The confirmation may have stayed open or closed.
    if (!screen.queryByRole('button', { name: 'Yes, delete account' })) {
      await user.click(button('Delete account'));
    }
    await user.click(button('Yes, delete account'));

    await waitFor(() => expect(opened()).toEqual([['/sign-in']]));
    expect(sent.filter((request) => request.startsWith('DELETE'))).toHaveLength(2);
  });
});

describe('database-backups', () => {
  afterEach(cleanup);

  it('AC-4: /privacy says Cloudflare stores the backup copies, with the day of the change', async () => {
    await renderPrivacyPage();

    expect(sectionText('Shared')).toMatch(
      /Cloudflare[^.]*stores[^.]*backup cop|backup cop[^.]*stored[^.]*Cloudflare/i,
    );
    expect(sectionText('Kept')).toContain('up to 30 days');
    const date = document.querySelector('time');
    expect(date?.getAttribute('dateTime')).toBe('2026-12-30');
    expect(date?.textContent).toBe('30 December 2026');
  });
});
