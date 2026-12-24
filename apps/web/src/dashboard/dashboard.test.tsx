// @vitest-environment jsdom
import type { Watch } from '@job-alerts/shared';
import { onlineManager } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../app/providers.tsx';
import { Dashboard } from './dashboard.tsx';

// `Providers` reads the router, which exists only inside a running Next.js app.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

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

describe('watch-dashboard', () => {
  afterEach(() => {
    cleanup();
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
});
