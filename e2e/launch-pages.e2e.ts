import { expect, test } from '@playwright/test';

// The topics of the spec's "Privacy page" table.
const TOPICS = ['Stored', 'Used for', 'Shared', 'Cookie', 'Kept', 'Your ways'];

const WATCH_URL = 'https://example.com/careers';
const watch = {
  id: '0198a1b2-c3d4-7e5f-8a9b-000000000001',
  url: WATCH_URL,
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

test.describe('launch-pages', () => {
  test('AC-2: /privacy needs no session, asks the API nothing and fits 390 pixels', async ({
    page,
  }) => {
    const sent: string[] = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (/^\/(watches|auth)/.test(pathname)) sent.push(`${request.method()} ${pathname}`);
    });
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/privacy');
    await page.waitForLoadState('networkidle');

    await expect(page).toHaveURL('/privacy');
    await expect(page).toHaveTitle('Privacy – Job Alerts');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    for (const topic of TOPICS) {
      await expect(page.getByRole('heading', { level: 2, name: topic, exact: true })).toBeVisible();
    }
    const changed = page.locator('time[datetime]');
    await expect(changed).toBeVisible();
    await expect(changed).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}/);
    expect(sent).toEqual([]);
    // A string, because the root tsconfig has no DOM types.
    expect(await page.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(390);
  });

  test('AC-8: deleting the account opens /sign-in and drops the loaded watches', async ({
    page,
  }) => {
    const deletes: string[] = [];
    await page.route('**/watches', (route) => route.fulfill({ json: [watch] }));
    await page.route('**/auth/account', async (route) => {
      deletes.push(route.request().method());
      await route.fulfill({ status: 204 });
    });
    await page.goto('/');
    await expect(page.getByRole('link', { name: WATCH_URL })).toBeVisible();
    // A string, because the root tsconfig has no DOM types.
    await page.evaluate('window.sameDocument = true');

    await page.getByRole('button', { name: 'Delete account', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, delete account' }).click();

    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    expect(deletes).toEqual(['DELETE']);

    // Held open: only data kept from before could show the watch now.
    let held = 0;
    await page.route('**/watches', () => {
      held += 1;
    });
    await page.goBack();

    await expect.poll(() => held).toBeGreaterThan(0);
    await expect(page.getByText('Loading your watches')).toBeVisible();
    await expect(page.getByText(WATCH_URL)).toHaveCount(0);
    // Without a full page load, which would have emptied the cache by itself.
    expect(await page.evaluate('window.sameDocument')).toBe(true);
  });
});
