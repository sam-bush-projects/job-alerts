/**
 * Spec: docs/specs/retro-collect-complete.md (slice 1: AC-1 to AC-4).
 *
 * The CLI reads everything through `gh api` GET requests; `./fake-gh.ts` answers them.
 */
import { describe, expect, it } from 'vitest';
import { run } from './cli.ts';
import { fakeGh, restCommit, restPull, type FakeData, type ListName } from './fake-gh.ts';

const ARGV = ['--since', '2026-12-21', '--until', '2026-12-27'];

const many = <T>(count: number, make: (n: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i + 1));

const rows = (stdout: string): string[] => stdout.split('\n').filter((l) => l.startsWith('| [#'));

/** The PR numbers of the table rows, ascending. */
const listedNumbers = (stdout: string): number[] =>
  rows(stdout)
    .map((l) => Number(/\[#(\d+)\]/.exec(l)?.[1]))
    .sort((a, b) => a - b);

// | PR | Title | Agent | Human | Rounds (blocking) | CI failures | Core lines | Flags |
const cells = (stdout: string): string[] => (rows(stdout)[0] ?? '').split('|').map((c) => c.trim());

/** One PR whose commits, comments, files and runs each need a second page. */
function longPr(): FakeData {
  return {
    pulls: [restPull(1)],
    commits: {
      1: [
        ...many(100, (n) => restCommit(`c${n}`)),
        restCommit('c101', 'tweak by hand', 'sam@example.com'),
      ],
    },
    comments: {
      1: [
        ...many(100, (n) => ({ user: { login: 'sbush92' }, body: `note ${n}` })),
        {
          user: { login: 'github-actions[bot]' },
          body: '## Review: late\n\n**Verdict:** changes requested',
        },
      ],
    },
    files: { 1: many(101, (n) => ({ filename: `src/f${n}.ts`, additions: 1, deletions: 0 })) },
    runs: many(101, (n) => ({
      name: 'CI',
      conclusion: n === 101 ? 'failure' : 'success',
      head_branch: 'feat/pr-1',
      head_sha: 'c1',
    })),
  };
}

describe('retro-collect-complete', () => {
  it('AC-1: 127 merged PRs over two pages are all listed, with nothing on stderr', async () => {
    const { gh } = fakeGh({ pulls: many(127, (n) => restPull(n)) });
    const result = await run(ARGV, gh);

    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout.split('\n')[0]).toContain('127 merged PRs');
    expect(listedNumbers(result.stdout)).toEqual(many(127, (n) => n));
  });

  it('AC-1: exactly 100 merged PRs are all listed, with no limit warning', async () => {
    const { gh } = fakeGh({ pulls: many(100, (n) => restPull(n)) });
    const result = await run(ARGV, gh);

    expect(result.stderr).toBe('');
    expect(rows(result.stdout)).toHaveLength(100);
  });

  it.each([
    ['commits: the 101st, by hand, is counted', 3, '100'],
    ['commits: the 101st raises the human commits', 4, '1'],
    ['comments: the 101st is a blocking review round', 5, '1 (1)'],
    ['runs: the 101st failed', 6, '1'],
    ['files: all 101 add to core lines', 7, '101'],
  ])('AC-1: second page of %s', async (_name, column, expected) => {
    const { gh } = fakeGh(longPr());
    const result = await run(ARGV, gh);

    expect(result.code, result.stderr).toBe(0);
    expect(cells(result.stdout)[column]).toBe(expected);
  });

  it('AC-2: every gh call is `api` and one path, so a plain GET', async () => {
    const { gh, calls } = fakeGh(longPr());
    const result = await run(ARGV, gh);

    expect(result.code, result.stderr).toBe(0);
    expect(calls.length).toBeGreaterThan(0);
    // No flags at all: `-X` sets a method, and a field or `--input` turns `gh api` into a POST.
    for (const call of calls) expect(call).toEqual(['api', expect.stringMatching(/^repos\//)]);
  });

  it('AC-3: lists PRs merged from the first to the last second of the range, and no others', async () => {
    const { gh } = fakeGh({
      pulls: [
        restPull(1, { mergedAt: '2026-12-20T23:59:59Z' }),
        restPull(2, { mergedAt: '2026-12-21T00:00:00Z' }),
        restPull(3, { mergedAt: '2026-12-27T23:59:59Z' }),
        restPull(4, { mergedAt: '2026-12-28T00:00:00Z' }),
        restPull(5, { mergedAt: null }),
      ],
    });
    const result = await run(ARGV, gh);

    expect(result.code, result.stderr).toBe(0);
    expect(listedNumbers(result.stdout)).toEqual([2, 3]);
    expect(result.stdout.split('\n')[0]).toContain('2 merged PRs');
  });

  it.each<ListName>(['pulls', 'commits', 'comments', 'files', 'runs'])(
    'AC-4: a failing second page of %s exits 1 with no output',
    async (list) => {
      const data = longPr();
      data.pulls = many(101, (n) => restPull(n));
      const { gh } = fakeGh(data, (r) => r.list === list && r.params.get('page') === '2');
      const result = await run(ARGV, gh);

      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/^gh failed:/);
      // The failure is the second page's, not an earlier one.
      expect(result.stderr).toContain(`HTTP 502 from the fake (${list})`);
      expect(result.stdout).toBe('');
    },
  );
});
