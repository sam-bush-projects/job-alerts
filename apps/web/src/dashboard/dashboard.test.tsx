// @vitest-environment jsdom
import type { Watch } from '@job-alerts/shared';
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../app/providers.tsx';
import { Dashboard } from './dashboard.tsx';

// `Providers` reads the router, which exists only inside a running Next.js app.
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const watch = (n: number, url: string, include: string[], exclude: string[]): Watch => ({
  id: `0198a1b2-c3d4-7e5f-8a9b-00000000000${n}`,
  url,
  include,
  exclude,
  paused: false,
  createdAt: `2026-12-0${n}T10:00:00.000Z`,
  health: {
    status: 'ok',
    consecutiveFailures: 0,
    lastCheckedAt: null,
    lastSucceededAt: null,
    lastChangedAt: null,
    lastPostingCount: null,
  },
});

/** The app's requests use relative URLs; anything but a GET of /watches fails the test. */
function stubApi(respond: () => Promise<Response>) {
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    expect([input, init?.method ?? 'GET']).toEqual(['/watches', 'GET']);
    return respond();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const open = () =>
  render(
    <Providers>
      <Dashboard />
    </Providers>,
  );

const NOW = new Date('2026-12-24T12:00:00.000Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

/** A watch checked a minute before NOW, so "Working" unless `health` or `changes` say otherwise. */
function checked(n: number, health: Partial<Watch['health']> = {}, changes: Partial<Watch> = {}) {
  const base = watch(n, `https://example.com/${n}`, [], []);
  return {
    ...base,
    health: { ...base.health, lastCheckedAt: ago(MINUTE), lastPostingCount: 14, ...health },
    ...changes,
  };
}

/** One watch in each state, in the order of the spec's table. */
const everyState = () => [
  checked(1, {}, { paused: true }),
  checked(2, { lastCheckedAt: ago(2 * HOUR) }),
  checked(3, { lastCheckedAt: null }, { createdAt: ago(MINUTE) }),
  checked(4, { status: 'failing', consecutiveFailures: 5 }),
  checked(5, { consecutiveFailures: 1 }),
  checked(6, { status: 'empty' }),
  checked(7),
];

const STATES = [
  ['Paused', "You won't get alerts until you resume it."],
  ['Checks delayed', "This page hasn't been checked on time. The next check should run soon."],
  [
    'First check due',
    "The first check runs within a few minutes. Jobs already listed won't trigger an alert.",
  ],
  ['Not working', "We can't read jobs from this page. Check that the link opens a list of jobs."],
  ['Retrying', "The last check failed. We'll try again at the next check."],
  ['No jobs found', 'This page used to list jobs and now shows none. It may have changed.'],
  ['Working', ''],
] as const;

/** Lets fake time pass, along with the requests and renders it sets off. */
const tick = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    // The answer to a request sent at the very end arrives a moment later.
    await vi.advanceTimersByTimeAsync(10);
  });

/** Opens the dashboard at NOW on a fake clock. `api.answer` sets what later requests get. */
async function openAtNow(watches: Watch[]) {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
  vi.setSystemTime(NOW);
  const api = { answer: async () => Response.json(watches) };
  const fetchMock = stubApi(() => api.answer());
  open();
  await tick();
  return { api, fetchMock, items: screen.getAllByRole('listitem') };
}

/** The text under a term such as "Last checked" in one watch's item. */
const valueOf = (item: HTMLElement, term: string) =>
  within(item).getByText(term, { selector: 'dt' }).nextElementSibling?.textContent;

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

