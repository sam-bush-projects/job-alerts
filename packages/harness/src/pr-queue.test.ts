/** Spec: docs/specs/agent-queue.md (AC-1 to AC-3). `gh` is a fake: no network. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { run } from './pr-queue.ts';

const REPO = 'sam-bush-projects/job-alerts';
const SHA = '0123456789abcdef'.repeat(4);
const [ACTIONS, CODEQL] = [15368, 57789];

/** A check run; a higher `id` is a newer run. No conclusion means it is still running. */
const check = (id: number, name: string, conclusion: string | null = 'success', app = ACTIONS) => ({
  ...{ id, name, conclusion, app: { id: app } },
  status: conclusion ? 'completed' : 'in_progress',
});
const required = ['check', 'e2e', 'integration', 'migration-review'];

/** A PR that meets every condition, with the rules `main` has today. */
function readyPr() {
  const repo = { full_name: REPO, default_branch: 'main' };
  return {
    pr: {
      ...{ number: 7, node_id: 'PR_node7', state: 'open', draft: false },
      mergeable: true as boolean | null,
      auto_merge: null,
      head: { sha: SHA, repo: repo as typeof repo | null },
      base: { ref: 'main', repo },
    },
    rules: [
      ...['deletion', 'non_fast_forward', 'required_signatures'].map((type) => ({ type })),
      {
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: true,
          required_status_checks: required.map((context) => ({ context, integration_id: ACTIONS })),
        },
      },
      {
        type: 'code_scanning',
        parameters: { code_scanning_tools: [{ tool: 'CodeQL', alerts_threshold: 'errors' }] },
      },
      { type: 'code_quality', parameters: { severity: 'errors' } },
      { type: 'copilot_code_review', parameters: { review_on_push: false } },
      { type: 'merge_queue', parameters: { merge_method: 'SQUASH' } },
    ] as { type: string; parameters?: object }[],
    runs: [...required.map((name, i) => check(i + 1, name)), check(5, 'CodeQL', 'success', CODEQL)],
    statuses: [] as { context: string; state: string }[],
  };
}
type Data = ReturnType<typeof readyPr>;
type Edit = (data: Data) => void;
const pr =
  (fields: Partial<Data['pr']>): Edit =>
  (d) =>
    void Object.assign(d.pr, fields);
const runs =
  (...more: Data['runs']): Edit =>
  (d) =>
    void d.runs.push(...more);
const without =
  (name: string): Edit =>
  (d) =>
    void (d.runs = d.runs.filter((r) => r.name !== name));
const status =
  (state: string): Edit =>
  (d) =>
    void d.statuses.push({ context: 'deploy', state });
const fork = { full_name: 'x/job-alerts', default_branch: 'main' };
const approvalRule =
  (parameters: object): Edit =>
  (d) =>
    void d.rules.push({ type: 'pull_request', parameters });

/** Runs `pr:queue` on the ready PR after `edit`. The fake `gh` rejects any call it doesn't know. */
async function queue(
  edit: Edit = () => {},
  { argv = ['7', '--repo', REPO], env = {}, cwd = REPO_ROOT, failing = '' } = {},
) {
  const data = readyPr();
  edit(data);
  const writes: string[][] = [];
  const reply = (args: string[]): unknown => {
    // Anything but `gh api <path>` is a write: GraphQL, a method or a field.
    if (args.length !== 2 || args[0] !== 'api' || args[1] === 'graphql') {
      writes.push(args);
      expect(args.slice(0, 2)).toEqual(['api', 'graphql']);
      return { data: { enablePullRequestAutoMerge: { pullRequest: { number: 7 } } } };
    }
    const { pathname, searchParams } = new URL(args[1] ?? '', 'https://api.github.com/');
    const path = pathname.replace(`/repos/${REPO}/`, '');
    if (failing && path.endsWith(failing)) throw new Error('gh: Server Error (HTTP 502)');
    if (path === 'pulls/7') return data.pr;
    expect(searchParams.get('per_page'), args[1]).toBe('100');
    const page = Number(searchParams.get('page'));
    const slice = <T>(items: T[]) => items.slice((page - 1) * 100, page * 100);
    if (path === 'rules/branches/main') return slice(data.rules);
    if (path === `commits/${SHA}/check-runs`) return { check_runs: slice(data.runs) };
    // GitHub says `pending` when a commit has no statuses at all.
    if (path === `commits/${SHA}/status`)
      return { state: 'pending', statuses: slice(data.statuses) };
    throw new Error(`unexpected gh call: ${args.join(' ')}`);
  };
  const gh = async (args: string[]) => JSON.stringify(reply(args));
  return { ...(await run(argv, { gh, cwd, env })), writes };
}

function expectQueued(r: Awaited<ReturnType<typeof queue>>) {
  expect(r).toMatchObject({ code: 0, stderr: '' });
  const short = /^pr-queue: queued #7 at ([0-9a-f]{7,63})\n$/.exec(r.stdout)?.[1];
  expect(short && SHA.startsWith(short), r.stdout).toBe(true);
  expect(r.writes).toHaveLength(1);
  const write = r.writes[0]?.join(' ');
  const input = 'enablePullRequestAutoMerge(input: { pullRequestId: $id, expectedHeadOid: $oid })';
  for (const part of [input, 'id=PR_node7', `oid=${SHA}`]) expect(write).toContain(part);
}

