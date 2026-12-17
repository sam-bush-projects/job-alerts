/**
 * Spec: docs/specs/agent-commits.md (AC-1 to AC-3).
 *
 * A commit is an agent commit when any of its `authors[].email` is in `AGENT_AUTHORS`
 * (`src/collect.ts`, compared ignoring case) or its body has a `Co-Authored-By: Claude` trailer.
 */
import { describe, expect, it } from 'vitest';
import { run } from './cli.ts';
import { summarizePr, type PrCommit, type PrData } from './collect.ts';

const AGENT = { name: 'Claude', email: 'noreply@anthropic.com' };
const HUMAN = { name: 'Sam', email: 'sam@example.com' };

function pr(commits: PrCommit[]): PrData {
  return {
    number: 1,
    title: 'feat: thing',
    url: 'https://github.com/o/r/pull/1',
    mergedAt: '2026-12-17T00:00:00Z',
    headRefName: 'feat/thing',
    commits,
    comments: [],
    runs: [],
  };
}

const commit = (oid: string, authors?: PrCommit['authors'], messageBody = ''): PrCommit => ({
  oid,
  messageHeadline: `feat: ${oid}`,
  messageBody,
  ...(authors ? { authors } : {}),
});

describe('agent-commits', () => {
  it('AC-1: an author-only agent commit counts as an agent commit, with no human-commits flag', () => {
    const summary = summarizePr(pr([commit('a1', [AGENT])]));
    expect(summary.agentCommits).toBe(1);
    expect(summary.humanCommits).toBe(0);
    expect(summary.flags).not.toContain('human-commits');
  });

  it('AC-2: the trailer still counts; neither is human; the email ignores case', () => {
    const trailer = commit('t1', [HUMAN], 'Co-Authored-By: Claude <noreply@anthropic.com>');
    const human = commit('h1', [HUMAN]);
    const upper = commit('u1', [{ name: 'Claude', email: 'NoReply@Anthropic.com' }]);
    const summary = summarizePr(pr([trailer, human, upper]));
    expect(summary.agentCommits).toBe(2);
    expect(summary.humanCommits).toBe(1);
    expect(summary.flags).toContain('human-commits');
    expect(summarizePr(pr([commit('n1')])).humanCommits).toBe(1);
  });

  it('AC-3: the CLI asks gh for commit authors and counts an author-only agent commit', async () => {
    const calls: string[][] = [];
    const gh = async (args: string[]): Promise<string> => {
      calls.push(args);
      if (args[0] === 'pr' && args[1] === 'list') {
        return JSON.stringify([
          {
            number: 7,
            title: 'feat: author only',
            url: 'https://github.com/o/r/pull/7',
            mergedAt: '2026-12-17T00:00:00Z',
            headRefName: 'feat/author-only',
          },
        ]);
      }
      if (args[0] === 'pr' && args[1] === 'view') {
        return JSON.stringify({
          commits: [
            {
              oid: 'c1',
              messageHeadline: 'feat: author only',
              messageBody: '',
              authors: [{ name: 'Claude', email: 'noreply@anthropic.com', login: '' }],
            },
          ],
          comments: [],
        });
      }
      if (args[0] === 'run') return '[]';
      throw new Error(`unexpected gh call: ${args.join(' ')}`);
    };
    const result = await run(['--since', '2026-12-17', '--until', '2026-12-17'], gh);
    expect(result.code).toBe(0);
    const view = calls.find((c) => c[0] === 'pr' && c[1] === 'view') ?? [];
    expect(view[view.indexOf('--json') + 1]?.split(',')).toContain('commits');
    const row = result.stdout.split('\n').find((l) => l.includes('feat: author only')) ?? '';
    const cells = row.split('|').map((c) => c.trim());
    // | PR | Title | Agent commits | Human commits | ...
    expect(cells[3]).toBe('1');
    expect(cells[4]).toBe('0');
  });
});
