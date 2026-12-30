/**
 * Spec: docs/specs/learning-loop.md (AC-1 to AC-5).
 *
 * Interfaces the implementer must provide (new dev-only package `@job-alerts/retro`, private;
 * it needs a package.json with a `typecheck` script and a `retro:collect` script, and the root
 * package.json needs `retro:collect` too. Vitest discovers the package automatically once it
 * has a package.json):
 *
 * `src/collect.ts` (pure):
 *   type PrData = { number, title, url, mergedAt, headRefName,
 *     commits: { oid, messageHeadline, messageBody, parents: number }[],   // parents = count
 *     comments: { author: string, body: string }[],
 *     runs: { workflowName: string, conclusion: string }[] }
 *   summarizePr(pr: PrData): PrSummary = { number, title, url, agentCommits, humanCommits,
 *     reviewRounds, blockingRounds, ciFailures, flags: string[] }
 *   flags: 'human-commits' | 'blocking-review' | 'ci-failures' | 'fix-follow-up' | 'limit-hit'
 *   renderSummary(prs: PrSummary[], range: { since, until }): string
 *     markdown: a totals line (contains the PR count and the word "PR"), then a table with one row
 *     per PR; flagged PRs first.
 *   Agent commit = messageBody contains `Co-Authored-By: Claude`; commits with parents >= 2 are ignored.
 *   Review round = comment by `github-actions[bot]` whose body starts with `## Review:`;
 *   blocking = body contains `**Verdict:** changes requested` (case-insensitive).
 *   CI failure = run with conclusion `failure` from workflow `CI` or `PR review` only.
 *   fix-follow-up = title starts with `fix`. limit-hit = blockingRounds >= 2 or ciFailures >= 2.
 *
 * `src/cli.ts`:
 *   run(argv: string[], gh: (args: string[]) => Promise<string>): Promise<{ code, stdout, stderr }>
 *   argv = `--since YYYY-MM-DD [--until YYYY-MM-DD]`. `gh` receives the args after the `gh` binary.
 *   The CLI tests answer its `gh api` requests with `./fake-gh.ts`
 *   (docs/specs/retro-collect-complete.md).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { run } from './cli.ts';
import { renderSummary, summarizePr, type PrData } from './collect.ts';
import {
  fakeGh,
  restPull,
  type FakeData,
  type RestComment,
  type RestCommit,
  type RestPull,
  type RestRun,
} from './fake-gh.ts';

const AGENT = 'Co-Authored-By: Claude Sonnet <noreply@anthropic.com>';
const bot = 'github-actions[bot]';

function pr(overrides: Partial<PrData> = {}): PrData {
  return {
    number: 1,
    title: 'feat: thing',
    url: 'https://github.com/o/r/pull/1',
    mergedAt: '2026-12-03T10:00:00Z',
    headRefName: 'feat/thing',
    commits: [],
    comments: [],
    runs: [],
    ...overrides,
  };
}

const commit = (oid: string, messageBody: string, parents = 1) => ({
  oid,
  messageHeadline: `commit ${oid}`,
  messageBody,
  parents,
});

describe('learning-loop', () => {
  it('AC-1: counts 2 agent commits and 1 human commit, ignores merges, flags the PR', () => {
    const summary = summarizePr(
      pr({
        commits: [
          commit('a', AGENT),
          commit('b', `body\n\n${AGENT}`),
          commit('c', 'done by hand'),
          commit('d', '', 2),
        ],
      }),
    );
    expect(summary.agentCommits).toBe(2);
    expect(summary.humanCommits).toBe(1);
    expect(summary.flags).toContain('human-commits');
  });

  it('AC-1: the Claude trailer is matched case-insensitively', () => {
    const summary = summarizePr(
      pr({ commits: [commit('a', 'Co-authored-by: Claude Sonnet <noreply@anthropic.com>')] }),
    );
    expect(summary.agentCommits).toBe(1);
    expect(summary.humanCommits).toBe(0);
  });

  it('AC-2: a review comment by github-actions (no [bot] suffix) counts as a round', () => {
    const summary = summarizePr(
      pr({
        comments: [
          { author: 'github-actions', body: '## Review: x\n\n**Verdict:** changes requested' },
        ],
      }),
    );
    expect(summary.reviewRounds).toBe(1);
    expect(summary.blockingRounds).toBe(1);
  });

  it('AC-2: 3 review rounds, 2 blocking, limit-hit; human comments are not rounds', () => {
    const summary = summarizePr(
      pr({
        comments: [
          { author: bot, body: '## Review: round 1\n\n**Verdict:** approve' },
          { author: bot, body: '## Review: round 2\n\n**Verdict:** Changes requested' },
          { author: bot, body: '## Review: round 3\n\n**Verdict:** changes requested' },
          { author: 'sbush92', body: '## Review: my own notes\n\n**Verdict:** changes requested' },
        ],
      }),
    );
    expect(summary.reviewRounds).toBe(3);
    expect(summary.blockingRounds).toBe(2);
    expect(summary.flags).toContain('blocking-review');
    expect(summary.flags).toContain('limit-hit');
  });

  it('AC-3: counts failed CI and PR review runs only, 2 failures is limit-hit', () => {
    const summary = summarizePr(
      pr({
        commits: [commit('a', AGENT)],
        runs: [
          { workflowName: 'CI', conclusion: 'failure', headSha: 'a' },
          { workflowName: 'PR review', conclusion: 'failure', headSha: 'a' },
          { workflowName: 'CI', conclusion: 'success', headSha: 'a' },
          { workflowName: 'CodeQL', conclusion: 'failure', headSha: 'a' },
        ],
      }),
    );
    expect(summary.ciFailures).toBe(2);
    expect(summary.flags).toContain('ci-failures');
    expect(summary.flags).toContain('limit-hit');
  });

  it('AC-3: a single CI failure is flagged but is not a limit hit', () => {
    const summary = summarizePr(
      pr({
        commits: [commit('a', AGENT)],
        runs: [{ workflowName: 'CI', conclusion: 'failure', headSha: 'a' }],
      }),
    );
    expect(summary.ciFailures).toBe(1);
    expect(summary.flags).toContain('ci-failures');
    expect(summary.flags).not.toContain('limit-hit');
  });

  it('AC-4: a clean PR has no flags', () => {
    const summary = summarizePr(
      pr({
        commits: [commit('a', AGENT)],
        comments: [{ author: bot, body: '## Review: ok\n\n**Verdict:** approve' }],
        runs: [{ workflowName: 'CI', conclusion: 'success', headSha: 'a' }],
      }),
    );
    expect(summary.flags).toEqual([]);
  });

  it('AC-4: a PR titled fix… is flagged as a fix follow-up', () => {
    const summary = summarizePr(
      pr({ title: 'fix: stop-check tests', commits: [commit('a', AGENT)] }),
    );
    expect(summary.flags).toContain('fix-follow-up');
  });

  it('AC-4: markdown has a totals line and both rows, flagged PR first', () => {
    const clean = summarizePr(
      pr({ number: 10, title: 'feat: clean one', commits: [commit('a', AGENT)] }),
    );
    const flagged = summarizePr(
      pr({
        number: 11,
        title: 'feat: flagged one',
        commits: [commit('b', AGENT), commit('c', 'by hand')],
      }),
    );
    const md = renderSummary([clean, flagged], { since: '2026-12-01', until: '2026-12-07' });
    const firstLine = md.split('\n').find((l) => l.trim() !== '') ?? '';
    expect(firstLine).toMatch(/\b2\b/);
    expect(firstLine).toMatch(/PR/);
    expect(md).toContain('feat: clean one');
    expect(md).toContain('feat: flagged one');
    expect(md.indexOf('feat: flagged one')).toBeLessThan(md.indexOf('feat: clean one'));
    expect(md).toContain('human-commits');
  });

  it('AC-4: a title with backslashes and pipes stays in one table cell', () => {
    const summary = summarizePr(pr({ number: 12, title: 'feat: a\\|b \\ c | d\\' }));
    const md = renderSummary([summary], { since: '2026-12-01', until: '2026-12-07' });
    const row = md.split('\n').find((l) => l.includes('[#12]')) ?? '';
    // Unescaped pipes are the cell borders: a row with 8 columns has 9.
    const borders = row.match(/(?<!\\)(?:\\\\)*\|/g) ?? [];
    expect(borders).toHaveLength(9);
    expect(row).toContain('feat: a\\\\\\|b \\\\ c \\| d\\\\');
  });

  describe('cli', () => {
    const fixture = <T>(name: string): T =>
      JSON.parse(readFileSync(join(import.meta.dirname, '../test-fixtures', name), 'utf8')) as T;

    function weekData(): FakeData {
      type Detail = { commits: RestCommit[]; comments: RestComment[] };
      const clean = fixture<Detail>('pr-41.json');
      const hook = fixture<Detail>('pr-42.json');
      return {
        pulls: fixture<RestPull[]>('pulls.json'),
        commits: { 41: clean.commits, 42: hook.commits },
        comments: { 41: clean.comments, 42: hook.comments },
        runs: fixture<{ workflow_runs: RestRun[] }>('runs.json').workflow_runs,
      };
    }

    it('AC-5: lists merged PRs for the date range, reads only, and prints the summary', async () => {
      const data = weekData();
      data.pulls.push(restPull(43, { title: 'feat: next week', mergedAt: '2026-12-08T00:00:00Z' }));
      const { gh, calls, requests } = fakeGh(data);
      const result = await run(['--since', '2026-12-01', '--until', '2026-12-07'], gh);
      expect(result.code, result.stderr).toBe(0);
      expect(requests.some((r) => r.list === 'pulls')).toBe(true);
      // The fake refuses any command but `gh api` and any method but GET.
      expect(calls.every((c) => c[0] === 'api')).toBe(true);
      expect(result.stdout).not.toContain('feat: next week');
      expect(result.stdout).toContain('feat: clean change');
      expect(result.stdout).toContain('fix: repair hook');
      expect(result.stdout.indexOf('fix: repair hook')).toBeLessThan(
        result.stdout.indexOf('feat: clean change'),
      );
    });

    const rowFor = (stdout: string, title: string): string =>
      stdout.split('\n').find((l) => l.startsWith('|') && l.includes(title)) ?? '';

    it('AC-1: through the CLI, a merge commit known by its headline is not a human commit', async () => {
      const { gh } = fakeGh(weekData());
      const result = await run(['--since', '2026-12-01', '--until', '2026-12-07'], gh);
      expect(rowFor(result.stdout, 'feat: clean change')).not.toBe('');
      expect(rowFor(result.stdout, 'feat: clean change')).not.toContain('human-commits');
      expect(rowFor(result.stdout, 'fix: repair hook')).toContain('human-commits');
    });

    it('AC-2: through the CLI, a github-actions review comment counts as a blocking round', async () => {
      const { gh } = fakeGh(weekData());
      const result = await run(['--since', '2026-12-01', '--until', '2026-12-07'], gh);
      expect(rowFor(result.stdout, 'fix: repair hook')).toContain('blocking-review');
      expect(rowFor(result.stdout, 'feat: clean change')).not.toContain('blocking-review');
    });

    describe('default range', () => {
      afterEach(() => vi.useRealTimers());

      it('AC-5: with no dates, the range is the 7 days before today, today excluded', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-07T09:30:00Z'));
        const { gh } = fakeGh({
          pulls: [
            restPull(1, { title: 'feat: day before', mergedAt: '2026-11-29T23:59:59Z' }),
            restPull(2, { title: 'feat: first day', mergedAt: '2026-11-30T00:00:00Z' }),
            restPull(3, { title: 'feat: last day', mergedAt: '2026-12-06T23:59:59Z' }),
            restPull(4, { title: 'feat: today', mergedAt: '2026-12-07T00:00:00Z' }),
          ],
        });
        const result = await run([], gh);
        expect(result.code, result.stderr).toBe(0);
        expect(result.stdout).toContain('from 2026-11-30 to 2026-12-06');
        expect(result.stdout).toContain('feat: first day');
        expect(result.stdout).toContain('feat: last day');
        expect(result.stdout).not.toContain('feat: day before');
        expect(result.stdout).not.toContain('feat: today');
      });
    });

    it.each([
      ['not a date', ['--since', 'yesterday']],
      ['impossible date', ['--since', '2026-13-45']],
      ['bad until', ['--since', '2026-12-01', '--until', '12/07/2026']],
    ])('AC-5: invalid input (%s) exits 2 with a message and calls no gh', async (_name, argv) => {
      const { gh, calls } = fakeGh(weekData());
      const result = await run(argv, gh);
      expect(result.code).toBe(2);
      expect(result.stderr.trim().length).toBeGreaterThan(0);
      expect(calls).toEqual([]);
    });
  });
});
