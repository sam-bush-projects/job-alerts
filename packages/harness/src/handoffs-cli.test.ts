/** Spec: docs/specs/usage-handoff.md (AC-7, AC-8). `pnpm handoffs` against temp git repos. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const SCRIPT = join(REPO_ROOT, 'packages/harness/src/bin/handoffs.ts');
const NOTHING = 'handoffs: nothing to pick up';

/** Parent env without GIT_* variables, so the temp repo never points at the real one. */
const env = Object.fromEntries(
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

const temps: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function temp(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'handoffs-')));
  temps.push(dir);
  return dir;
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/** A repo on `main` with `files` committed and `origin/main` at the same commit. */
function repo(files: Record<string, string>) {
  const dir = temp();
  const git = (...args: string[]) => {
    const config = ['user.name=t', 'user.email=t@example.com', 'commit.gpgsign=false'];
    const flags = config.flatMap((c) => ['-c', c]);
    const res = spawnSync('git', [...flags, ...args], { cwd: dir, encoding: 'utf8', env });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout;
  };
  git('init', '-q', '-b', 'main');
  write(dir, files);
  git('add', '-A');
  git('commit', '-q', '--no-verify', '--allow-empty', '-m', 'start');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  return { dir, git };
}

const run = (cwd: string, extra: Record<string, string> = {}) =>
  spawnSync(process.execPath, [SCRIPT], {
    cwd,
    encoding: 'utf8',
    env: { ...env, ...extra },
    timeout: 20_000,
  });

/** The `open:` lines of a run that must exit 0. */
function openLines(cwd: string): string[] {
  const res = run(cwd);
  expect(res.status, res.stderr).toBe(0);
  return res.stdout.split('\n').filter((line) => line.startsWith('open:'));
}

function lines(cwd: string): string[] {
  const res = run(cwd);
  expect(res.status, res.stderr).toBe(0);
  return res.stdout.split('\n');
}

const spec = (status: string) => `---\nstatus: ${status}\n---\n\n# demo\n`;

/** A handoff for `docs/specs/<slug>.md` with a slice per state, or `spec: none` without states. */
function handoff(slug: string | undefined, now: string | undefined, states: string[] = []) {
  const rows = states.map((state, i) => `| ${i + 1} | ${state} | b${i + 1} | |`);
  const slices = slug
    ? `## Plan\n\nReviewed.\n\n## Slices\n\n| # | State | Branch | PR |\n| - | - | - | - |\n${rows.join('\n')}\n\n`
    : '';
  const next = `## Next session\n\nStart line: \`Go on\`.\n${now ? `\nNow: ${now}\n` : ''}`;
  const path = slug ? `docs/specs/${slug}.md` : 'none';
  return `---\nspec: ${path}\n---\n\n# demo: handoff\n\n${slices}${next}`;
}

/** A spec with a `status:` and its handoff. */
const specced = (slug: string, status: string, now: string | undefined, states: string[]) => ({
  [`docs/specs/${slug}.md`]: spec(status),
  [`docs/handoffs/${slug}.md`]: handoff(slug, now, states),
});

const TEMPLATE = {
  'docs/handoffs/_template.md': handoff(undefined, 'branch <name>, next action <one step>.'),
};

const AB = {
  ...TEMPLATE,
  // b.md first, so that the order can only come from the file names.
  'docs/handoffs/b.md': handoff(undefined, 're-run CI'),
  ...specced('a', 'approved', 'run the AC-3 test', ['merged', 'in progress', 'not started']),
};
const A_LINE = 'open: docs/handoffs/a.md · slice 2 in progress · Now: run the AC-3 test';
const B_LINE = 'open: docs/handoffs/b.md · no slices · Now: re-run CI';

type Repo = ReturnType<typeof repo>;

const NOTHING_DUE = 'handoffs: nothing to clean up';
const branchLine = (name: string) => `cleanup: branch ${name} (merged into origin/main)`;
const worktreeLine = (path: string, branch: string) =>
  `cleanup: worktree ${path} (branch ${branch} merged)`;
const cleanupLines = (cwd: string) => lines(cwd).filter((line) => line.startsWith('cleanup:'));

function commit({ dir, git }: Repo, file: string, text = file): void {
  write(dir, { [file]: text });
  git('add', file);
  git('commit', '-q', '--no-verify', '-m', `change ${file}`);
}

/** Branch `name` off main with one commit. Leaves main checked out. */
function branch(r: Repo, name: string, file = `${name}.txt`): void {
  r.git('switch', '-q', '-c', name, 'main');
  commit(r, file);
  r.git('switch', '-q', 'main');
}

