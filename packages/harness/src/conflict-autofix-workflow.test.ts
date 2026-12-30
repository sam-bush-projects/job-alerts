/** Spec: docs/specs/conflict-autofix.md (AC-3, AC-6 to AC-9). Parsed workflows, steps run offline. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from './agents.ts';
import { env, makeRepo, pr, REPO, removeTemps, temp } from './conflict-autofix-fixture.ts';

const YML = join(REPO_ROOT, '.github/workflows/conflict-autofix.yml');
const load = () => parse(readFileSync(YML, 'utf8'));
type Step = Partial<Record<'id' | 'name' | 'uses' | 'run' | 'if', string>> & {
  with?: Record<string, unknown>;
  env?: object;
};
const BASH = ['--noprofile', '--norc', '-eo', 'pipefail', '-c'];
/** Evaluates a GitHub expression; `==`, `&&`, `||` and `format()` behave the same in JavaScript. */
function evaluate(expression: string, github: object): unknown {
  const format = (text: string, ...args: unknown[]) =>
    text.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)]));
  return new Function('github', 'format', `return (${expression});`)(github, format);
}
const context = (event_name: string, run_id: number, workflow_run: object = {}) => ({
  event_name,
  run_id,
  event: { workflow_run },
});
const dispatch = (run_id: number) => context('workflow_dispatch', run_id);
const ciRun = (event: string, run_id: number) => context('workflow_run', run_id, { event });
afterEach(removeTemps);

/** Runs the list step offline; a stub `gh` lists `numbers` as open. PRs 1 and 2 conflict. */
function runStep(numbers: number[], only = '') {
  const dir = temp();
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const git = makeRepo(repo, (git, commit) => {
    for (const [n, path] of ['f.md', 'f.md', 'other.md'].entries()) {
      git('switch', '-q', '-c', `pr-${n + 1}`, 'main');
      commit(path, `from pr ${n + 1}\n`);
      git('update-ref', `refs/pull/${n + 1}/head`, 'HEAD');
    }
  });
  git('remote', 'add', 'origin', repo);
  symlinkSync(join(REPO_ROOT, 'packages'), join(repo, 'packages'));
  const prs = numbers.map((n) => pr(n, {}, `pr-${n}`));
  writeFileSync(join(dir, 'prs.json'), JSON.stringify(prs));
  const gh = `#!/usr/bin/env bash
[ "$1" = api ] && [ "$GH_TOKEN" = stub ] || exit 1
jq=; slurp=; f='${dir}/prs.json'
while [ $# -gt 0 ]; do case "$1" in --jq|-q) jq="$2"; shift;; --slurp) slurp=1;; esac; shift; done
if [ -n "$jq" ]; then jq -rc "$jq" "$f"; elif [ -n "$slurp" ]; then jq -s . "$f"; else cat "$f"; fi
`;
  writeFileSync(join(dir, 'gh'), gh, { mode: 0o755 });
  const step = (load().jobs.find.steps as Step[]).find(({ id }) => id === 'list');
  const [output, summary] = [join(dir, 'output'), join(dir, 'summary')];
  const res = spawnSync('bash', [...BASH, step?.run ?? 'exit 99'], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...env,
      PATH: [dir, dirname(process.execPath), env.PATH].join(delimiter),
      GH_TOKEN: 'stub',
      ONLY: only,
      RUNNER_TEMP: dir,
      GITHUB_REPOSITORY: REPO,
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: summary,
    },
  });
  expect(res.status, res.stderr).toBe(0);
  // `name=value` or the `name<<DELIMITER` form.
  const text = readFileSync(output, 'utf8');
  const prsOutput =
    /^prs<<(\S+)\n([\s\S]*?)\n\1$/m.exec(text)?.[2] ?? /^prs=(.*)$/m.exec(text)?.[1];
  return {
    summary: readFileSync(summary, 'utf8'),
    prs: (JSON.parse(prsOutput ?? 'null') as { number: number }[]).map(({ number }) => number),
  };
}

