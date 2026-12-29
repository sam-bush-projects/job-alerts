import { expect, test } from '@playwright/test';

// The topics of the spec's "Privacy page" table.
const TOPICS = ['Stored', 'Used for', 'Shared', 'Cookie', 'Kept', 'Your ways'];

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
});
