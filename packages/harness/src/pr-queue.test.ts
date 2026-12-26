/** Specs: docs/specs/agent-queue.md (AC-1 to AC-4), review-verdicts.md (AC-14). `gh` is a fake. */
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
      auto_merge: null as object | null,
      user: { login: 'sbush92' },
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
    runs: [
      ...required.map((name, i) => check(i + 1, name)),
      check(5, 'CodeQL', 'success', CODEQL),
      ...[check(6, 'review'), check(7, 'review-verdicts')],
    ],
    statuses: [] as { context: string; state: string }[],
    /** Items `total_count` reports beyond those listed. */
    unlisted: { runs: 0, statuses: 0 },
    /** Set by a failing write so that the next read of the PR fails too. */
    prDown: false,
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

/** What GitHub does with a queue call: the response body, or a thrown `gh` error. */
type Call = (data: Data) => unknown;
const QUEUED = { data: { enablePullRequestAutoMerge: { pullRequest: { number: 7 } } } };
const PUT = `api -X PUT repos/${REPO}/pulls/7/ccr/auto_merge -f merge_method=`;

/** Runs `pr:queue` on the ready PR after `edit`. The fake `gh` rejects any call it doesn't know. */
async function queue(
  edit: Edit = () => {},
  {
    argv = ['7', '--repo', REPO],
    env = {},
    cwd = REPO_ROOT,
    failing = '',
    graphql = (() => QUEUED) as Call,
    put = (() => ({})) as Call,
  } = {},
) {
  const data = readyPr();
  edit(data);
  const writes: string[][] = [];
  let calls = 0;
  const reply = (args: string[]): unknown => {
    calls++;
    // Anything but `gh api <path>` is a write: GraphQL, a method or a field.
    if (args.length !== 2 || args[0] !== 'api' || args[1] === 'graphql') {
      writes.push(args);
      if (args[1] === 'graphql') return graphql(data);
      if (args.join(' ').startsWith(PUT)) return put(data);
      throw new Error(`unexpected gh write: ${args.join(' ')}`);
    }
    const { pathname, searchParams } = new URL(args[1] ?? '', 'https://api.github.com/');
    const path = pathname.replace(`/repos/${REPO}/`, '');
    if (failing && path.endsWith(failing)) throw new Error('gh: Server Error\n(HTTP 502)');
    if (path === 'pulls/7') {
      if (data.prDown) throw new Error('gh: cannot read the PR again');
      return data.pr;
    }
    expect(searchParams.get('per_page'), args[1]).toBe('100');
    const page = Number(searchParams.get('page'));
    const slice = <T>(items: T[]) => items.slice((page - 1) * 100, page * 100);
    if (path === 'rules/branches/main') return slice(data.rules);
    const { runs, statuses, unlisted } = data;
    if (path === `commits/${SHA}/check-runs`) {
      return { total_count: runs.length + unlisted.runs, check_runs: slice(runs) };
    }
    // GitHub says `pending` when a commit has no statuses at all.
    if (path === `commits/${SHA}/status`) {
      const total_count = statuses.length + unlisted.statuses;
      return { state: 'pending', total_count, statuses: slice(statuses) };
    }
    throw new Error(`unexpected gh call: ${args.join(' ')}`);
  };
  const gh = async (args: string[]) => JSON.stringify(reply(args));
  return { ...(await run(argv, { gh, cwd, env })), writes, calls };
}
type Result = Awaited<ReturnType<typeof queue>>;

/** The write attempts, in order: `graphql`, or the whole command for anything else. */
const tried = (r: Result) => r.writes.map((w) => (w[1] === 'graphql' ? 'graphql' : w.join(' ')));
const fails =
  (message: string): Call =>
  () => {
    throw new Error(message);
  };
const errors =
  (message: string): Call =>
  () => ({ errors: [{ message }] });
/** The head commit changes while the call is in flight. */
const moved =
  (call: Call): Call =>
  (d) => {
    d.pr.head = { ...d.pr.head, sha: 'f'.repeat(64) };
    return call(d);
  };
/** The call fails and so does every later read of the PR. */
const thenPrDown =
  (call: Call): Call =>
  (d) => {
    d.prDown = true;
    return call(d);
  };
const refused403 = fails('gh: GraphQL is not available in this session (HTTP 403)');

function expectError(r: Result, ...writes: string[]) {
  expect(r).toMatchObject({ code: 2, stdout: '' });
  expect(r.stderr).toMatch(/^pr-queue: [^\n]+\n$/);
  expect(tried(r)).toEqual(writes);
}