describe('watch-dashboard', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    router.replace.mockClear();
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  it('AC-2: lists each watch, newest first, with its link and keywords', async () => {
    const newer = watch(2, 'https://example.com/newer', ['engineer', 'designer'], ['intern']);
    const older = watch(1, 'https://example.com/older', ['analyst'], ['manager']);
    stubApi(async () => Response.json([newer, older]));

    open();

    const items = await screen.findAllByRole('listitem');
    expect(items).toHaveLength(2);
    for (const [index, { url, include, exclude }] of [newer, older].entries()) {
      const item = items[index]!;
      const link = within(item).getByRole('link');
      expect(link.getAttribute('href')).toBe(url);
      expect(link.textContent).toBe(url);
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      const [included, excluded] = within(item).getAllByRole('definition');
      expect(included!.textContent).toBe(include.join(', '));
      expect(excluded!.textContent).toBe(exclude.join(', '));
    }
  });

  it('AC-3: says there are no watches yet', async () => {
    stubApi(async () => Response.json([]));

    open();

    expect(await screen.findByText(/You have no watches yet/)).toBeDefined();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it.each([
    ['answers 500', async () => new Response(null, { status: 500 })],
    ['cannot be reached', async () => Promise.reject(new TypeError('fetch failed'))],
  ])('AC-3: when the API %s, says so and "Try again" sends 1 more GET', async (_case, respond) => {
    const fetchMock = stubApi(respond);
    const failure = /We couldn['’]t load your watches/;

    open();

    expect(await screen.findByText(failure)).toBeDefined();
    expect(screen.queryByText(/You have no watches yet/)).toBeNull();
    const before = fetchMock.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fetchMock).toHaveBeenCalledTimes(before + 1);
    expect(await screen.findByText(failure)).toBeDefined();
    expect(screen.queryByText(/You have no watches yet/)).toBeNull();
  });

  it('AC-3: "Try again" still answers while the browser is offline', async () => {
    const fetchMock = stubApi(async () => Promise.reject(new TypeError('fetch failed')));
    open();
    await screen.findByText(/load your watches/);
    onlineManager.setOnline(false);

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeDefined();
  });

  it('AC-3: "Try again" keeps keyboard focus while the retry runs and after it fails', async () => {
    const retry = Promise.withResolvers<Response>();
    const fetchMock = stubApi(async () => new Response(null, { status: 500 }));
    open();
    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Try again' });
    fetchMock.mockImplementation(() => retry.promise);
    button.focus();

    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBe('true'));
    await userEvent.keyboard('{Enter}');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/load your watches/)).toBeDefined();
    expect(button.disabled).toBe(false);
    expect(document.activeElement).toBe(button);

    retry.resolve(new Response(null, { status: 500 }));
    await waitFor(() => expect(button.getAttribute('aria-disabled')).not.toBe('true'));
    expect(screen.getByRole('button', { name: 'Try again' })).toBe(button);
    expect(document.activeElement).toBe(button);
  });

  it('AC-9: shows each state as its label and help text', async () => {
    const { items } = await openAtNow(everyState());

    expect(items).toHaveLength(STATES.length);
    for (const [index, [label, help]] of STATES.entries()) {
      const text = items[index]!.textContent.replaceAll('’', "'");
      expect(text).toContain(label);
      expect(text).toContain(help);
      for (const [, other] of STATES) {
        if (other && other !== help) expect(text).not.toContain(other);
      }
    }
  });

  it('AC-10: shows the last check, the last new job and the job count', async () => {
    const lastCheckedAt = ago(12 * MINUTE);
    const lastChangedAt = ago(3 * DAY);
    const never = { lastCheckedAt: null, lastPostingCount: null };
    const { items } = await openAtNow([
      checked(1, { lastCheckedAt, lastChangedAt }),
      checked(2, never, { createdAt: ago(MINUTE) }),
      checked(3, { status: 'empty' }),
      checked(4, { lastPostingCount: 1 }),
      checked(5, { status: 'failing', lastPostingCount: null }),
    ]);
    const shown = (item: HTMLElement) =>
      ['Last checked', 'Last new job', 'Jobs'].map((term) => valueOf(item, term));

    expect(shown(items[0]!)).toEqual(['12 minutes ago', '3 days ago', '14 jobs']);
    expect(shown(items[1]!)).toEqual(['Never', 'Never', 'Unknown']);
    expect(valueOf(items[2]!, 'Jobs')).toBe('14 jobs when last read');
    expect(valueOf(items[3]!, 'Jobs')).toBe('1 job');
    expect(valueOf(items[4]!, 'Jobs')).toBe('Unknown');

    for (const [text, iso] of [
      ['12 minutes ago', lastCheckedAt],
      ['3 days ago', lastChangedAt],
    ] as const) {
      const time = within(items[0]!).getByText(text, { selector: 'time' });
      expect(time.getAttribute('datetime')).toBe(iso);
      const minutes = String(new Date(iso).getMinutes()).padStart(2, '0');
      expect(time.getAttribute('title')).toContain('2026');
      expect(time.getAttribute('title')).toContain(`:${minutes}`);
    }
  });

  it('AC-10: every state but "Working" says the job count is from the last good read', async () => {
    const { items } = await openAtNow(everyState());

    expect(items.map((item) => valueOf(item, 'Jobs'))).toEqual([
      ...Array<string>(6).fill('14 jobs when last read'),
      '14 jobs',
    ]);
  });

  it('AC-10: rounds relative times down, in minutes, hours, then days', async () => {
    const cases = [
      [-5 * SECOND, 'less than a minute ago'],
      [59 * SECOND, 'less than a minute ago'],
      [119 * SECOND, '1 minute ago'],
      [119 * MINUTE, '1 hour ago'],
      [DAY - MINUTE, '23 hours ago'],
      [2 * DAY - HOUR, '1 day ago'],
    ] as const;

    const { items } = await openAtNow(
      cases.map(([age], index) => checked(index + 1, { lastChangedAt: ago(age) })),
    );

    expect(items.map((item) => valueOf(item, 'Last new job'))).toEqual(
      cases.map(([, text]) => text),
    );
  });

  it('AC-11: reloads after 60 seconds and replaces the old values', async () => {
    const { api, fetchMock, items } = await openAtNow([checked(1)]);
    api.answer = async () =>
      Response.json([checked(1, { lastPostingCount: 15, lastCheckedAt: ago(-MINUTE) })]);

    await tick(59 * SECOND);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(SECOND);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(valueOf(items[0]!, 'Jobs')).toBe('15 jobs');
    expect(valueOf(items[0]!, 'Last checked')).toBe('less than a minute ago');
  });

  it('AC-11: sends nothing while the tab is hidden, and 1 request at once when it is back', async () => {
    const { fetchMock } = await openAtNow([checked(1)]);

    setVisibility('hidden');
    await tick(5 * MINUTE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await tick();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('AC-11: a failed reload keeps the list with a notice, until a reload works', async () => {
    const { api } = await openAtNow([checked(1)]);
    const notice = 'We couldn’t reload your watches. This list may be out of date.';
    api.answer = async () => new Response(null, { status: 500 });
    expect(screen.queryByText(notice)).toBeNull();

    // Past the 90-minute limit: old data must not turn into "Checks delayed", but its age still counts.
    await tick(2 * HOUR);

    expect(screen.getByRole('status').textContent).toBe(notice);
    const item = screen.getByRole('listitem');
    expect(item.textContent).toContain('Working');
    expect(valueOf(item, 'Last checked')).toBe('2 hours ago');

    api.answer = async () => Response.json([checked(1)]);
    await tick(MINUTE);

    expect(screen.queryByText(notice)).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('AC-24: a reload that answers 401 opens /sign-in and drops the list', async () => {
    const { api } = await openAtNow([checked(1)]);
    api.answer = async () => new Response(null, { status: 401 });

    await tick(MINUTE);

    expect(router.replace).toHaveBeenCalledWith('/sign-in');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