function expectRefused(r: Awaited<ReturnType<typeof queue>>, ...reasons: RegExp[]) {
  expect(r).toMatchObject({ code: 1, writes: [] });
  const lines = `${r.stdout}${r.stderr}`.split('\n').filter(Boolean);
  expect(lines).toHaveLength(reasons.length);
  for (const line of lines) expect(line).toMatch(/^pr-queue: not queued: /);
  for (const reason of reasons) expect(lines.join('\n')).toMatch(reason);
}

describe('agent-queue', () => {
  it.each<[string, Edit]>([
    ['every condition met', () => {}],
    ['an older failed migration-review', runs(check(0, 'migration-review', 'failure'))],
    ['an older cancelled run listed last', runs(check(0, 'e2e', 'cancelled'))],
    ['neutral and skipped checks', runs(check(8, 'a', 'neutral'), check(9, 'b', 'skipped'))],
    ['a successful commit status', status('success')],
    ['no approval required', approvalRule({ required_approving_review_count: 0 })],
  ])('AC-1: queues a PR with %s', async (_name, edit) => expectQueued(await queue(edit)));

  it('AC-1: takes the repository from GITHUB_REPOSITORY without --repo', async () => {
    expectQueued(await queue(undefined, { argv: ['7'], env: { GITHUB_REPOSITORY: REPO } }));
  });

  it('AC-1: takes the repository from the origin remote without --repo', async () => {
    // Set inside git hooks, where they would point git at this repository instead.
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) vi.stubEnv(name, undefined);
    const cwd = mkdtempSync(join(tmpdir(), 'pr-queue-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd });
      const url = `https://github.com/${REPO}.git`;
      execFileSync('git', ['remote', 'add', 'origin', url], { cwd });
      expectQueued(await queue(undefined, { argv: ['7'], cwd }));
    } finally {
      vi.unstubAllEnvs();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('AC-1: package.json has the pr:queue script', () => {
    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(scripts['pr:queue']).toBe('node packages/harness/src/bin/pr-queue.ts');
  });

  it.each<[string, Edit, ...RegExp[]]>([
    ['closed', pr({ state: 'closed', mergeable: null }), /closed|not open/i],
    ['a draft', pr({ draft: true }), /draft/i],
    ['from a fork', (d) => void (d.pr.head.repo = fork), /fork/i],
    ['from a deleted fork', (d) => void (d.pr.head.repo = null), /fork/i],
    ['for another branch', (d) => void (d.pr.base.ref = 'release'), /default branch|targets/i],
    ['conflicting', pr({ mergeable: false }), /conflict/i],
    ['without a merge queue', (d) => void d.rules.pop(), /merge[ _]queue/i],
    ['in need of an approval', approvalRule({ required_approving_review_count: 1 }), /approv/i],
    ['in need of a code owner', approvalRule({ require_code_owner_review: true }), /approv/i],
    ['in need of a last approval', approvalRule({ require_last_push_approval: true }), /approv/i],
    [
      'in need of a named reviewer',
      approvalRule({ required_reviewers: [{ minimum_approvals: 1 }] }),
      /approv/i,
    ],
    ['a draft that conflicts', pr({ draft: true, mergeable: false }), /draft/i, /conflict/i],
  ])('AC-2: refuses a PR that is %s', async (_name, edit, ...reasons) => {
    expectRefused(await queue(edit), ...reasons);
  });

  it.each<[string, Edit, RegExp]>([
    ['a running check', runs(check(9, 'lint', null)), /lint/],
    ['a failed check that is not required', runs(check(9, 'lint', 'failure')), /lint/],
    ['a newest run that failed', runs(check(9, 'e2e', 'failure')), /e2e/],
    [
      'a newest failure listed first',
      (d) => void d.runs.unshift(check(9, 'e2e', 'failure')),
      /e2e/,
    ],
    [
      'a failure that only another app passed',
      runs(check(8, 'lint', 'failure'), check(9, 'lint', 'success', 9)),
      /lint/,
    ],
    ['a pending commit status', status('pending'), /deploy/],
    ['a failed commit status', status('failure'), /deploy/],
    ['a missing required check', without('integration'), /integration/],
    [
      'a required check from another app',
      (d) => void (d.runs[0] = check(1, 'check', 'success', 9)),
      /\bcheck\b.*(missing|required)|(missing|required).*\bcheck\b/i,
    ],
    ['no CodeQL check', without('CodeQL'), /CodeQL/],
    [
      'a failed check on page 2',
      (d) => {
        const passing = Array.from({ length: 95 }, (_, i) => check(i + 10, `job-${i}`));
        d.runs.push(...passing, check(200, 'lint', 'failure'));
      },
      /lint/,
    ],
  ])('AC-3: refuses on %s', async (_name, edit, named) => {
    expectRefused(await queue(edit), named);
  });

  // Safety: nothing is written when the state can't be read. Slice 2 fixes the codes and messages.
  it.each(['pulls/7', 'rules/branches/main', 'check-runs', '/status'])(
    'makes no write when reading %s fails',
    async (failing) => {
      const r = await queue(undefined, { failing });
      expect(r.writes).toEqual([]);
      expect(r.code).not.toBe(0);
    },
  );

  it('makes no write while GitHub has not worked out whether the PR conflicts', async () => {
    const r = await queue(pr({ mergeable: null }));
    expect(r.writes).toEqual([]);
    expect(r.code).not.toBe(0);
  });
});