describe('conflict-autofix', () => {
  it('AC-3: starts after a push to main or by hand, one run at a time, never cancelled', () => {
    const workflow = load();
    const { workflow_run, workflow_dispatch } = workflow.on;
    expect(Object.keys(workflow.on).sort()).toEqual(['workflow_dispatch', 'workflow_run']);
    expect(workflow_run).toEqual({ workflows: ['CI'], types: ['requested'], branches: ['main'] });
    expect(workflow_dispatch.inputs.pr.required ?? false).toBe(false);
    const { find } = workflow.jobs;
    const condition = (find.if ?? 'true').replace(/^\$\{\{|\}\}$/g, '');
    expect(Boolean(evaluate(condition, dispatch(1)))).toBe(true);
    expect(Boolean(evaluate(condition, ciRun('push', 1)))).toBe(true);
    expect(Boolean(evaluate(condition, ciRun('pull_request', 1)))).toBe(false);
    const concurrency = workflow.concurrency ?? find.concurrency;
    expect(concurrency?.['cancel-in-progress']).toBe(false);
    const group = (github: object) =>
      concurrency?.group.replace(/\$\{\{(.*?)\}\}/g, (_: string, e: string) =>
        String(evaluate(e, github)),
      );
    expect(group(dispatch(1))).toBe('conflict-autofix');
    expect(group(ciRun('push', 2))).toBe('conflict-autofix');
    // A PR's CI run must not displace a waiting run, so it gets a group of its own.
    const others = [group(ciRun('pull_request', 3)), group(ciRun('pull_request', 4))];
    expect(others).not.toContain('conflict-autofix');
    expect(others[0]).not.toBe(others[1]);
  });

  it('AC-3: job find is read-only, checks out main in full and runs no pnpm or npm', () => {
    const workflow = load();
    const { find } = workflow.jobs;
    const read = { contents: 'read', 'pull-requests': 'read' };
    expect(find.permissions ?? workflow.permissions).toEqual(read);
    expect(find['timeout-minutes']).toBe(5);
    const steps: Step[] = find.steps;
    const checkout = steps.find(({ uses }) => uses?.startsWith('actions/checkout@'));
    // v7 or later: this repository uses SHA-256 object IDs.
    expect(Number(/@v(\d+)/.exec(checkout?.uses ?? '')?.[1])).toBeGreaterThanOrEqual(7);
    expect(checkout?.with?.['fetch-depth']).toBe(0);
    const refs = ['main', '${{ github.event.repository.default_branch }}'];
    expect(refs).toContain(checkout?.with?.ref);
    for (const step of steps) {
      expect(step.run ?? '').not.toMatch(/\b(pnpm|npm|npx|corepack)\b/);
      expect(step.uses ?? '').not.toMatch(/pnpm/);
    }
    const list = steps.find(({ id }) => id === 'list');
    expect(list?.name).toBe('List the PRs that conflict with main');
    expect(Object.keys(list?.env ?? {})).toEqual(expect.arrayContaining(['GH_TOKEN', 'ONLY']));
    expect(list?.run).not.toContain('${{');
  });

  it('AC-3: the list step names each PR to fix in the summary, or says none', () => {
    const both = runStep([3, 2, 1]);
    expect(both.summary).toContain('conflict-autofix: PRs to fix: #1, #2\n');
    expect(both.prs).toEqual([1, 2]);
    const one = runStep([3, 2, 1], '2');
    expect(one.summary).toContain('conflict-autofix: PRs to fix: #2\n');
    expect(one.prs).toEqual([2]);
    for (const numbers of [[3], []]) {
      const none = runStep(numbers);
      expect(none.summary).toContain('conflict-autofix: PRs to fix: none\n');
      expect(none.prs).toEqual([]);
    }
  });

  it('AC-3: the bin and its imports use only Node built-ins, so CI runs it with no install', () => {
    const files = [join(REPO_ROOT, 'packages/harness/src/bin/conflict-autofix.ts')];
    for (const file of files) {
      const imports = readFileSync(file, 'utf8').matchAll(
        /(?:\bfrom\s+|\bimport\s*\(?\s*|\brequire\(\s*)['"]([^'"]+)['"]/g,
      );
      for (const [, name = ''] of imports) {
        expect(name, `${file} imports ${name}`).toMatch(/^(?:node:|\.{1,2}\/)/);
        const next = resolve(dirname(file), name);
        if (!name.startsWith('node:') && !files.includes(next)) files.push(next);
      }
    }
    expect(files.length).toBeGreaterThan(1);
  });
});

const readYml = (path: string) => parse(readFileSync(join(REPO_ROOT, path), 'utf8'));
const REVIEW = '.github/workflows/pr-review.yml';
const actionStep = (steps: Step[]) =>
  steps.find(({ uses }) => uses?.startsWith('anthropics/claude-code-action@'));
/** An `if:` or `${{ }}` expression, with the contexts it may read. */
const expr = (text: string, contexts: Record<string, unknown>) =>
  new Function(...Object.keys(contexts), `return (${text.replace(/^\$\{\{|\}\}$/g, '')});`)(
    ...Object.values(contexts),
  ) as unknown;

/** Runs job `fix`'s shell steps up to the Claude step, on a runner with no git identity. */
function mergeSteps(changed: string[]) {
  const [dir, home] = [temp(), temp()];
  const script = '.github/scripts/push-merge.sh';
  const git = makeRepo(dir, (git) => {
    const commit = (files: string[], text: string) => {
      for (const file of files) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), `${text}\n`);
      }
      git('add', '-A');
      git('commit', '-q', '--no-verify', '-m', text);
    };
    commit([script, ...changed], "main's");
    git('switch', '-q', '-c', 'claude/pr-1');
    commit([script, 'pr.md', ...changed], "the PR's");
    git('switch', '-q', 'main');
    commit(changed.filter((file) => file !== 'f.md').concat('later.md'), 'later');
  });
  git('switch', '-q', 'claude/pr-1');
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tuseConfigOnly = true\n');
  const fix = load().jobs.fix;
  const steps: Step[] = fix.steps;
  const action = actionStep(steps);
  const outputs: Record<string, { outputs: Record<string, string> }> = {};
  for (const { id } of steps) if (id) outputs[id] = { outputs: {} };
  const contexts = {
    matrix: { pr: { number: 1, branch: 'claude/pr-1', files: changed } },
    runner: { temp: home },
    github: { repository: REPO, token: 'stub' },
    secrets: { GITHUB_TOKEN: 'stub' },
    steps: outputs,
    toJSON: JSON.stringify,
  };
  const [output, summary] = [join(home, 'output'), join(home, 'summary')];
  writeFileSync(summary, '');
  const statuses: (number | null)[] = [];
  for (const step of steps.slice(0, steps.indexOf(action!))) {
    if (!step.run || (step.if && !expr(step.if, contexts))) continue;
    writeFileSync(output, '');
    const own = Object.entries({ ...fix.env, ...step.env }).map(([key, value]) => [
      key,
      String(value).replace(/\$\{\{(.*?)\}\}/g, (_, e: string) => String(expr(e, contexts))),
    ]);
    const res = spawnSync('bash', [...BASH, step.run], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...env,
        ...Object.fromEntries(own),
        HOME: home,
        XDG_CONFIG_HOME: home,
        GIT_CONFIG_NOSYSTEM: '1',
        RUNNER_TEMP: home,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
      },
    });
    statuses.push(res.status);
    for (const [, name = '', value, , block] of readFileSync(output, 'utf8').matchAll(
      /^([\w-]+)(?:=(.*)|<<(\S+)\n([\s\S]*?)\n\3)$/gm,
    ))
      if (step.id) outputs[step.id]!.outputs[name] = value ?? block ?? '';
  }
  return {
    claude: Boolean(action?.if && expr(action.if, contexts)),
    statuses,
    summary: readFileSync(summary, 'utf8'),
    copy: join(home, 'push-merge.sh'),
    outputs: outputs as StepOutputs,
    main: git('rev-parse', 'origin/main').trim(),
  };
}

