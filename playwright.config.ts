import { defineConfig, devices } from '@playwright/test';

// End-to-end tier: `pnpm test:e2e`. See docs/testing.md.
// Focused flows only (sign-in, add watch, pause/delete), against a local web app
// with the API mocked or seeded. Not part of `pnpm check`. CI runs it in the `e2e` job
// (`.github/workflows/ci.yml`).
// Its own port, so a running `pnpm dev` (port 3000) is neither used nor in the way.
const WEB_URL = 'http://localhost:3100';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
  },
  // The production build has no API rewrites, so a request a test forgot to mock gets a 404
  // instead of reaching a local API.
  webServer: {
    command:
      'pnpm --filter @job-alerts/web build && pnpm --filter @job-alerts/web exec next start --hostname localhost --port 3100',
    url: WEB_URL,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile-chromium',
      use: { ...devices['Pixel 7'] },
    },
  ],
});
