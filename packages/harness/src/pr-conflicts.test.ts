/** Spec: docs/specs/cross-pr-conflicts.md (AC-1, AC-2, AC-4). Real git in a temp SHA-256 repo. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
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

/** A repo with one commit on `main`, tagged `base`. `branch` starts a new branch from it. */
function initRepo() {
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
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8', env });
  return { git, commit, branch, run };
}

/**
 * `head` (checked out), `pr/1` (same line as head) and `pr/2` (another file) branch from `base`.
 * `origin/main` moves past `base`, and `pr/3` conflicts with it but not with `head`.
 */
function makeRepo() {
  const { git, commit, branch, run } = initRepo();
  commit('main.md', 'from main\n');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  branch('pr/1', SPEC_INDEX, '# Specs of pr 1\n');
  branch('pr/2', 'other.md', 'from pr 2\n');
  branch('pr/3', 'main.md', 'from pr 3\n');
  branch('head', SPEC_INDEX, '# Specs of head\n');
  git('update-ref', 'refs/remotes/origin/pr/7', 'pr/1');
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

  /** pr/1 and pr/2 conflict in a.md, pr/3 is clean with both, pr/4 conflicts with origin/main. */
  function makePairs() {
    const repo = initRepo();
    repo.commit('main.md', 'from main\n');
    repo.git('update-ref', 'refs/remotes/origin/main', 'main');
    repo.branch('pr/1', 'a.md', 'from pr 1\n');
    repo.branch('pr/2', 'a.md', 'from pr 2\n');
    repo.branch('pr/3', 'c.md', 'from pr 3\n');
    repo.branch('pr/4', 'main.md', 'from pr 4\n');
    return repo;
  }

  interface Report {
    mainConflicts: string[];
    comments: Record<string, string>;
  }

  /** Runs `--all --json`, which must exit 0, and parses stdout. */
  function all(run: ReturnType<typeof initRepo>['run'], ...refs: string[]): Report {
    const res = run('--all', '--json', ...refs);
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
    return JSON.parse(res.stdout) as Report;
  }

  /** The table rows of a comment that name `other`. */
  const rows = (comment: string | undefined, other: string) =>
    (comment ?? '').split('\n').filter((l) => l.startsWith('|') && l.includes(other));

  it('AC-4: --all --json comments on both PRs of a conflicting pair, lists main conflicts and changes nothing', () => {
    const { git, run } = makePairs();
    const state = () => [
      git('status', '--porcelain'),
      git('for-each-ref'),
      git('symbolic-ref', 'HEAD'),
    ];
    const before = state();

    const report = all(run, 'pr/1', 'pr/2', 'pr/3', 'pr/4');
    expect(report.mainConflicts).toEqual(['pr/4']);
    expect(Object.keys(report.comments).sort()).toEqual(['pr/1', 'pr/2']);
    for (const [ref, other] of [
      ['pr/1', 'pr/2'],
      ['pr/2', 'pr/1'],
    ] as const) {
      expect(report.comments[ref]).toMatch(/^<!-- pr-conflicts -->/);
      expect(rows(report.comments[ref], other)).toEqual([expect.stringContaining('a.md')]);
    }
    expect(state()).toEqual(before);
  });

  it('AC-4: keys an origin/pr/<n> ref by its bare number and shows it as #<n>', () => {
    const { git, run } = makePairs();
    for (const [n, ref] of [
      ['12', 'pr/1'],
      ['14', 'pr/2'],
      ['15', 'pr/4'],
    ] as const) {
      git('update-ref', `refs/remotes/origin/pr/${n}`, ref);
    }
    const report = all(run, 'origin/pr/12', 'origin/pr/14', 'origin/pr/15');
    expect(report.mainConflicts).toEqual(['15']);
    expect(Object.keys(report.comments).sort()).toEqual(['12', '14']);
    expect(rows(report.comments['12'], '#14')).toHaveLength(1);
    expect(rows(report.comments['14'], '#12')).toHaveLength(1);
  });

  it('AC-4: leaves out a pair where one PR contains the other, but checks both against the rest', () => {
    const { git, commit, run } = makePairs();
    git('switch', '-q', '-c', 'stack', 'pr/1');
    commit('d.md', 'stacked on pr 1\n');

    const report = all(run, 'pr/1', 'stack', 'pr/2');
    expect(Object.keys(report.comments).sort()).toEqual(['pr/1', 'pr/2', 'stack']);
    expect(rows(report.comments['pr/1'], 'stack')).toEqual([]);
    expect(rows(report.comments.stack, 'pr/1')).toEqual([]);
    expect(rows(report.comments['pr/2'], 'pr/1')).toHaveLength(1);
    expect(rows(report.comments['pr/2'], 'stack')).toHaveLength(1);
  });

  it('AC-4: escapes a | in a path, so it stays in its table cell', () => {
    const { branch, run } = makePairs();
    branch('pipe/1', 'x|y.md', 'one\n');
    branch('pipe/2', 'x|y.md', 'two\n');
    const report = all(run, 'pipe/1', 'pipe/2');
    const row = rows(report.comments['pipe/1'], 'pipe/2').join('\n');
    expect(row).toContain('x\\|y.md');
    expect(row).not.toContain('x|y.md');
  });

  it('AC-4: --all --json with no refs prints an empty report, and an unknown ref exits 2', () => {
    const { run } = makePairs();
    expect(all(run)).toEqual({ mainConflicts: [], comments: {} });

    const unknown = run('--all', '--json', 'pr/1', 'no-such-ref');
    expect(unknown.stdout).toBe('');
    expect(unknown.stderr).toMatch(/^pr-conflicts: [^\n]*no-such-ref[^\n]*\n$/);
    expect(unknown.status).toBe(2);
  });

  it('AC-4: the bin and its imports use only Node built-ins, so CI runs it with no install', () => {
    const files = [SCRIPT];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const imports = source.matchAll(
        /(?:\bfrom\s+|\bimport\s*\(?\s*|\brequire\(\s*)['"]([^'"]+)['"]/g,
      );
      for (const [, name = ''] of imports) {
        expect(name, `${file} imports ${name}`).toMatch(/^(?:node:|\.{1,2}\/)/);
        if (name.startsWith('node:')) continue;
        const next = resolve(dirname(file), name);
        if (!files.includes(next)) files.push(next);
      }
    }
    expect(files.length).toBeGreaterThan(1);
  });
});