describe('conflict-autofix', () => {
  it('AC-6: fix runs only while switched on, one listed PR at a time, with a job token that cannot write code', () => {
    const { find, fix } = load().jobs;
    expect(find.outputs?.prs).toBe('${{ steps.list.outputs.prs }}');
    expect(fix?.needs && [fix.needs].flat()).toEqual(['find']);
    const runs = (CONFLICT_AUTOFIX: string | undefined, prs: string) =>
      Boolean(expr(fix.if, { vars: { CONFLICT_AUTOFIX }, needs: { find: { outputs: { prs } } } }));
    const one = '[{"number":1}]';
    expect([runs('on', one), runs(undefined, one), runs('off', one)]).toEqual([true, false, false]);
    expect([runs('on', ''), runs('on', '[]')]).toEqual([false, false]);
    expect(fix.strategy).toMatchObject({ 'max-parallel': 1, 'fail-fast': false });
    expect(fix.strategy.matrix.pr).toMatch(/^\$\{\{ *fromJSON\(needs\.find\.outputs\.prs\) *\}\}$/);
    expect(fix['timeout-minutes']).toBe(15);
    expect(fix.permissions).toEqual({
      contents: 'read',
      'id-token': 'write',
      'pull-requests': 'write',
    });
    const steps: Step[] = fix.steps;
    const checkout = steps.find(({ uses }) => uses?.startsWith('actions/checkout@'));
    expect(Number(/@v(\d+)/.exec(checkout?.uses ?? '')?.[1])).toBeGreaterThanOrEqual(7);
    expect(checkout?.with).toMatchObject({
      ref: '${{ matrix.pr.branch }}',
      'fetch-depth': 0,
      'persist-credentials': false,
    });
    for (const { run = '' } of steps) expect(run).not.toMatch(/\$\{\{|\b(pnpm|npm|npx)\b/);
  });

  it('AC-6: only a text conflict reaches Claude, with push-merge.sh copied from origin/main', () => {
    const text = mergeSteps(['f.md']);
    expect([text.claude, ...new Set(text.statuses)]).toEqual([true, 0]);
    expect(readFileSync(text.copy, 'utf8')).toBe("main's\n");
    const clean = mergeSteps([]);
    expect([clean.claude, ...new Set(clean.statuses)]).toEqual([false, 0]);
  });

  it('AC-6: a conflict under packages/db/migrations skips Claude and asks for a human', () => {
    const sql = 'packages/db/migrations/0001 "x".sql';
    for (const changed of [[sql], ['f.md', sql]]) {
      const result = mergeSteps(changed);
      expect(result.claude, changed.join()).toBe(false);
      expect(result.summary).toMatch(/human/i);
      expect(result.summary).toContain('packages/db/migrations');
    }
  });

  it('AC-6: Claude runs as its app, with user settings only, 20 turns and only the listed tools', () => {
    const { fix } = load().jobs;
    const action = actionStep(fix?.steps ?? []) as Step & Record<string, unknown>;
    const pinned = actionStep(readYml(REVIEW).jobs.review.steps)?.uses;
    expect(action?.uses).toBe(pinned);
    const { claude_args, prompt, ...inputs } = action.with as Record<string, string>;
    expect(inputs).toMatchObject({
      claude_code_oauth_token: '${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}',
      allowed_bots: 'github-merge-queue[bot]',
    });
    expect(inputs).not.toHaveProperty('github_token');
    expect(action['timeout-minutes']).toBe(10);
    expect({ ...fix.env, ...action.env }).toHaveProperty('BRANCH', '${{ matrix.pr.branch }}');
    expect(prompt).toContain(
      'Change them only with the Edit tool: the Write tool and shell redirects are denied.',
    );
    expect(prompt).not.toMatch(/matrix\.pr\.(files|branch)/);
    const args = [...(claude_args ?? '').matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
      (m) => m[1] ?? m[2] ?? m[3] ?? '',
    );
    const value = (flag: string) =>
      args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
    expect(args).toContain('--strict-mcp-config');
    expect(
      ['--setting-sources', '--max-turns', '--model', '--effort', '--permission-mode'].map(value),
    ).toEqual(['user', '20', 'sonnet', 'medium', 'default']);
    // `Bash(git add:*)` and `Bash(git add *)` mean the same.
    const tools = value('--allowedTools')?.split(',');
    expect(tools?.map((tool) => tool.trim().replace(/:\*\)$/, ' *)')).sort()).toEqual(
      [
        ...['Read', 'Edit', 'Grep', 'Glob'],
        ...['status', 'diff', 'log', 'show', 'add'].map((name) => `Bash(git ${name} *)`),
        'Bash(bash ${{ runner.temp }}/push-merge.sh)',
      ].sort(),
    );
    const { sandbox, permissions } = JSON.parse(value('--settings') ?? '{}');
    expect(sandbox?.enabled).toBe(false);
    for (const tool of ['pnpm', 'npm', 'npx', 'node'])
      expect(permissions.deny).toContainEqual(
        expect.stringMatching(new RegExp(`^Bash\\(${tool}[ :]`)),
      );
    const edits = ['/${{ runner.temp }}', '.git', '~/.config', '~/.claude', '~/work/_*'];
    expect(permissions.deny).toEqual(
      expect.arrayContaining([
        ...edits.map((path) => `Edit(${path}/**)`),
        'Edit(~/.gitconfig)',
        'Bash(git *--output*)',
      ]),
    );
  });

  it("AC-6: the prompt tells Claude to keep each file's final newline, and to check it before the push", () => {
    const action = actionStep(load().jobs.fix?.steps ?? []) as Step & Record<string, unknown>;
    const { prompt = '' } = action.with as Record<string, string>;
    const newline = prompt.indexOf('Keep the newline at the end of each file.');
    expect(newline).toBeGreaterThan(-1);
    expect(prompt).toContain('`\\ No newline at end of file` under a `+` or unchanged line');
    expect(prompt.indexOf('then run exactly `bash')).toBeGreaterThan(newline);
  });

  it('AC-6: docs/models.md has the row of the workflow', () => {
    expect(readFileSync(join(REPO_ROOT, 'docs/models.md'), 'utf8')).toMatch(
      /^\| `\.github\/workflows\/conflict-autofix\.yml` +\| sonnet +\| medium +\|/m,
    );
  });

  it('AC-7: the review accepts claude[bot], and the autofix comment is not a review', () => {
    const steps: Step[] = readYml(REVIEW).jobs.review.steps;
    expect(actionStep(steps)?.with?.allowed_bots).toBe('claude[bot]');
    const { run = 'exit 99' } = steps.find(({ name }) => name === 'Require the review comment')!;
    const dir = temp();
    const gh = `#!/bin/sh
while [ $# -gt 0 ]; do [ "$1" != --jq ] || jq="$2"; shift; done
jq -r "$jq" '${dir}/comments.json'
`;
    writeFileSync(join(dir, 'gh'), gh, { mode: 0o755 });
    const status = (...bodies: string[]) => {
      const user = { login: 'github-actions[bot]' };
      const comments = bodies.map((body) => ({ body, user, created_at: '2026-12-25T01:00:00Z' }));
      writeFileSync(join(dir, 'comments.json'), JSON.stringify(comments));
      return spawnSync('bash', [...BASH, run], {
        env: {
          ...env,
          PATH: `${dir}${delimiter}${env.PATH}`,
          SINCE: '2026-12-25T00:00:00Z',
          REPO,
          PR: '1',
        },
      }).status;
    };
    const autofix = '<!-- conflict-autofix -->\nClaude could not merge';
    expect(status(autofix, '## Review: no findings')).toBe(0);
    expect(status(autofix)).toBe(1);
  });
});

type StepOutputs = Record<string, { outputs: Record<string, string> }>;
/** A step's outputs as GitHub reads them: a missing one is the empty string. */
const blank = (outputs: Record<string, string> = {}) =>
  new Proxy(outputs, { get: (target, key) => target[String(key)] ?? '' });
const MAIN = 'a'.repeat(64);
// Spaces, quotes, non-ASCII and an @mention.
const NAMES = ['f.md', 'notes é "1" @sam.md'];
const MARKER = '<!-- conflict-autofix -->';
const LABEL = 'conflict-autofix-failed';
interface Comment {
  id: number;
  body: string;
  user: { login: string };
}
interface Given {
  contains?: boolean;
  compare?: 'fail';
  /** The Claude step's `conclusion`; '' if it never finished, 'skipped' if it didn't run. */
  claude?: 'success' | 'failure' | 'skipped' | '';
  /** Seconds since the merge step, unless its real outputs are given. */
  ago?: number;
  merge?: { main: string; outputs: StepOutputs };
  log?: object[];
  /** The log is at the action's default path, and the step has no `execution_file` output. */
  defaultLog?: boolean;
  reason?: string | undefined;
}

/** Runs the last step of `fix` against the stub `gh`. Comments persist across runs. */
function lastStep(comments: Comment[] = []) {
  const dir = temp();
  const file = (name: string) => join(dir, name);
  const stub = join(REPO_ROOT, 'packages/harness/test-fixtures/conflict-autofix/gh-report.js');
  writeFileSync(file('gh'), `#!/bin/sh\nexec '${process.execPath}' '${stub}' "$@"\n`, {
    mode: 0o755,
  });
  const fix = load().jobs.fix;
  const step = (fix.steps as Step[]).at(-1)!;
  // Otherwise a "fails and writes nothing" test would pass with no last step at all.
  expect(step.run, 'the last step of fix is not a shell step').toBeDefined();
  return (given: Given = {}) => {
    const { contains = false, compare, claude = 'success', ago = 30, log, reason } = given;
    const main = given.merge?.main ?? MAIN;
    const merge = given.merge?.outputs.merge?.outputs ?? {
      conflict: 'true',
      main_sha: MAIN,
      started: String(Math.floor(Date.now() / 1000) - ago),
      files: JSON.stringify(NAMES),
    };
    const state = { main, contains, compare, comments, labels: [], calls: [] };
    writeFileSync(file('state.json'), JSON.stringify(state));
    writeFileSync(file('summary'), '');
    for (const name of ['run.json', 'claude-execution-output.json', 'push-merge.sh.reason'])
      rmSync(file(name), { force: true });
    const logFile = file(given.defaultLog ? 'claude-execution-output.json' : 'run.json');
    if (log) writeFileSync(logFile, JSON.stringify(log));
    if (reason) writeFileSync(file('push-merge.sh.reason'), `${reason}\n`);
    const outcome = claude || 'failure';
    const contexts = {
      steps: {
        merge: { outputs: blank(merge) },
        claude: {
          // `continue-on-error` makes the step's own conclusion a success.
          outcome,
          conclusion: outcome === 'failure' ? 'success' : outcome,
          outputs: blank({
            conclusion: claude === 'skipped' ? '' : claude,
            execution_file: log && !given.defaultLog ? logFile : '',
          }),
        },
      },
      matrix: { pr: { number: 1, branch: 'claude/pr-1', files: NAMES } },
      github: { token: 'stub', repository: REPO, run_id: 42, server_url: 'https://github.com' },
      secrets: { GITHUB_TOKEN: 'stub' },
      runner: { temp: dir },
      toJSON: JSON.stringify,
    };
    const own = Object.entries({ ...fix.env, ...step.env }).map(([key, value]) => [
      key,
      String(value).replace(/\$\{\{(.*?)\}\}/g, (_, e: string) => String(expr(e, contexts) ?? '')),
    ]);
    const res = spawnSync('bash', [...BASH, step.run!], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...env,
        ...Object.fromEntries(own),
        PATH: `${dir}${delimiter}${env.PATH}`,
        STUB_STATE: file('state.json'),
        RUNNER_TEMP: dir,
        GITHUB_REPOSITORY: REPO,
        GITHUB_RUN_ID: '42',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_STEP_SUMMARY: file('summary'),
        GITHUB_OUTPUT: file('output'),
      },
    });
    const after = JSON.parse(readFileSync(file('state.json'), 'utf8')) as {
      comments: Comment[];
      labels: string[];
      calls: { method: string; url: string }[];
    };
    comments = after.comments;
    return {
      status: res.status,
      stdout: res.stdout,
      stderr: res.stderr,
      summary: readFileSync(file('summary'), 'utf8'),
      writes: after.calls.filter(({ method }) => method !== 'GET').map(({ url }) => url),
      labels: after.labels,
      comments,
    };
  };
}
type Result = ReturnType<ReturnType<typeof lastStep>>;