function expectQueued(r: Result) {
  expect(r).toMatchObject({ code: 0, stderr: '' });
  const short = /^pr-queue: queued #7 at ([0-9a-f]{7,63})\n$/.exec(r.stdout)?.[1];
  expect(short && SHA.startsWith(short), r.stdout).toBe(true);
  expect(r.writes).toHaveLength(1);
  const write = r.writes[0]?.join(' ');
  const input = 'enablePullRequestAutoMerge(input: { pullRequestId: $id, expectedHeadOid: $oid })';
  for (const part of [input, 'id=PR_node7', `oid=${SHA}`]) expect(write).toContain(part);
}

function expectRefused(r: Result, ...reasons: RegExp[]) {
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

  const anyApp: Edit = (d) =>
    void d.rules.push({
      type: 'required_status_checks',
      parameters: { required_status_checks: [{ context: 'lint' }] },
    });

  it('AC-3: any app satisfies a required check that names none', async () => {
    expectQueued(
      await queue((d) => {
        anyApp(d);
        runs(check(9, 'lint', 'success', 9))(d);
      }),
    );
  });

  it('AC-3: refuses when a required check that names no app is missing', async () => {
    expectRefused(await queue(anyApp), /lint/);
  });

  it.each(['SQUASH', 'REBASE'])(
    'AC-4: after a GraphQL 403, one ccr/auto_merge call with the %s queue method',
    async (method) => {
      const r = await queue((d) => void (d.rules.at(-1)!.parameters = { merge_method: method }), {
        graphql: refused403,
      });
      expect(r).toMatchObject({ code: 0, stderr: '' });
      expect(r.stdout).toBe(`pr-queue: queued #7 at ${SHA.slice(0, 7)}\n`);
      expect(tried(r)).toEqual(['graphql', `${PUT}${method.toLowerCase()}`]);
    },
  );

  it('AC-4: does not fall back on an errors body that only mentions HTTP 403', async () => {
    const r = await queue(undefined, { graphql: errors('Resource refused (HTTP 403)') });
    expectError(r, 'graphql');
  });

  const stale = 'Head sha was not up to date';
  it.each<[string, Call, Call | undefined, string[]]>([
    ['after a GraphQL 403', moved(refused403), undefined, ['graphql']],
    ['and GraphQL fails', moved(fails(`gh: ${stale}`)), undefined, ['graphql']],
    ['and GraphQL returns errors', moved(errors(stale)), undefined, ['graphql']],
    [
      'and the PUT fails with a 4xx',
      refused403,
      moved(fails(`gh: ${stale} (HTTP 409)`)),
      ['graphql', `${PUT}squash`],
    ],
  ])('AC-4: reports a changed head commit %s', async (_name, graphql, put, writes) => {
    const r = await queue(undefined, { graphql, put });
    expect(r).toMatchObject({ code: 1, stderr: '' });
    expect(r.stdout).toBe('pr-queue: not queued: head commit changed while checking\n');
    expect(tried(r)).toEqual(writes);
  });

  const already = 'Pull request is already in the merge queue';
  const autoMerge = pr({ auto_merge: { merge_method: 'squash' } });
  it.each<[string, Edit, Call | undefined, Call | undefined, string[]]>([
    ['auto-merge is on and the PR is ready', autoMerge, undefined, undefined, []],
    ['GraphQL fails as queued', () => {}, fails(`gh: ${already}`), undefined, ['graphql']],
    ['GraphQL returns it as an error', () => {}, errors(already), undefined, ['graphql']],
    [
      'the PUT fails as queued',
      () => {},
      refused403,
      fails(`gh: ${already} (HTTP 422)`),
      ['graphql', `${PUT}squash`],
    ],
  ])('AC-4: says already queued when %s', async (_name, edit, graphql, put, writes) => {
    const r = await queue(edit, { graphql, put });
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toBe('pr-queue: #7 is already queued or set to queue\n');
    expect(tried(r)).toEqual(writes);
  });

  it.each<[string, Edit, RegExp]>([
    ['a draft', pr({ draft: true }), /draft/],
    ['waiting on a check', runs(check(9, 'lint', null)), /lint/],
  ])('AC-4: auto-merge on %s needs a human to turn it off', async (_name, edit, reason) => {
    const r = await queue((d) => {
      autoMerge(d);
      edit(d);
    });
    expect(r).toMatchObject({ code: 1, stderr: '', writes: [] });
    const lines = r.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^pr-queue: not queued: /);
    expect(lines[0]).toMatch(reason);
    expect(lines[1]).toMatch(/^pr-queue: .*human must turn it off/i);
  });

  it.each(['pulls/7', 'rules/branches/main', 'check-runs', '/status'])(
    'AC-4: exits 2 with one line when reading %s fails',
    async (failing) => expectError(await queue(undefined, { failing })),
  );

  it.each<[string, Edit]>([
    ['fewer check runs than total_count', (d) => void (d.unlisted.runs = 1)],
    ['fewer statuses than total_count', (d) => void (d.unlisted.statuses = 1)],
    ['unknown mergeability', pr({ mergeable: null })],
    ['unknown mergeability with auto-merge on', pr({ mergeable: null, auto_merge: {} })],
  ])('AC-4: exits 2 without a write on %s', async (_name, edit) => {
    expectError(await queue(edit));
  });

  const [other, gateway] = ['Auto merge is not allowed', 'gh: Bad Gateway (HTTP 502)'];
  const viaPut = ['graphql', `${PUT}squash`];
  it.each<[string, Call, Call | undefined, string[], string]>([
    ['GraphQL fails', fails(`gh: ${other}`), undefined, ['graphql'], other],
    ['GraphQL returns errors', errors(other), undefined, ['graphql'], other],
    ['GraphQL gives a 502', fails(gateway), undefined, ['graphql'], 'HTTP 502'],
    ['a 502 and the head moved', moved(fails(gateway)), undefined, ['graphql'], 'HTTP 502'],
    ['the PUT gives a 500', refused403, fails('gh: oops (HTTP 500)'), viaPut, 'HTTP 500'],
    [
      'a PUT 500 and the head moved',
      refused403,
      moved(fails('gh: oops (HTTP 500)')),
      viaPut,
      'HTTP 500',
    ],
    ['the PR cannot be re-read', thenPrDown(fails(`gh: ${other}`)), undefined, ['graphql'], other],
    ['no re-read after a 403', thenPrDown(refused403), undefined, ['graphql'], 'HTTP 403'],
  ])('AC-4: says to check the PR page when %s', async (_name, graphql, put, writes, cause) => {
    const r = await queue(undefined, { graphql, put });
    expectError(r, ...writes);
    expect(r.stderr).toContain('check the PR page');
    expect(r.stderr).toContain(cause);
  });

  it('AC-4: a queue rule with no merge method gives only that reason after a 403', async () => {
    const r = await queue((d) => void (d.rules.at(-1)!.parameters = {}), { graphql: refused403 });
    expectError(r, 'graphql');
    expect(r.stderr).toMatch(/merge method/);
    // Nothing was sent, so there is nothing to check on the PR page.
    expect(r.stderr).not.toContain('check the PR page');
  });

  it.each(['', '0', 'abc', '7 8', '7 --repo', '7 --repo x'])(
    'AC-4: rejects the arguments "%s" without calling gh',
    async (args) => {
      const r = await queue(undefined, { argv: args ? args.split(' ') : [] });
      expectError(r);
      expect(r.calls).toBe(0);
    },
  );
});

