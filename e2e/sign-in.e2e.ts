import { expect, test, type Page, type Route } from '@playwright/test';

// The API is mocked: the production build has no rewrites (see playwright.config.ts).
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

const signInHeading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Sign in' });
const signOutButton = (page: Page) => page.getByRole('button', { name: 'Sign out' });

/** A signed-in dashboard with 1 watch, and a sign-out that answers as `signOut` says. */
async function openDashboard(page: Page, signOut: (route: Route) => Promise<void>) {
  await page.route('**/watches', (route) => route.fulfill({ json: [watch] }));
  await page.route('**/auth/sign-out', signOut);
  await page.goto('/');
  await expect(page.getByRole('link', { name: WATCH_URL })).toBeVisible();
}

test.describe('watch-dashboard', () => {
  test('AC-6: a 401 opens /sign-in and shows no watch content', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (r) => r.url().endsWith('/watches') && sent.push(r.method()));
    await page.route('**/watches', (route) => route.fulfill({ status: 401, json: {} }));
    await page.route('**/before', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p>Before</p>' }),
    );
    // Remembers anything the dashboard showed on the way, however briefly.
    // A string, because the root tsconfig has no DOM types.
    await page.addInitScript(`
      new MutationObserver(() => {
        const text = document.body?.textContent ?? '';
        if (/couldn’t load|no watches yet/.test(text)) sessionStorage.setItem('leaked', 'yes');
      }).observe(document, { subtree: true, childList: true, characterData: true });
    `);
    await page.goto('/before');
    await page.goto('/');
    await expect(page).toHaveURL('/sign-in');
    await expect(signInHeading(page)).toBeVisible();
    await expect(page).toHaveTitle('Sign in – Job Alerts');
    await expect(page.getByLabel('Email address')).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    expect(await page.evaluate(`sessionStorage.getItem('leaked')`)).toBeNull();
    expect(sent).toEqual(['GET']);

    // The dashboard is replaced in the history, so Back doesn't bounce to /sign-in again.
    await page.goBack();
    await expect(page).toHaveURL('/before');
  });

  test('AC-7: signing out opens /sign-in and drops the loaded watches', async ({ page }) => {
    const signOuts: (string | null)[] = [];
    await openDashboard(page, async (route) => {
      signOuts.push(`${route.request().method()} ${route.request().postData() ?? ''}`);
      await route.fulfill({ status: 204 });
    });
    await page.evaluate('window.sameDocument = true');

    await signOutButton(page).click();

    await expect(page).toHaveURL('/sign-in');
    await expect(signInHeading(page)).toBeVisible();
    expect(signOuts).toEqual(['POST ']);

    // Held open: only data kept from before could show the watch now.
    let held = 0;
    await page.route('**/watches', () => {
      held += 1;
    });
    await page.goBack();

    await expect(page).toHaveURL('/');
    await expect.poll(() => held).toBeGreaterThan(0);
    await expect(page.getByText('Loading your watches')).toBeVisible();
    await expect(page.getByText(WATCH_URL)).toHaveCount(0);
    // Without a full page load, which would have emptied the cache by itself.
    expect(await page.evaluate('window.sameDocument')).toBe(true);
  });

  for (const [failure, fail] of [
    ['the API answers 500', (route: Route) => route.fulfill({ status: 500, json: {} })],
    ['the API cannot be reached', (route: Route) => route.abort()],
  ] as const) {
    test(`AC-7: when ${failure}, stays on / and says signing out failed`, async ({ page }) => {
      const release = Promise.withResolvers<void>();
      let signOuts = 0;
      await openDashboard(page, async (route) => {
        signOuts += 1;
        await release.promise;
        await fail(route);
      });

      await signOutButton(page).focus();
      await page.keyboard.press('Enter');
      await expect(signOutButton(page)).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Enter');
      await expect(signOutButton(page)).toBeFocused();
      release.resolve();

      const alert = page.getByRole('alert').filter({ hasText: 'sign you out' });
      await expect(alert).toHaveText('We couldn’t sign you out. Try again.');
      await expect(page).toHaveURL('/');
      await expect(page.getByRole('link', { name: WATCH_URL })).toBeVisible();
      await expect(signOutButton(page)).toBeFocused();
      expect(signOuts).toBe(1);
    });
  }
});
