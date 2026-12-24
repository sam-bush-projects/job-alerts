import { readFileSync } from 'node:fs';
import type { NextConfig } from 'next';
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from 'next/constants.js';
import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config.ts';

const configFor = nextConfig as unknown as (
  phase: string,
  context: { defaultConfig: NextConfig },
) => NextConfig | Promise<NextConfig>;
const rewrites = async (phase: string) =>
  (await (await configFor(phase, { defaultConfig: {} })).rewrites?.()) ?? [];
const repoFile = (path: string) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

describe('watch-dashboard', () => {
  it('AC-27: in development the API prefixes and everything below them go to port 3001', async () => {
    const expected = ['auth', 'watches', 'unsubscribe', 'healthz'].map((prefix) => ({
      source: `/${prefix}/:path*`,
      destination: `http://localhost:3001/${prefix}/:path*`,
    }));

    const actual = await rewrites(PHASE_DEVELOPMENT_SERVER);

    expect(actual).toHaveLength(expected.length);
    expect(actual).toEqual(expect.arrayContaining(expected));
  });

  it.each([PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER])(
    'AC-27: there are 0 rewrites in %s',
    async (phase) => {
      expect(await rewrites(phase)).toEqual([]);
    },
  );

  it('AC-27: .env.example sets APP_URL to the web app', () => {
    expect(repoFile('.env.example')).toMatch(/^APP_URL=http:\/\/localhost:3000$/m);
  });

  it('AC-27: the root dev script starts the worker, the API and web', () => {
    const { scripts } = JSON.parse(repoFile('package.json')) as { scripts: { dev: string } };
    for (const app of ['worker', 'api', 'web']) {
      expect(scripts.dev).toContain(`--filter @job-alerts/${app}`);
    }
  });
});
