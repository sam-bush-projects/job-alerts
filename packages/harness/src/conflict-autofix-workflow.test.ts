/** Spec: docs/specs/conflict-autofix.md (AC-3). The parsed workflow, and its list step run offline. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from './agents.ts';
import { env, makeRepo, pr, REPO, removeTemps, temp } from './conflict-autofix-fixture.ts';

const YML = join(REPO_ROOT, '.github/workflows/conflict-autofix.yml');
const load = () => parse(readFileSync(YML, 'utf8'));
type Step = Partial<Record<'id' | 'name' | 'uses' | 'run', string>> & {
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
