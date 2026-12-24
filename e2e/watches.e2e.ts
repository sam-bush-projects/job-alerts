import { expect, test, type Locator, type Page } from '@playwright/test';

// The API is mocked: the production build has no rewrites (see playwright.config.ts).
const health = {
  status: 'ok',
  consecutiveFailures: 0,
  lastCheckedAt: null,
  lastSucceededAt: null,
  lastChangedAt: null,
  lastPostingCount: null,
};

/** Presses Tab until `target` has the focus. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    if ((await target.and(page.locator(':focus')).count()) === 1) return;
  }
  await expect(target).toBeFocused();
}

test.describe('watch-dashboard', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const [kind, url] of [
    ['a short', 'https://example.com/careers'],
    ['a long', `https://example.com/careers/${'engineering'.repeat(20)}`],
  ] as const) {
    test(`AC-15: adds ${kind} URL by keyboard without sideways scroll`, async ({ page }) => {
      const sent: unknown[] = [];
      const watches: object[] = [];
      await page.route('**/watches', async (route) => {
        if (route.request().method() !== 'POST') return route.fulfill({ json: watches });
        sent.push(route.request().postDataJSON());
        const watch = {
          id: '0198a1b2-c3d4-7e5f-8a9b-000000000001',
          url,
          include: ['engineer'],
          exclude: ['intern'],
          paused: false,
          createdAt: new Date().toISOString(),
          health,
        };
        watches.push(watch);
        await route.fulfill({ status: 201, json: watch });
      });
      await page.goto('/');

      await tabTo(page, page.getByLabel('Careers page URL'));
      await page.keyboard.type(url);
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Include keywords')).toBeFocused();
      await page.keyboard.type('engineer');
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Exclude keywords')).toBeFocused();
      await page.keyboard.type('intern');
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Add watch' })).toBeFocused();
      await page.keyboard.press('Enter');

      const item = page.getByRole('listitem');
      await expect(item.getByRole('link', { name: url })).toBeVisible();
      await expect(item).toContainText('First check due');
      expect(sent).toEqual([{ url, include: ['engineer'], exclude: ['intern'] }]);
      // Against 390, not clientWidth: a mobile viewport widens to fit what overflows.
      expect(await page.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(390);
    });
  }
});