/** Two commits on `name`, squash-merged into main and origin/main, so its tip is in neither. */
function squashMerged(r: Repo, name: string): void {
  branch(r, name);
  r.git('switch', '-q', name);
  commit(r, `${name}-2.txt`);
  r.git('switch', '-q', 'main');
  r.git('merge', '-q', '--squash', name);
  r.git('commit', '-q', '--no-verify', '-m', `squash ${name}`);
  r.git('update-ref', 'refs/remotes/origin/main', 'main');
}

/** Adds a worktree at `path` in the repo and returns the path as git prints it. */
function worktree({ dir, git }: Repo, path: string, ...rest: string[]): string {
  git('worktree', 'add', '-q', path, ...rest);
  return join(dir, path);
}

/** A run that must fail with one `handoffs:` line on stderr and no stdout. */
function expectFailure(cwd: string, reason: RegExp, extra: Record<string, string> = {}): void {
  const res = run(cwd, extra);
  expect(res.stderr).toMatch(/^handoffs: [^\n]+\n$/);
  expect(res.stderr).toMatch(reason);
  expect(res.stdout).toBe('');
  expect(res.status).toBe(1);
}

describe('usage-handoff', () => {
  it('AC-7: lists each open handoff by file name with its first unmerged slice and Now: line', () => {
    const { dir, git } = repo(AB);
    const state = () => [git('status', '--porcelain'), git('for-each-ref')];
    const before = state();
    expect(openLines(dir)).toEqual([A_LINE, B_LINE]);
    expect(lines(dir)).not.toContain(NOTHING);
    expect(state(), 'read-only').toEqual(before);
  });

  it('AC-7: the first slice not merged is named whatever its state', () => {
    const { dir } = repo({
      ...specced('a', 'approved', 'wait', ['merged', 'in review', 'not started']),
      ...specced('b', 'approved # draft | approved', 'start', ['not started', 'not started']),
    });
    expect(openLines(dir)).toEqual([
      'open: docs/handoffs/a.md · slice 2 in review · Now: wait',
      'open: docs/handoffs/b.md · slice 1 not started · Now: start',
    ]);
  });

  it('AC-7: says all slices merged when only a live check is left, and Now: none without one', () => {
    const { dir } = repo({
      ...specced('a', 'approved', 'run the live check', ['merged', 'merged']),
      ...specced('b', 'approved', undefined, ['in progress']),
      // The template's placeholders are not a filled line.
      ...specced('c', 'approved', 'branch <name>, next action <one step>.', ['merged']),
    });
    expect(openLines(dir)).toEqual([
      'open: docs/handoffs/a.md · all slices merged · Now: run the live check',
      'open: docs/handoffs/b.md · slice 1 in progress · Now: none',
      'open: docs/handoffs/c.md · all slices merged · Now: none',
    ]);
  });

  it('AC-7: a handoff of an implemented or superseded spec is not open', () => {
    const finished = {
      ...specced('done', 'implemented # draft | approved | implemented', 'x', ['merged']),
      ...specced('old', 'superseded', 'x', ['not started']),
    };
    expect(openLines(repo({ ...AB, ...finished }).dir)).toEqual([A_LINE, B_LINE]);
    const none = repo({ ...TEMPLATE, ...finished }).dir;
    expect(openLines(none)).toEqual([]);
    expect(lines(none)).toContain(NOTHING);
  });

  it('AC-7: with no handoffs it says there is nothing to pick up', () => {
    for (const files of [TEMPLATE, {}]) {
      const { dir } = repo(files);
      expect(lines(dir)).toContain(NOTHING);
      expect(openLines(dir)).toEqual([]);
    }
  });

  it('AC-7: still lists a handoff with broken frontmatter, so its work is not hidden', () => {
    const { dir } = repo({ 'docs/handoffs/a.md': '# a\n\n## Next session\n\nNow: fix me\n' });
    expect(openLines(dir)).toEqual(['open: docs/handoffs/a.md · broken frontmatter · Now: fix me']);
  });

  it('AC-7: works from a subfolder, and reads the handoffs that are not committed', () => {
    const { dir } = repo(AB);
    write(dir, {
      'docs/handoffs/c.md': handoff(undefined, 'commit me'),
      'apps/web/x.txt': 'x',
    });
    const all = [A_LINE, B_LINE, 'open: docs/handoffs/c.md · no slices · Now: commit me'];
    expect(openLines(join(dir, 'apps/web'))).toEqual(all);
    expect(openLines(join(dir, 'docs/handoffs'))).toEqual(all);
  });

  it('AC-7: outside git it exits 1 with one handoffs: line on stderr and no stdout', () => {
    const dir = temp();
    write(dir, AB);
    const res = run(dir, { GIT_CEILING_DIRECTORIES: dirname(dir) });
    expect(res.stderr).toMatch(/^handoffs: [^\n]+\n$/);
    expect(res.stdout).toBe('');
    expect(res.status).toBe(1);
  });

  it('AC-7: handoffs() returns the output and code, and pnpm handoffs runs the script', async () => {
    const { dir } = repo(AB);
    // eslint-disable-next-line no-restricted-properties -- git in handoffs() inherits this env
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('GIT_')) vi.stubEnv(key, undefined);
    }
    const { handoffs } = await import('./handoffs-cli.ts');
    const result = handoffs(dir);
    expect(result).toMatchObject({ stderr: '', code: 0 });
    expect(result.stdout).toContain(`${A_LINE}\n${B_LINE}\n`);

    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(scripts['handoffs']).toBe('node packages/harness/src/bin/handoffs.ts');
  });

  it('AC-8: prints a cleanup line for a finished handoff, a merged branch and its worktree', () => {
    const r = repo({ ...AB, ...specced('done', 'implemented # a comment', 'x', ['merged']) });
    squashMerged(r, 'squashed');
    // main moves on, so the branch's tree differs from origin/main's.
    commit(r, 'later.txt');
    r.git('update-ref', 'refs/remotes/origin/main', 'main');
    branch(r, 'wip');
    // `current` and main would change nothing too, and neither is listed.
    r.git('switch', '-q', '-c', 'current');
    const path = worktree(r, '.claude/worktrees/squashed', 'squashed');
    const state = () => [
      r.git('for-each-ref'),
      r.git('worktree', 'list', '--porcelain'),
      r.git('status', '--porcelain'),
    ];
    const before = state();
    expect(lines(r.dir)).toEqual([
      A_LINE,
      B_LINE,
      'cleanup: docs/handoffs/done.md (spec implemented)',
      branchLine('squashed'),
      worktreeLine(path, 'squashed'),
      '',
    ]);
    expect(state(), 'read-only').toEqual(before);
  });

  it('AC-8: a handoff of a superseded spec is due for cleanup, after the open lines', () => {
    const { dir } = repo({ ...AB, ...specced('old', 'superseded', 'x', ['in progress']) });
    const due = 'cleanup: docs/handoffs/old.md (spec superseded)';
    expect(lines(dir)).toEqual([A_LINE, B_LINE, due, '']);
  });

  it('AC-8: says there is nothing to clean up when nothing is due', () => {
    expect(lines(repo({}).dir)).toEqual([NOTHING, NOTHING_DUE, '']);
    const r = repo(AB);
    branch(r, 'wip');
    worktree(r, '.claude/worktrees/wip', 'wip');
    expect(lines(r.dir)).toEqual([A_LINE, B_LINE, NOTHING_DUE, '']);
  });

  it('AC-8: from a linked worktree, lists only worktrees under .claude/worktrees/', () => {
    const r = repo({});
    squashMerged(r, 'finished');
    squashMerged(r, 'elsewhere');
    const finished = worktree(r, '.claude/worktrees/finished', 'finished');
    worktree(r, 'outside', 'elsewhere');
    worktree(r, '.claude/worktrees/detached', '--detach', 'main');
    const here = worktree(r, '.claude/worktrees/here', '-b', 'here', 'main');
    expect(cleanupLines(here)).toEqual([
      branchLine('elsewhere'),
      branchLine('finished'),
      worktreeLine(finished, 'finished'),
    ]);
  });

  it('AC-8: a conflicting branch and an orphan branch are not listed and do not fail', () => {
    const r = repo({});
    squashMerged(r, 'finished');
    branch(r, 'clash', 'same.txt');
    commit(r, 'same.txt', 'from main');
    r.git('update-ref', 'refs/remotes/origin/main', 'main');
    r.git('switch', '-q', '--orphan', 'gh-pages');
    commit(r, 'index.html');
    r.git('switch', '-q', 'main');
    expect(cleanupLines(r.dir)).toEqual([branchLine('finished')]);
  });

  it("AC-8: a tag with the branch's name does not change the name it prints", () => {
    const r = repo({});
    squashMerged(r, 'finished');
    const path = worktree(r, '.claude/worktrees/finished', 'finished');
    r.git('tag', 'finished', 'main');
    expect(cleanupLines(r.dir)).toEqual([branchLine('finished'), worktreeLine(path, 'finished')]);
  });

  it('AC-8: without origin/main, or outside git, prints one handoffs: line and exits 1', () => {
    const files = { ...AB, ...specced('done', 'implemented', 'x', ['merged']) };
    const r = repo(files);
    r.git('update-ref', '-d', 'refs/remotes/origin/main');
    expectFailure(r.dir, /origin\/main/);
    const dir = temp();
    write(dir, files);
    expectFailure(dir, /not a git repository/, { GIT_CEILING_DIRECTORIES: dirname(dir) });
  });

  it('AC-8: an unreadable handoff file gives one handoffs: line that names it', () => {
    const { dir } = repo(AB);
    // A directory can't be read as a file, also not by root.
    mkdirSync(join(dir, 'docs/handoffs/x.md'));
    expectFailure(dir, /x\.md/);
  });
});
