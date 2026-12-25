/** Spec: docs/specs/conflict-autofix.md (AC-1, AC-2). Real git in a temp SHA-256 repo. */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { env, makeRepo, pr, removeTemps, temp } from './conflict-autofix-fixture.ts';

const SCRIPT = join(REPO_ROOT, 'packages/harness/src/bin/conflict-autofix.ts');
afterEach(removeTemps);
/** `origin/main` and `clash` change `f.md`, `clean` adds a file, `orphan` has no shared history. */
function setup() {
  const dir = temp();
  const git = makeRepo(dir, (git, commit) => {
    git('switch', '-q', '-c', 'clash');
    commit('f.md', 'from a PR\n');
    git('switch', '-q', '-c', 'clean', 'main');
    commit('other.md', 'clean\n');
    git('switch', '-q', '--orphan', 'orphan');
    commit('f.md', 'unrelated\n');
  });
  const head = (n: number, ref = 'clash') => git('update-ref', `refs/remotes/origin/pr/${n}`, ref);
  const run = (args: string[], prs: unknown, extraEnv = {}) =>
    spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...env, ...extraEnv },
      input: typeof prs === 'string' ? prs : JSON.stringify(prs),
    });
  return { git, head, run };
}
const listed = (n: number) => ({ number: n, branch: `b/pr-${n}.x_y`, files: ['f.md'] });
const skipped = (n: number, why: string) =>
  new RegExp(`^conflict-autofix: PR ${n} skipped: .*(${why})`, 'im');
/** PR number, why it is skipped, and the PR itself. */
const SKIPPED: [number, string, ReturnType<typeof pr>][] = [
  [3, 'draft', pr(3, { draft: true })],
  [4, 'conflict-autofix-failed', pr(4, { labels: [{ name: 'conflict-autofix-failed' }] })],
  [5, 'no-conflict-autofix', pr(5, { labels: [{ name: 'no-conflict-autofix' }] })],
  [6, 'fork', pr(6, { head: { ref: 'b', repo: { full_name: 'x/r' } } })],
  [7, 'dependabot', pr(7, { user: { login: 'dependabot[bot]' } })],
  [8, 'auto.?merge', pr(8, { auto_merge: { merge_method: 'squash' } })],
  [9, 'branch', pr(9, {}, 'a;echo')],
  [10, 'fork', pr(10, { head: { ref: 'b', repo: null } })],
  [11, 'history', pr(11)],
  [12, 'branch', pr(12, {}, '-x')],
  [13, 'branch', pr(13, {}, 'refs/heads/x')],
];
function mixedRepo() {
  const repo = setup();
  repo.head(1);
  repo.head(2, 'clean');
  for (const [n] of SKIPPED) repo.head(n, n === 11 ? 'orphan' : 'clash');
  return { ...repo, prs: [pr(1), pr(2), ...SKIPPED.map(([, , p]) => p)].reverse() };
}

describe('conflict-autofix', () => {
  it('AC-1: lists only the conflicting PR, gives a reason for each skip and changes nothing', () => {
    const { git, run, prs } = mixedRepo();
    const state = () =>
      ['status --porcelain', 'for-each-ref', 'symbolic-ref HEAD'].map((c) => git(...c.split(' ')));
    const before = state();
    const res = run(['--list'], prs);
    expect(res.status, res.stderr).toBe(0);
    expect(JSON.parse(res.stdout)).toEqual([listed(1)]);
    for (const [n, why] of SKIPPED) expect(res.stderr).toMatch(skipped(n, why));
    expect(state()).toEqual(before);
  });

  it('AC-1: --only lists a draft, and still applies every other skip', () => {
    const { run, prs } = mixedRepo();
    const draft = run(['--list', '--only', '3'], prs);
    expect(draft.status, draft.stderr).toBe(0);
    expect(JSON.parse(draft.stdout)).toEqual([listed(3)]);
    for (const [n, why] of SKIPPED.slice(1)) {
      const res = run(['--list', '--only', String(n)], prs);
      expect(res.status, res.stderr).toBe(0);
      expect(JSON.parse(res.stdout)).toEqual([]);
      expect(res.stderr).toMatch(skipped(n, why));
    }
  });

  it('AC-2: lists the 5 oldest of 7 conflicting PRs and says 2 are left', () => {
    const { head, run } = setup();
    const numbers = [12, 3, 9, 1, 20, 5, 7];
    for (const n of numbers) head(n);
    const prs = numbers.map((n) => pr(n));
    const res = run(['--list'], prs);
    expect(res.status, res.stderr).toBe(0);
    expect(JSON.parse(res.stdout)).toEqual([1, 3, 5, 7, 9].map(listed));
    expect(res.stderr).toBe('conflict-autofix: 2 more conflicting PRs left for the next run\n');
  });

  it('AC-2: exits 2 with one line for bad input, a missing ref, a wrong argument or old git', () => {
    const { git, head, run } = setup();
    head(1);
    const bin = temp();
    const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8', env }).stdout.trim();
    const stub = `#!/bin/sh\ncase "$*" in *version*) echo 'git version 2.37.0';; *) exec ${real} "$@";; esac\n`;
    writeFileSync(join(bin, 'git'), stub, { mode: 0o755 });
    const fails = (args: string[], prs: unknown, extraEnv = {}) => {
      const res = run(args, prs, extraEnv);
      expect(res.stderr, args.join(' ')).toMatch(/^conflict-autofix: [^\n]*\n$/);
      expect(res.stdout).toBe('');
      expect(res.status).toBe(2);
    };
    fails(['--list'], 'not json');
    fails(['--list'], { message: 'Bad credentials' });
    fails(['--list'], [pr(2)]); // no refs/remotes/origin/pr/2
    const labels = [[null], ['x'], [{}]].map((list) => ({ labels: list }));
    // JSON drops an `undefined` value, so that key is absent.
    const missing = [{ draft: undefined }, { draft: 'no' }, { auto_merge: undefined }];
    for (const over of [...labels, ...missing]) fails(['--list'], [pr(1, over)]);
    for (const args of [[], ['--bogus'], ['--list', '--only'], ['--list', '--only', 'x']])
      fails(args, [pr(1)]);
    fails(['--list'], [pr(1)], { PATH: `${bin}${delimiter}${env.PATH}` });
    git('update-ref', '-d', 'refs/remotes/origin/main');
    fails(['--list'], [pr(1)]);
  });
});