/** Labelled, with one comment of the workflow's own, written before the label. */
function labelled(result: Result, why: string) {
  expect(result.status, `${why}: ${result.stderr}`).toBe(0);
  expect(result.labels, why).toEqual([LABEL]);
  expect(result.writes.length, why).toBe(2);
  expect(result.writes[0], why).toContain('comments');
  expect(result.writes[1], why).toMatch(/\/issues\/1\/labels$/);
  const own = result.comments.filter(
    (c) => c.user.login === 'github-actions[bot]' && c.body.startsWith(MARKER),
  );
  expect(own.length, why).toBe(1);
  return own[0]!;
}
/** The job fails and changes nothing, so the next merge tries again. */
function untouched(result: Result, why: string) {
  expect(result.status, `${why}: should fail the job`).not.toBe(0);
  expect(result.writes, why).toEqual([]);
}

const outOfTurns = { type: 'result', subtype: 'error_max_turns' };

describe('conflict-autofix', () => {
  it('AC-8: a conflict records main, the start time and the file names for the last step', () => {
    const sql = 'packages/db/migrations/0001 "x".sql';
    for (const [changed, claude] of [
      [NAMES, true],
      [[sql], false],
    ] as const) {
      const result = mergeSteps([...changed]);
      const merge = result.outputs.merge?.outputs ?? {};
      expect(result.claude).toBe(claude);
      expect(merge.main_sha).toBe(result.main);
      expect(Math.abs(Date.now() / 1000 - Number(merge.started))).toBeLessThan(120);
      expect((JSON.parse(merge.files ?? 'null') as string[]).sort()).toEqual([...changed].sort());
    }
  });

  it('AC-8: the last step runs after any Claude result, but not after a clean merge', () => {
    const steps: Step[] = load().jobs.fix.steps;
    expect(actionStep(steps)).toMatchObject({ id: 'claude', 'continue-on-error': true });
    const last = steps.at(-1)!;
    expect(last.if).toContain('always()');
    expect(last.run).toBeDefined();
    expect(last.run).not.toContain('${{');
    const runs = ({ outputs }: { outputs: StepOutputs }) =>
      Boolean(
        expr(last.if!, {
          always: () => true,
          steps: {
            merge: { outputs: blank(outputs.merge?.outputs) },
            claude: { outputs: blank() },
          },
        }),
      );
    expect(runs(mergeSteps(['f.md']))).toBe(true);
    expect(runs(mergeSteps([]))).toBe(false);
  });

  it('AC-8: a branch that contains main is left alone, whatever push-merge.sh said before', () => {
    for (const reason of [undefined, 'GitHub: could not upload the merge']) {
      const result = lastStep()({ contains: true, reason });
      expect(result.status, result.stderr).toBe(0);
      expect(result.writes).toEqual([]);
    }
  });

  it('AC-8: without main it is labelled with one comment, which a second run edits', () => {
    const other = { id: 7, body: `${MARKER}\nmine`, user: { login: 'eve' } };
    const filler = Array.from({ length: 120 }, (_, i) => ({
      id: 1000 + i,
      body: 'hi',
      user: { login: 'someone' },
    }));
    const run = lastStep([other, ...filler]);
    const first = labelled(run(), 'Claude declined');
    // In an indented code block, where Markdown and @mentions do nothing.
    for (const name of NAMES) expect(first.body.split('\n')).toContain(`    ${name}`);
    const again = run();
    expect(labelled(again, 'second run').id).toBe(first.id);
    expect(again.comments).toHaveLength(filler.length + 2);
    expect(again.comments[0]).toEqual(other);
  });

  it('AC-8: a migration conflict skips Claude and is still labelled and commented', () => {
    const sql = 'packages/db/migrations/0001 "x".sql';
    const merge = mergeSteps([sql]);
    const comment = labelled(lastStep()({ merge, claude: 'skipped' }), 'migration');
    expect(comment.body.split('\n')).toContain(`    ${sql}`);
  });

  it('AC-8: running out of turns or time labels', () => {
    const cases: [string, Given][] = [
      ['turns', { claude: 'failure', log: [outOfTurns] }],
      ['turns, default log path', { claude: 'failure', log: [outOfTurns], defaultLog: true }],
      // The action also fails a success that took more turns than allowed, with no conclusion.
      [
        'one turn too many',
        { claude: '', log: [{ ...outOfTurns, subtype: 'success', num_turns: 21 }] },
      ],
      ['time', { claude: '', ago: 601 }],
    ];
    for (const [why, given] of cases) labelled(lastStep()(given), why);
  });

  it('AC-8: a broken Claude step or compare call fails the job and labels nothing', () => {
    const text = JSON.stringify(outOfTurns);
    const quoted = [
      { type: 'assistant', message: { content: [{ type: 'text', text }] } },
      { type: 'result', subtype: 'error_during_execution', result: text, num_turns: 3 },
    ];
    const cases: [string, Given][] = [
      ['no log', { claude: 'failure' }],
      ['error_max_turns only quoted in a message', { claude: 'failure', log: quoted }],
      ['never finished, long before the limit', { claude: '' }],
      ['compare fails', { compare: 'fail' }],
    ];
    for (const [why, given] of cases) untouched(lastStep()(given), why);
  });

  it('AC-8: a refusal by GitHub fails the job with its reason; any other one labels', () => {
    const refused = lastStep()({ reason: 'GitHub: GitHub did not sign the commit' });
    untouched(refused, 'GitHub refusal');
    expect(refused.stdout + refused.stderr + refused.summary).toContain('did not sign the commit');
    const local = lastStep()({ reason: 'conflict marker left in f.md' });
    labelled(local, 'local refusal');
    expect(local.summary).toContain('conflict marker left in f.md');
  });

  it('AC-8: the log says what Claude was denied and said, never as a workflow command', () => {
    const log = [
      {
        type: 'result',
        result: 'needs a product decision ##[stop]\n::stop-commands::x\r::add-mask::y',
        permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'rm ##[group]' } }],
      },
    ];
    for (const claude of ['success', 'failure'] as const) {
      const { stdout, stderr } = lastStep()({ claude, log });
      expect(stdout).toMatch(/Bash.*rm /);
      expect(stdout).toContain('needs a product decision');
      expect(stdout).toContain('add-mask');
      for (const line of `${stdout}\n${stderr}`.split(/[\r\n]+/)) {
        expect(line).not.toContain('##[');
        expect(line.trimStart()).not.toMatch(/^::(stop-commands|add-mask)/);
      }
    }
  });

  const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');

  it('AC-9: the pull request rules describe the workflow and what it never touches', () => {
    const line = read('.claude/rules/pr.md')
      .split('\n')
      .find((text) => text.includes('`conflict-autofix.yml`'));
    expect(line).toMatch(/never touches forks, `main` or `packages\/db\/migrations`/);
    expect(line).toContain(LABEL);
  });

  it('AC-9: the AGENTS.md Limits row matches the workflow and the script', () => {
    const { fix } = load().jobs;
    const args = (actionStep(fix.steps)?.with?.claude_args ?? '') as string;
    const turns = /--max-turns (\d+)/.exec(args)?.[1];
    const script = read('packages/harness/src/conflict-autofix.ts');
    const prs = /MAX_PRS = (\d+)/.exec(script)?.[1];
    const limits = /^## Limits$([\s\S]*?)^## /m.exec(read('AGENTS.md'))?.[1] ?? '';
    const cells = limits
      .split('\n')
      .find((line) => line.startsWith('| Autofix: turns, minutes, PRs '))
      ?.split('|')
      .map((cell) => cell.trim());
    expect(cells, 'no Limits row `Autofix: turns, minutes, PRs`').toBeDefined();
    expect(cells?.[2]).toContain('conflict-autofix.yml');
    expect(cells?.[2]).toContain('conflict-autofix.ts');
    expect(cells?.[3]).toBe(`${turns}, ${fix['timeout-minutes']}, ${prs}`);
  });

  it('AC-9: docs/setup.md has a row for each human step, and how to turn it off', () => {
    const setup = read('docs/setup.md');
    const rows = setup.split('\n').filter((line) => line.startsWith('|'));
    for (const step of [
      'Claude GitHub App',
      'gh label create conflict-autofix-failed',
      'gh label create no-conflict-autofix',
      'gh variable set CONFLICT_AUTOFIX --body on',
    ])
      expect(
        rows.some((row) => row.includes(step)),
        `no row for: ${step}`,
      ).toBe(true);
    expect(setup).toContain('gh variable set CONFLICT_AUTOFIX --body off');
  });

  it('AC-9: open-pr removes the label after the push and reads an autofix before queueing', () => {
    const lines = read('.claude/skills/open-pr/SKILL.md').split('\n');
    const label = `labels/${LABEL}`;
    const remove = lines.find((line) => line.includes(label)) ?? '';
    expect(remove, `open-pr never names ${label}`).toContain('DELETE');
    const push = remove.search(/\bpush/i);
    expect(push >= 0 && push < remove.indexOf(label), remove).toBe(true);
    const diff = lines.find((line) => line.includes('git show --remerge-diff')) ?? '';
    expect(diff, 'open-pr never reads the resolution').toContain('pnpm pr:queue');
    expect(diff).toMatch(/before/i);
  });
});
