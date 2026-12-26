// @vitest-environment jsdom
import type { Watch } from '@job-alerts/shared';
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../app/providers.tsx';
import { Dashboard } from './dashboard.tsx';
import { parseKeywords } from './keywords.ts';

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

const isChange = (init?: RequestInit) => ['PATCH', 'DELETE'].includes(init?.method ?? '');

/** The app's requests use relative URLs; anything but GET (or a given POST or change) fails. */
function stubApi(
  respond: () => Promise<Response>,
  post?: () => Promise<Response>,
  change?: () => Promise<Response>,
) {
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    if (post && input === '/watches' && init?.method === 'POST') return post();
    if (change && isChange(init)) return change();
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
  checked(8, { status: 'unsupported' }),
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
  ['Not supported yet', "We don't support this site yet. We'll try again once a day."],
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
  const api = {
    answer: async () => Response.json(watches),
    post: async () => Response.json(added(), { status: 201 }),
    change: async () => new Response(null, { status: 204 }),
  };
  const fetchMock = stubApi(
    () => api.answer(),
    () => api.post(),
    () => api.change(),
  );
  open();
  await tick();
  return { api, fetchMock, items: screen.queryAllByRole('listitem') };
}

/** The text under a term such as "Last checked" in one watch's item. */
const valueOf = (item: HTMLElement, term: string) =>
  within(item).getByText(term, { selector: 'dt' }).nextElementSibling?.textContent;

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

const NEW_URL = 'https://example.com/new';
const added = () => checked(9, { lastCheckedAt: null }, { url: NEW_URL, createdAt: ago(0) });
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const addButton = () => screen.getByRole('button', { name: 'Add watch' });
const FIELDS = ['Careers page URL', 'Include keywords', 'Exclude keywords'] as const;
const typed = () => FIELDS.map((label) => field(label).value);

/** Fills the add form, presses "Add watch" and lets the answer arrive. */
async function add(url = NEW_URL, include = '', exclude = '') {
  for (const [index, value] of [url, include, exclude].entries()) {
    fireEvent.change(field(FIELDS[index]!), { target: { value } });
  }
  addButton().focus();
  fireEvent.click(addButton());
  await tick();
}

const posts = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([, init]) => ({
      type: new Headers(init!.headers).get('content-type'),
      body: JSON.parse(String(init!.body)) as unknown,
    }));

const links = () => screen.queryAllByRole('link').map((link) => link.textContent);

