/**
 * Spec: docs/specs/vertical-slices.md (slice 4: AC-11; AC-13 is a live procedure).
 *
 * `src/core-lines.ts` exports `isCoreFile(path)` (the core-lines rule, shared with
 * `packages/harness/src/slice-size.ts`) and `prCoreLines(files)`: additions plus deletions of
 * core files, or `'?'` when the PR has no file stats.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from './cli.ts';
import { isCoreFile, prCoreLines } from './core-lines.ts';
import { fakeGh, restCommit, restPull, type RestFile } from './fake-gh.ts';

const FIXTURES = join(import.meta.dirname, '../test-fixtures');
const restFiles = JSON.parse(
  readFileSync(join(FIXTURES, 'pr-51-files.json'), 'utf8'),
) as RestFile[];

/** The cells of a Markdown table row, trimmed. */
const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

describe('vertical-slices', () => {
  it('AC-11: core lines leave out pnpm-lock.yaml, test-fixtures/ and migrations/meta/ lines; ? with no file stats', () => {
    expect(isCoreFile('src/a.ts')).toBe(true);
    expect(isCoreFile('pnpm-lock.yaml')).toBe(false);
    expect(isCoreFile('packages/x/test-fixtures/page.html')).toBe(false);
    expect(isCoreFile('packages/db/migrations/meta/0001_snapshot.json')).toBe(false);
    expect(isCoreFile('packages/db/migrations/0001_init.sql')).toBe(true);
    const files = restFiles.map(({ filename, additions, deletions }) => ({
      path: filename,
      additions,
      deletions,
    }));
    expect(prCoreLines(files)).toBe(40);
    expect(prCoreLines(undefined)).toBe('?');
    expect(prCoreLines([])).toBe('?');
  });

  it('AC-11: the CLI asks gh for files and the table has a Core lines column', async () => {
    const { gh, requests } = fakeGh({
      pulls: [
        restPull(51, { title: 'feat: sized change', mergedAt: '2026-12-17T00:00:00Z' }),
        restPull(52, { title: 'feat: no stats', mergedAt: '2026-12-17T00:00:00Z' }),
      ],
      commits: { 51: [restCommit('f1')], 52: [restCommit('n1')] },
      files: { 51: restFiles },
    });
    const result = await run(['--since', '2026-12-17', '--until', '2026-12-17'], gh);
    expect(result.code, result.stderr).toBe(0);

    const asked = requests.filter((r) => r.list === 'files').map((r) => r.pr);
    expect(asked.sort()).toEqual([51, 52]);

    const lines = result.stdout.split('\n');
    const header = lines.find((l) => l.trim().startsWith('|') && /\bPR\b/.test(l)) ?? '';
    const column = cells(header).indexOf('Core lines');
    expect(column, 'the table has a Core lines column').toBeGreaterThanOrEqual(0);
    const cell = (title: string) => cells(lines.find((l) => l.includes(title)) ?? '')[column];
    expect(cell('feat: sized change')).toBe('40');
    expect(cell('feat: no stats')).toBe('?');
  });
});
