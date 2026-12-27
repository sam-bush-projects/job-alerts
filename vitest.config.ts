import { defineConfig } from 'vitest/config';
import { networkGuard, workspaceProjects } from './vitest.workspace-projects.ts';

// Unit and fixture tiers: `pnpm test`. See docs/testing.md.
export default defineConfig({
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.int.test.ts'],
    setupFiles: [networkGuard],
    // Many harness tests start git, sh or node. The first start of a program can be slow
    // in CI: one test in the template took 8.6 s, over Vitest's 5 s default.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    projects: workspaceProjects(),
  },
});