const describedBy = (input: HTMLElement) =>
  (input.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent);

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
      ...Array<string>(7).fill('14 jobs when last read'),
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

  it.each([
    ['both lists', 'engineer, designer', 'intern', ['engineer', 'designer'], ['intern']],
    ['no keywords', '', '', [], []],
    ['blank entries', 'engineer, ,', ' , ', ['engineer'], []],
  ])('AC-12: with %s, sends 1 POST and lists the new watch first', async (...row) => {
    const [, include, exclude, sentInclude, sentExclude] = row;
    const { fetchMock } = await openAtNow([checked(1)]);

    await add(NEW_URL, include, exclude);

    expect(posts(fetchMock)).toEqual([
      {
        type: 'application/json',
        body: { url: NEW_URL, include: sentInclude, exclude: sentExclude },
      },
    ]);
    expect(links()).toEqual([NEW_URL, checked(1).url]);
    expect(screen.getAllByRole('listitem')[0]!.textContent).toContain('First check due');
    expect(typed()).toEqual(['', '', '']);
    expect(screen.getByRole('status').textContent).toBe(`Added ${NEW_URL}.`);
    expect(document.activeElement).toBe(addButton());
  });

  it('AC-12: adds the first watch to an empty list, keeping focus on the submitting field', async () => {
    await openAtNow([]);
    fireEvent.change(field('Careers page URL'), { target: { value: NEW_URL } });
    field('Careers page URL').focus();

    fireEvent.submit(field('Careers page URL').form!);
    await tick();

    expect(links()).toEqual([NEW_URL]);
    expect(screen.queryByText(/You have no watches yet/)).toBeNull();
    expect(document.activeElement).toBe(field('Careers page URL'));
  });

  it('AC-12: a GET that started before the 201 does not remove the new watch', async () => {
    const { api } = await openAtNow([checked(1)]);
    const late = Promise.withResolvers<Response>();
    api.answer = () => late.promise;
    await tick(MINUTE);
    api.answer = async () => Response.json([added(), checked(1)]);

    await add();
    late.resolve(Response.json([checked(1)]));
    await tick();

    expect(links()).toEqual([NEW_URL, checked(1).url]);
  });

  it('AC-12: lists the watch once when a reload brought it before the 201', async () => {
    const { api } = await openAtNow([checked(1)]);
    const post = Promise.withResolvers<Response>();
    api.post = () => post.promise;
    await add(NEW_URL, 'engineer');
    api.answer = async () => Response.json([added(), checked(1)]);
    await tick(MINUTE);
    // The reload leaves the form alone.
    expect(typed()).toEqual([NEW_URL, 'engineer', '']);

    post.resolve(Response.json(added(), { status: 201 }));
    await tick();

    expect(links()).toEqual([NEW_URL, checked(1).url]);
  });

  it('AC-12: keeps the out-of-date notice when the last reload had failed', async () => {
    const { api } = await openAtNow([checked(1)]);
    api.answer = async () => new Response(null, { status: 500 });
    await tick(MINUTE);

    await add();

    expect(links()).toEqual([NEW_URL, checked(1).url]);
    expect(screen.getByRole('status').textContent).toMatch(/may be out of date/);
  });

  it('AC-12: keeps the load time, so an add does not make another watch look delayed', async () => {
    const { api } = await openAtNow([checked(1, { lastCheckedAt: ago(89 * MINUTE) })]);
    // The reload a minute in never lands, so the list is still the one loaded at NOW.
    api.answer = () => new Promise<Response>(() => {});
    await tick(MINUTE + 5 * SECOND);

    await add();

    expect(screen.getAllByRole('listitem')[1]!.textContent).toContain('Working');
  });

  const URL_RULE = 'Enter a web address that starts with http:// or https://.';
  const KEYWORD_RULE = 'Each keyword needs a letter or digit, and at most 50 characters.';
  const tooMany = Array.from({ length: 21 }, (_, n) => `k${n}`).join(',');

  it.each([
    [0, 'ftp://example.com/jobs', URL_RULE],
    [0, 'example.com/jobs', URL_RULE],
    [0, 'https://sam:pw@example.com/jobs', 'Leave out the username and password.'],
    [0, `https://example.com/${'a'.repeat(2048)}`, 'This address is too long.'],
    [1, tooMany, 'Use at most 20 keywords.'],
    [2, tooMany, 'Use at most 20 keywords.'],
    [1, '+++', KEYWORD_RULE],
    [2, 'a'.repeat(51), KEYWORD_RULE],
  ])('AC-13: field %i with bad value %s sends nothing and takes focus', async (at, value, text) => {
    const { fetchMock } = await openAtNow([checked(1)]);
    const values: [string, string, string] = [NEW_URL, '', ''];
    values[at] = value;

    await add(...values);

    const bad = field(FIELDS[at]!);
    expect(posts(fetchMock)).toEqual([]);
    expect(bad.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(bad)).toContain(text);
    expect(document.activeElement).toBe(bad);
  });

  it('AC-13: shows every bad field its error and focuses the first', async () => {
    await openAtNow([checked(1)]);

    await add('nope', tooMany, '+++');

    expect(describedBy(field('Careers page URL'))).toContain(URL_RULE);
    expect(describedBy(field('Include keywords'))).toEqual(
      expect.arrayContaining([
        'Separate keywords with commas. Leave empty to match every job.',
        'Use at most 20 keywords.',
      ]),
    );
    expect(describedBy(field('Exclude keywords'))).toEqual(
      expect.arrayContaining(['Jobs with any of these are left out.', KEYWORD_RULE]),
    );
    expect(document.activeElement).toBe(field('Careers page URL'));
  });

  const failed = 'The watch wasn’t added. Try again.';
  it.each([
    [
      'answers 409',
      async () => Response.json({ error: { code: 'watch_limit_reached' } }, { status: 409 }),
      'You can have at most 20 watches.',
    ],
    ['answers 500', async () => new Response(null, { status: 500 }), failed],
    ['cannot be reached', async () => Promise.reject(new TypeError('fetch failed')), failed],
  ])('AC-14: when the API %s, says so and keeps the text', async (_case, respond, text) => {
    const { api, fetchMock } = await openAtNow([checked(1)]);
    api.post = respond;

    await add(NEW_URL, 'engineer', 'intern');

    expect(screen.getByRole('alert').textContent).toBe(text);
    expect(typed()).toEqual([NEW_URL, 'engineer', 'intern']);
    expect(links()).toEqual([checked(1).url]);

    // The next submit clears the alert, and a second press while it is open sends nothing.
    api.post = () => new Promise<Response>(() => {});
    fireEvent.click(addButton());
    await tick();
    fireEvent.click(addButton());
    await tick();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(posts(fetchMock)).toHaveLength(2);
    expect(addButton().getAttribute('aria-disabled')).toBe('true');
    expect(addButton().hasAttribute('disabled')).toBe(false);
  });

  it('AC-14: when only the answer is lost, reloads at once and shows the watch once', async () => {
    const { api } = await openAtNow([checked(1)]);
    api.post = async () => Promise.reject(new TypeError('fetch failed'));
    api.answer = async () => Response.json([added(), checked(1)]);

    await add();

    expect(screen.getByRole('alert').textContent).toBe(failed);
    expect(links()).toEqual([NEW_URL, checked(1).url]);
  });

  it('AC-26: an add that answers 401 opens /sign-in', async () => {
    const { api } = await openAtNow([checked(1)]);
    api.post = async () => new Response(null, { status: 401 });

    await add();

    expect(router.replace).toHaveBeenCalledWith('/sign-in');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  /** The PATCH and DELETE requests sent, with what each carried. */
  const changes = (fetchMock: ReturnType<typeof stubApi>) =>
    fetchMock.mock.calls
      .filter(([, init]) => isChange(init))
      .map(([url, init]) => ({
        request: `${init!.method} ${String(url)}`,
        type: new Headers(init!.headers).get('content-type'),
        body: init!.body ? (JSON.parse(String(init!.body)) as unknown) : undefined,
      }));
  const patch = (id: string, body: object) => ({
    request: `PATCH /watches/${id}`,
    type: 'application/json',
    body,
  });
  const deletion = (id: string) => ({
    request: `DELETE /watches/${id}`,
    type: null,
    body: undefined,
  });

  const tagged = () => checked(1, {}, { include: ['engineer'], exclude: ['intern'] });
  const button = (scope: HTMLElement, name: string) =>
    within(scope).getByRole<HTMLButtonElement>('button', { name });
  const input = (item: HTMLElement, label: string) =>
    within(item).getByLabelText<HTMLInputElement>(label);
  const keywords = (item: HTMLElement) =>
    within(item)
      .getAllByRole('definition')
      .slice(0, 2)
      .map((dd) => dd.textContent);
  const edited = (item: HTMLElement) =>
    ['Include keywords', 'Exclude keywords'].map((label) =>
      parseKeywords(input(item, label).value),
    );
  const fill = (item: HTMLElement, include: string, exclude: string) => {
    fireEvent.change(input(item, 'Include keywords'), { target: { value: include } });
    fireEvent.change(input(item, 'Exclude keywords'), { target: { value: exclude } });
  };
  const press = async (element: HTMLElement) => {
    element.focus();
    fireEvent.click(element);
    await tick();
  };
  /** Starts a reload that stays open, so that it can answer after a change. */
  async function startReload(api: { answer: () => Promise<Response> }, after: Watch[]) {
    const late = Promise.withResolvers<Response>();
    api.answer = () => late.promise;
    await tick(MINUTE);
    api.answer = async () => Response.json(after);
    return async (before: Watch[]) => {
      late.resolve(Response.json(before));
      await tick();
    };
  }

  it('AC-16: saves only the keywords and shows what the API answers', async () => {
    const saved = { ...tagged(), include: ['designer', 'writer'], exclude: [] };
    const { api, fetchMock, items } = await openAtNow([tagged()]);
    const item = items[0]!;
    api.change = async () => Response.json(saved);
    const answerLate = await startReload(api, [saved]);

    await press(button(item, 'Edit'));
    expect(document.activeElement).toBe(input(item, 'Include keywords'));
    expect(edited(item)).toEqual([['engineer'], ['intern']]);
    fill(item, 'designer, writer, ,', '');
    await press(button(item, 'Save'));
    await answerLate([tagged()]);

    expect(changes(fetchMock)).toEqual([
      patch(tagged().id, { include: ['designer', 'writer'], exclude: [] }),
    ]);
    expect(keywords(item)).toEqual(['designer, writer', 'None']);
    expect(within(item).queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(button(item, 'Edit'));
  });

  it('AC-16: a reload keeps the typed text, and cancel restores the old keywords', async () => {
    const { api, fetchMock, items } = await openAtNow([tagged()]);
    const item = items[0]!;
    await press(button(item, 'Edit'));
    fill(item, 'typed', 'text');
    const other = { ...tagged(), health: checked(1, { lastPostingCount: 15 }).health };
    api.answer = async () => Response.json([{ ...other, include: ['elsewhere'] }]);

    await tick(MINUTE);
    expect(valueOf(item, 'Jobs')).toBe('15 jobs');
    expect(edited(item)).toEqual([['typed'], ['text']]);
    await press(button(item, 'Cancel'));

    expect(changes(fetchMock)).toEqual([]);
    expect(keywords(item)).toEqual(['elsewhere', 'intern']);
    expect(document.activeElement).toBe(button(item, 'Edit'));
    await press(button(item, 'Edit'));
    expect(edited(item)).toEqual([['elsewhere'], ['intern']]);
  });

  it.each(['Include keywords', 'Exclude keywords'])(
    'AC-16: more than 20 in "%s" sends nothing and shows its error',
    async (label) => {
      const { fetchMock, items } = await openAtNow([tagged()]);
      const item = items[0]!;

      await press(button(item, 'Edit'));
      fireEvent.change(input(item, label), { target: { value: tooMany } });
      await press(button(item, 'Save'));

      const bad = input(item, label);
      expect(changes(fetchMock)).toEqual([]);
      expect(bad.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(bad)).toContain('Use at most 20 keywords.');
      expect(document.activeElement).toBe(bad);
    },
  );

  it.each<[string, (item: HTMLElement) => HTMLElement | null]>([
    ['moved to the add form', () => field('Careers page URL')],
    ['moved to that watch’s "Pause"', (item) => button(item, 'Pause')],
    ['nowhere', () => null],
  ])('AC-16: a slow save with focus %s steals it from no control', async (_where, target) => {
    const { api, items } = await openAtNow([tagged()]);
    const item = items[0]!;
    const answer = Promise.withResolvers<Response>();
    api.change = () => answer.promise;
    await press(button(item, 'Edit'));
    await press(button(item, 'Save'));

    const moved = target(item);
    if (moved) moved.focus();
    else (document.activeElement as HTMLElement).blur();
    answer.resolve(Response.json(tagged()));
    await tick();

    expect(within(item).queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(moved ?? button(item, 'Edit'));
  });

  it('AC-17: pauses, one request at a time, then resumes', async () => {
    const working = checked(1);
    const paused = { ...working, paused: true };
    const { api, fetchMock, items } = await openAtNow([working, checked(2)]);
    const item = items[0]!;
    const answer = Promise.withResolvers<Response>();
    api.change = () => answer.promise;
    const answerLate = await startReload(api, [paused, checked(2)]);
    const pause = button(item, 'Pause');

    await press(pause);
    await press(pause);
    for (const name of ['Edit', 'Delete']) {
      expect(button(item, name).getAttribute('aria-disabled')).toBe('true');
      await press(button(item, name));
    }
    expect(pause.getAttribute('aria-disabled')).toBe('true');
    expect(pause.hasAttribute('disabled')).toBe(false);
    expect(within(item).queryByRole('textbox')).toBeNull();
    expect(within(item).queryByRole('group')).toBeNull();
    expect(within(item).getByText('Working')).toBeDefined();
    expect(button(items[1]!, 'Pause').getAttribute('aria-disabled')).not.toBe('true');

    answer.resolve(Response.json(paused));
    await tick();
    await answerLate([working, checked(2)]);

    expect(changes(fetchMock)).toEqual([patch(working.id, { paused: true })]);
    expect(within(item).getByText('Paused')).toBeDefined();
    const resume = button(item, 'Resume');
    expect(resume.getAttribute('aria-disabled')).not.toBe('true');

    api.change = async () => Response.json(working);
    await press(resume);

    expect(changes(fetchMock)[1]).toEqual(patch(working.id, { paused: false }));
    expect(within(item).getByText('Working')).toBeDefined();
    expect(button(item, 'Pause')).toBeDefined();
  });

  it('AC-18: asks first, and cancelling sends nothing', async () => {
    const { fetchMock, items } = await openAtNow([checked(1)]);
    const item = items[0]!;

    await press(button(item, 'Delete'));

    const confirmation = within(item).getByRole('group');
    const named = `${confirmation.getAttribute('aria-label')} ${confirmation.textContent}`;
    expect(named).toContain(checked(1).url);
    expect(document.activeElement).toBe(button(confirmation, 'Cancel'));
    expect(changes(fetchMock)).toEqual([]);

    await press(button(confirmation, 'Cancel'));

    expect(changes(fetchMock)).toEqual([]);
    expect(within(item).queryByRole('group')).toBeNull();
    expect(document.activeElement).toBe(button(item, 'Delete'));
  });

  it('AC-18: confirming sends 1 DELETE and the watch stays gone', async () => {
    const { api, fetchMock, items } = await openAtNow([checked(1), checked(2)]);
    const answerLate = await startReload(api, [checked(2)]);

    await press(button(items[0]!, 'Delete'));
    await press(button(items[0]!, 'Delete watch'));
    await answerLate([checked(1), checked(2)]);

    expect(changes(fetchMock)).toEqual([deletion(checked(1).id)]);
    expect(links()).toEqual([checked(2).url]);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(`Deleted ${checked(1).url}.`);
    expect(document.activeElement).toBe(status);
  });

  it('AC-18: deleting a watch just added replaces its "Added" message', async () => {
    await openAtNow([]);
    await add();
    const item = screen.getByRole('listitem');

    await press(button(item, 'Delete'));
    await press(button(item, 'Delete watch'));

    expect(links()).toEqual([]);
    expect(screen.getByRole('status').textContent).toBe(`Deleted ${NEW_URL}.`);
    expect(screen.queryByText(`Added ${NEW_URL}.`)).toBeNull();
  });

  const ACTIONS = {
    edit: async (item: HTMLElement) => {
      await press(button(item, 'Edit'));
      fill(item, 'designer', '');
      await press(button(item, 'Save'));
    },
    pause: (item: HTMLElement) => press(button(item, 'Pause')),
    delete: async (item: HTMLElement) => {
      await press(button(item, 'Delete'));
      await press(button(item, 'Delete watch'));
    },
  };
  const EVERY_ACTION = ['edit', 'pause', 'delete'] as const;
  const gets = (fetchMock: ReturnType<typeof stubApi>) =>
    fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === 'GET').length;

  it.each(EVERY_ACTION)('AC-19: a 404 to %s reloads and says the watch is gone', async (action) => {
    const { api, fetchMock, items } = await openAtNow([tagged(), checked(2)]);
    api.change = async () => new Response(null, { status: 404 });
    api.answer = async () => Response.json([checked(2)]);

    await ACTIONS[action](items[0]!);

    expect(gets(fetchMock)).toBe(2);
    expect(links()).toEqual([checked(2).url]);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(`${tagged().url} no longer exists.`);
    expect(document.activeElement).toBe(status);
  });

  const FAILURES = {
    'a 500': async () => new Response(null, { status: 500 }),
    'no answer': async () => Promise.reject(new TypeError('fetch failed')),
  };

  it.each(
    EVERY_ACTION.flatMap((action) => [[action, 'a 500'] as const, [action, 'no answer'] as const]),
  )('AC-19: %s with %s leaves the watch unchanged and says so', async (action, failure) => {
    const { api, items } = await openAtNow([tagged()]);
    const item = items[0]!;
    api.change = FAILURES[failure];

    await ACTIONS[action](item);

    expect(within(item).getByRole('alert').textContent).toBe('The change wasn’t saved. Try again.');
    expect(links()).toEqual([tagged().url]);
    expect(within(item).getByText('Working')).toBeDefined();
    if (action === 'edit') {
      expect(edited(item)).toEqual([['designer'], []]);
      await press(button(item, 'Cancel'));
    }
    expect(keywords(item)).toEqual(['engineer', 'intern']);
    if (action === 'pause') {
      expect(button(item, 'Pause').getAttribute('aria-disabled')).not.toBe('true');
    }
  });

  it.each(EVERY_ACTION)('AC-25: a 401 to %s opens /sign-in and drops the list', async (action) => {
    const { api, fetchMock, items } = await openAtNow([tagged()]);
    api.change = async () => new Response(null, { status: 401 });

    const answerLate = await startReload(api, [tagged()]);
    await ACTIONS[action](items[0]!);
    await answerLate([tagged()]);
    await tick(SECOND);

    expect(router.replace).toHaveBeenCalledWith('/sign-in');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByRole('link')).toBeNull();
    expect(gets(fetchMock)).toBe(2);
  });

  describe('unsupported-sites', () => {
    const unsupported = (health: Partial<Watch['health']> = {}, changes: Partial<Watch> = {}) =>
      checked(
        1,
        { status: 'unsupported', lastSucceededAt: null, lastPostingCount: null, ...health },
        changes,
      );
    const textOf = (item: HTMLElement) => item.textContent.replaceAll('’', "'");

    it.each([0, 1])(
      'AC-5: an unsupported watch with %i failures shows "Not supported yet" and its help text',
      async (consecutiveFailures) => {
        const { items } = await openAtNow([unsupported({ consecutiveFailures })]);

        expect(items).toHaveLength(1);
        expect(textOf(items[0]!)).toContain('Not supported yet');
        expect(textOf(items[0]!)).toContain("We don't support this site yet.");
        expect(textOf(items[0]!)).not.toContain('Retrying');
      },
    );

    it('AC-5: a paused unsupported watch shows "Paused"', async () => {
      const { items } = await openAtNow([unsupported({}, { paused: true })]);

      expect(items).toHaveLength(1);
      expect(within(items[0]!).getByText('Paused')).toBeDefined();
      expect(textOf(items[0]!)).not.toContain('Not supported yet');
    });

    it('AC-7: an unsupported watch checked 23 hours ago says it is tried once a day', async () => {
      const { items } = await openAtNow([unsupported({ lastCheckedAt: ago(23 * HOUR) })]);

      expect(items).toHaveLength(1);
      expect(within(items[0]!).getByText('Not supported yet')).toBeDefined();
      expect(textOf(items[0]!)).toContain(
        "We don't support this site yet. We'll try again once a day.",
      );
      expect(textOf(items[0]!)).not.toContain('Checks delayed');
    });
  });
});

