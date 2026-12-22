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
import { run, type Gh } from './cli.ts';
import { isCoreFile, prCoreLines } from './core-lines.ts';

const FIXTURES = join(import.meta.dirname, '../test-fixtures');
const viewWithFiles = readFileSync(join(FIXTURES, 'pr-view-files.json'), 'utf8');

const listed = (number: number, title: string) => ({
  number,
  title,
  url: `https://github.com/o/r/pull/${number}`,
  mergedAt: '2026-12-17T00:00:00Z',
  headRefName: `feat/pr-${number}`,
});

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
    const { files } = JSON.parse(viewWithFiles) as {
      files: { path: string; additions: number; deletions: number }[];
    };
    expect(prCoreLines(files)).toBe(40);
    expect(prCoreLines(undefined)).toBe('?');
    expect(prCoreLines([])).toBe('?');
  });

  it('AC-11: the CLI asks gh for files and the table has a Core lines column', async () => {
    const calls: string[][] = [];
    const gh: Gh = async (args) => {
      calls.push(args);
      if (args[0] === 'pr' && args[1] === 'list') {
        return JSON.stringify([listed(51, 'feat: sized change'), listed(52, 'feat: no stats')]);
      }
      if (args[0] === 'pr' && args[1] === 'view') {
        if (args[2] === '51') return viewWithFiles;
        return JSON.stringify({
          commits: [{ oid: 'n1', messageHeadline: 'feat: no stats', messageBody: '' }],
          comments: [],
        });
      }
      if (args[0] === 'run') return '[]';
      throw new Error(`unexpected gh call: ${args.join(' ')}`);
    };
    const result = await run(['--since', '2026-12-17', '--until', '2026-12-17'], gh);
    expect(result.code, result.stderr).toBe(0);

    const views = calls.filter((c) => c[0] === 'pr' && c[1] === 'view');
    expect(views).toHaveLength(2);
    for (const view of views) {
      expect(view[view.indexOf('--json') + 1]?.split(',')).toContain('files');
    }

    const lines = result.stdout.split('\n');
    const header = lines.find((l) => l.trim().startsWith('|') && /\bPR\b/.test(l)) ?? '';
    const column = cells(header).indexOf('Core lines');
    expect(column, 'the table has a Core lines column').toBeGreaterThanOrEqual(0);
    const cell = (title: string) => cells(lines.find((l) => l.includes(title)) ?? '')[column];
    expect(cell('feat: sized change')).toBe('40');
    expect(cell('feat: no stats')).toBe('?');
  });
});