describe('review-verdicts', () => {
  const names = ['review', 'review-verdicts'] as const;
  const howToStart = { review: /draft.*ready/i, 'review-verdicts': /edit.*description/i };
  /** Swaps the named check's runs for `more`. */
  const only =
    (name: string, ...more: Data['runs']): Edit =>
    (d) => {
      without(name)(d);
      runs(...more)(d);
    };
  const run = (id: number, name: string, conclusion: string | null) => check(id, name, conclusion);

  describe.each(names)('the %s check', (name) => {
    const skipped = run(21, name, 'skipped');

    it.each<[string, Data['runs']]>([
      ['no run', []],
      ['only skipped runs', [run(20, name, 'skipped'), skipped]],
      ['only a success from another app', [check(20, name, 'success', 9)]],
    ])('AC-14: refuses %s and says how to start one', async (_name, more) => {
      const r = await queue(only(name, ...more));
      expectRefused(r, new RegExp(`"${name}"`));
      expect(r.stdout).toMatch(howToStart[name]);
    });

    it.each<[string, Data['runs']]>([
      ['a red run with a newer skipped one', [run(20, name, 'failure'), skipped]],
      ['an unfinished run with a newer skipped one', [run(20, name, null), skipped]],
      ['a neutral run', [run(20, name, 'neutral')]],
    ])('AC-14: refuses %s with one line', async (_name, more) => {
      expectRefused(await queue(only(name, ...more)), new RegExp(`"${name}"`));
    });

    it('AC-14: queues on a success with a newer skipped run', async () => {
      expectQueued(await queue(only(name, run(20, name, 'success'), skipped)));
    });
  });

  it('AC-14: queues a Dependabot PR that has neither run', async () => {
    expectQueued(
      await queue((d) => {
        d.pr.user.login = 'dependabot[bot]';
        for (const name of names) without(name)(d);
      }),
    );
  });
});