describe('platform-feeds', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    router.replace.mockClear();
    vi.unstubAllGlobals();
  });

  const SINGLE_JOB_MESSAGE = "This link is for one job. Paste the link to the company's job list.";
  const USERNAME_MESSAGE = 'Leave out the username and password.';
  const WHOLE_LIST_MESSAGE =
    "This watches the company's whole job list. Use keywords to narrow it.";
  const straight = (text: string | null | undefined) => text?.replaceAll('’', "'");
  const urlTexts = () => describedBy(field('Careers page URL')).map(straight);

  it.each([
    'https://boards.greenhouse.io/acme/jobs/4001001',
    'https://jobs.lever.co/acme/1a2b3c4d-0001-4a5b-8c9d-000000000001',
    'https://jobs.ashbyhq.com/acme/9f8e7d6c-0001-4b1a-9c2d-000000000001',
  ])('AC-18: submitting %s sends nothing and shows the single-job message', async (url) => {
    const { fetchMock } = await openAtNow([checked(1)]);

    await add(url);

    const bad = field('Careers page URL');
    expect(posts(fetchMock)).toEqual([]);
    expect(bad.getAttribute('aria-invalid')).toBe('true');
    expect(urlTexts()).toContain(SINGLE_JOB_MESSAGE);
    expect(urlTexts()).not.toContain(USERNAME_MESSAGE);
    expect(document.activeElement).toBe(bad);
  });

  it('AC-18: a username is reported before a single job', async () => {
    const { fetchMock } = await openAtNow([checked(1)]);
    const job = 'jobs.lever.co/acme/1a2b3c4d-0001-4a5b-8c9d-000000000001';

    for (const url of ['https://sam:pw@jobs.lever.co/acme', `https://sam:pw@${job}`]) {
      await add(url);
      expect(urlTexts()).toContain(USERNAME_MESSAGE);
      expect(urlTexts()).not.toContain(SINGLE_JOB_MESSAGE);
    }
    await add(`https://${job}`);

    expect(urlTexts()).toContain(SINGLE_JOB_MESSAGE);
    expect(urlTexts()).not.toContain(USERNAME_MESSAGE);
    expect(posts(fetchMock)).toEqual([]);
  });

  it('AC-19: only a filtered job-list link gets the whole-list message', async () => {
    const urls = [
      'https://jobs.lever.co/acme?team=Engineering',
      'https://jobs.lever.co/acme?utm_source=newsletter',
      'https://example.com/careers?team=Engineering',
      'https://jobs.lever.co/acme',
    ];

    const { items } = await openAtNow(urls.map((url, index) => checked(index + 1, {}, { url })));

    expect(items).toHaveLength(urls.length);
    expect(items.map((item) => straight(item.textContent)!.includes(WHOLE_LIST_MESSAGE))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });
});
