/** Spec: docs/specs/cross-pr-conflicts.md (AC-1, AC-2). Real git in a temp SHA-256 repo. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const SCRIPT = join(REPO_ROOT, 'packages/harness/src/bin/pr-conflicts.ts');
const SPEC_INDEX = 'docs/specs/README.md';
const CONFLICT = (ref: string) => `pr-conflicts: HEAD conflicts with ${ref} in ${SPEC_INDEX}\n`;

/** Parent env without GIT_* variables, so the temp repo never points at the real one. */
const env = Object.fromEntries(
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * `head` (checked out), `pr/1` (same line as head) and `pr/2` (another file) branch from `base`.
 * `origin/main` moves past `base`, and `pr/3` conflicts with it but not with `head`.
 */
function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'pr-conflicts-'));
  temps.push(dir);
  const git = (...args: string[]) => {
    const config = ['user.name=t', 'user.email=t@example.com', 'commit.gpgsign=false'];
    const flags = config.flatMap((c) => ['-c', c]);
    const res = spawnSync('git', [...flags, ...args], { cwd: dir, encoding: 'utf8', env });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout;
  };
  const commit = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    git('add', path);
    git('commit', '-q', '--no-verify', '-m', path);
  };
  git('init', '-q', '-b', 'main', '--object-format=sha256');
  commit(SPEC_INDEX, '# Specs\n');
  git('tag', 'base');
  const branch = (name: string, path: string, text: string) => {
    git('switch', '-q', '-c', name, 'base');
    commit(path, text);
  };
  commit('main.md', 'from main\n');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  branch('pr/1', SPEC_INDEX, '# Specs of pr 1\n');
  branch('pr/2', 'other.md', 'from pr 2\n');
  branch('pr/3', 'main.md', 'from pr 3\n');
  branch('head', SPEC_INDEX, '# Specs of head\n');
  git('update-ref', 'refs/remotes/origin/pr/7', 'pr/1');
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8', env });
  return { git, run };
}

describe('cross-pr-conflicts', () => {
  it('AC-1: names the conflicting ref and file, exits 1 and changes nothing; a clean ref exits 0', () => {
    const { git, run } = makeRepo();
    const state = () => [git('status', '--porcelain'), git('for-each-ref')];
    const before = state();

    const res = run('--head', 'head', 'pr/1', 'pr/2');
    expect(res.stdout).toBe(`${CONFLICT('pr/1')}pr-conflicts: conflicts with 1 of 2 open PRs\n`);
    expect(res.status).toBe(1);
    expect(state()).toEqual(before);

    const clean = run('--head', 'head', 'pr/2');
    expect(clean.stdout).toBe('pr-conflicts: no conflicts (open PRs checked: 1)\n');
    expect(clean.status).toBe(0);
  });

  it('AC-2: skips contained and main-conflicting refs, counts a repeat once, shows #n, and handles no or unknown refs', () => {
    const { run } = makeRepo();
    const one = 'pr-conflicts: no conflicts (open PRs checked: 1)\n';
    expect(run('--head', 'head', 'base', 'pr/2').stdout).toBe(one);

    const skipped = run('--head', 'head', 'pr/2', 'pr/3');
    expect(skipped.stdout).toBe(
      `pr-conflicts: pr/3 conflicts with origin/main (GitHub shows it), skipped\n${one}`,
    );
    expect(skipped.status).toBe(0);

    const of1 = 'pr-conflicts: conflicts with 1 of 1 open PRs\n';
    expect(run('--head', 'head', 'pr/1', 'pr/1').stdout).toBe(CONFLICT('pr/1') + of1);
    // No --head: the default is HEAD, and `head` is checked out.
    expect(run('refs/remotes/origin/pr/7').stdout).toBe(CONFLICT('#7') + of1);

    const none = run();
    expect(none.stdout).toBe('pr-conflicts: no open PRs to check\n');
    expect(none.status).toBe(0);

    const unknown = run('--head', 'head', 'pr/1', 'no-such-ref');
    expect(unknown.stdout).toBe('');
    expect(unknown.stderr).toMatch(/^pr-conflicts: [^\n]*\n$/);
    expect(unknown.status).toBe(2);
  });
});
