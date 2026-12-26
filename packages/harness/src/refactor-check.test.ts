/**
 * Spec: docs/specs/refactor-step.md (slice 2: AC-5 and AC-6; slice 3: AC-8).
 *
 * `packages/harness/src/bin/refactor-check.ts` (`pnpm refactor:check`): `--start` prints the
 * tree hash of the working tree; `<tree>` compares it with the files now; `--undo <tree>` puts
 * the files back. Exit 0, 1 when a protected file changed, 2 for anything it can't compare or
 * restore.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const SCRIPT = join(REPO_ROOT, 'packages/harness/src/bin/refactor-check.ts');

/** One path or more of each protected kind in the spec's list. */
const PROTECTED = [
  'apps/x/src/a.test.ts',
  'apps/x/src/a.spec.tsx',
  'e2e/flows/log in.ts',
  'packages/test-utils/src/helper.ts',
  'apps/x/test-fixtures/page.html',
  'packages/harness/src/conflict-autofix-fixture.ts',
  'vitest.config.ts',
  'vitest.workspace-projects.ts',
  'playwright.config.ts',
  'docs/specs/x.md',
  'packages/db/migrations/0001_x.sql',
  'packages/db/src/schema.ts',
  'package.json',
  'apps/x/package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
];
/** Look like protected files, but aren't. */
const NEAR_MISSES = [
  'packages/db/src/client.ts',
  'apps/x/src/vitest-helper.ts',
  'apps/x/src/schema.ts',
  'docs/setup.md',
];

/** Parent env without GIT_* variables, so the temp repos never point at the real one. */
function cleanEnv(): NodeJS.ProcessEnv {
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  return env;
}

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'refactor-check-'));
  temps.push(dir);
  return dir;
};

/**
 * A temp SHA-256 repo whose base commit holds `src/a.ts` and `paths`, then work that isn't
 * committed: a staged edit, the same file edited again, and an untracked file.
 */
function makeRepo(paths: string[] = []) {
  const dir = tmp();
  const git = (args: string[], env: Record<string, string> = {}) => {
    const res = spawnSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: dir, encoding: 'utf8', env: { ...cleanEnv(), ...env } },
    );
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout;
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const read = (path: string) => readFileSync(join(dir, path), 'utf8');
  const has = (path: string) => existsSync(join(dir, path));
  const remove = (path: string) => rmSync(join(dir, path), { recursive: true });
  /** What `--undo` must leave as it found it: the status, the staged work and the index. */
  const state = () => ({
    status: git(['status', '--porcelain', '-uall']),
    staged: git(['diff', '--cached']),
    index: git(['ls-files', '-s']),
  });
  /** Deletes the loose object of `path` in `tree`, so git can't write that file back. */
  const loseBlob = (tree: string, path: string) => {
    const blob = git(['rev-parse', `${tree}:${path}`]).trim();
    remove(`.git/objects/${blob.slice(0, 2)}/${blob.slice(2)}`);
  };
  git(['init', '-q', '-b', 'main', '--object-format=sha256']);
  write('src/a.ts', 'a1\na2\na3\n');
  for (const path of paths) write(path, `base of ${path}\n`);
  git(['add', '-A']);
  git(['commit', '-q', '--no-verify', '-m', 'base']);
  write('src/a.ts', 'a1\na2 staged\na3\n');
  git(['add', 'src/a.ts']);
  write('src/a.ts', 'a1\na2 unstaged\na3\n');
  write('src/new dir/untracked.ts', 'u1\n');
  return { dir, git, write, read, has, remove, state, loseBlob };
}

function run(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: cleanEnv(),
  });
}

function start(cwd: string) {
  const res = run(cwd, '--start');
  expect(res.status, res.stderr).toBe(0);
  return res.stdout.trim();
}

function expectProtected(cwd: string, tree: string, paths: string[]) {
  const res = run(cwd, tree);
  expect(res.stderr).toBe('');
  expect(res.stdout.trimEnd().split('\n').sort()).toEqual(
    paths.map((path) => `refactor-check: protected file changed: ${path}`).sort(),
  );
  expect(res.status).toBe(1);
}

function expectRestored(res: ReturnType<typeof run>, files: number) {
  expect(res.stderr).toBe('');
  expect(res.stdout).toBe(`refactor-check: restored ${files} files\n`);
  expect(res.status).toBe(0);
}

function expectError(res: ReturnType<typeof run>) {
  expect(res.stdout).toBe('');
  expect(res.stderr).toMatch(/^refactor-check: [^\n]+\n$/);
  expect(res.status).toBe(2);
}

describe('refactor-step', () => {
  it("AC-5: --start prints the working tree's hash and leaves git status and the index alone", () => {
    const { dir, git } = makeRepo();
    const state = () => [git(['status', '--porcelain', '-uall']), git(['ls-files', '-s'])];
    const before = state();

    const res = run(dir, '--start');

    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toMatch(/^[0-9a-f]{64}\n$/);
    expect(state()).toEqual(before);
    const env = { GIT_INDEX_FILE: join(tmp(), 'index') };
    git(['read-tree', 'HEAD'], env);
    git(['add', '-A'], env);
    expect(res.stdout).toBe(git(['write-tree'], env));
  });

  it('AC-5: after one source file is edited, <tree> counts it and its lines and exits 0', () => {
    const { dir, write } = makeRepo();
    const tree = start(dir);
    write('src/a.ts', 'a1\nnew 1\nnew 2\na3\n');

    const res = run(dir, tree);

    expect(res.stderr).toBe('');
    expect(res.stdout).toBe('refactor-check: 1 files changed, +2 -1\n');
    expect(res.status).toBe(0);
  });

  it('AC-6: a changed file of each protected kind gets its own line, and exit 1', () => {
    const { dir, write } = makeRepo(PROTECTED);
    const tree = start(dir);
    for (const path of [...PROTECTED, 'src/a.ts']) write(path, 'changed\n');
    expectProtected(dir, tree, PROTECTED);
  });

  it('AC-6: an added file of each protected kind gets its own line, and exit 1', () => {
    const { dir, write } = makeRepo();
    const tree = start(dir);
    for (const path of PROTECTED) write(path, 'added\n');
    expectProtected(dir, tree, PROTECTED);
  });

  it('AC-6: a deleted file of each protected kind gets its own line, and exit 1', () => {
    const { dir, remove } = makeRepo(PROTECTED);
    const tree = start(dir);
    for (const path of PROTECTED) remove(path);
    expectProtected(dir, tree, PROTECTED);
  });

  it('AC-6: a test file moved into the source still counts as a deleted test', () => {
    const test = 'apps/x/src/a.test.ts';
    const { dir, write, remove } = makeRepo([test]);
    const tree = start(dir);
    write('apps/x/src/moved.ts', `base of ${test}\n`);
    remove(test);
    expectProtected(dir, tree, [test]);
  });

  it('AC-6: files that only look like protected ones pass', () => {
    const { dir, write } = makeRepo(NEAR_MISSES);
    const tree = start(dir);
    for (const path of NEAR_MISSES) write(path, 'changed\n');

    const res = run(dir, tree);

    expect(res.stdout).toBe('refactor-check: 4 files changed, +4 -4\n');
    expect(res.status).toBe(0);
  });

  it.each([
    ['an unknown hash', ['0123456789abcdef'.repeat(4)]],
    ['a word that is no hash', ['not-a-hash']],
    ['no argument', []],
    ['an argument after --start', ['--start', 'extra']],
    ['two hashes', ['0'.repeat(64), '0'.repeat(64)]],
  ])('AC-6: %s exits 2 with one refactor-check: line', (_, args) => {
    expectError(run(makeRepo().dir, ...args));
  });

  it.each(['--start', '0'.repeat(64)])('AC-6: `%s` outside a git repo exits 2', (arg) => {
    expectError(run(tmp(), arg));
  });

  it('AC-8: --undo restores changed and deleted files, removes added ones and matches <tree>', () => {
    const { dir, write, read, has, remove, state } = makeRepo(['src/b.ts', 'src/gone.ts']);
    write('.gitignore', 'ignored/\n');
    write('ignored/kept.txt', 'kept\n');
    remove('src/gone.ts');
    const tree = start(dir);
    const before = state();

    write('src/a.ts', 'refactored\n');
    remove('src/b.ts');
    remove('src/new dir/untracked.ts');
    write('src/helper.ts', 'helper\n');
    write('src/brand new/in er/a helper.ts', 'helper\n');
    write('ignored/later.txt', 'later\n');

    expectRestored(run(dir, '--undo', tree), 5);

    expect(start(dir)).toBe(tree);
    // Work that wasn't committed before --start is still there, and what was staged still is.
    expect(read('src/a.ts')).toBe('a1\na2 unstaged\na3\n');
    expect(read('src/new dir/untracked.ts')).toBe('u1\n');
    expect(read('src/b.ts')).toBe('base of src/b.ts\n');
    expect(has('src/gone.ts')).toBe(false);
    expect(has('src/helper.ts')).toBe(false);
    // The folders that the added file leaves empty go too.
    expect(has('src/brand new')).toBe(false);
    expect(read('ignored/kept.txt')).toBe('kept\n');
    expect(read('ignored/later.txt')).toBe('later\n');
    expect(state()).toEqual(before);
  });

  it('AC-8: --undo run from a subfolder restores files all over the repo', () => {
    const spec = 'docs/specs/x.md';
    const { dir, write, read, has, remove, state } = makeRepo([spec, 'package.json']);
    const tree = start(dir);
    const before = state();

    remove(spec);
    write('package.json', 'refactored\n');
    write('apps/x/test-fixtures/extra.json', '{}\n');

    expectRestored(run(join(dir, 'src'), '--undo', tree), 3);

    expect(start(dir)).toBe(tree);
    expect(read(spec)).toBe(`base of ${spec}\n`);
    expect(read('package.json')).toBe('base of package.json\n');
    expect(has('apps/x/test-fixtures/extra.json')).toBe(false);
    expect(state()).toEqual(before);
  });

  it('AC-8: --undo restores a file that a folder of the same name replaced', () => {
    const { dir, write, read, remove, state } = makeRepo();
    const tree = start(dir);
    const before = state();

    remove('src/a.ts');
    write('src/a.ts/index.ts', 'split up\n');

    const res = run(dir, '--undo', tree);

    expect(res.stderr).toBe('');
    expect(res.stdout).toMatch(/^refactor-check: restored \d+ files\n$/);
    expect(res.status).toBe(0);
    expect(read('src/a.ts')).toBe('a1\na2 unstaged\na3\n');
    expect(start(dir)).toBe(tree);
    expect(state()).toEqual(before);
  });

  it.each([
    ['emptied', '.gitignore', 'ignored/\n', ''],
    ['deleted', '.gitignore', 'ignored/\n', null],
    ['added to un-ignore it', 'ignored/.gitignore', null, '!kept.txt\n'],
  ])(
    'AC-8: a .gitignore %s after --start does not get an ignored file deleted',
    (_, rules, atStart, afterStart) => {
      const { dir, write, read, has, remove } = makeRepo();
      // For the added case the parent rule ignores the files, not the folder, so it can be undone.
      if (atStart === null) write('.gitignore', 'ignored/*.txt\n');
      else write(rules, atStart);
      write('ignored/kept.txt', 'kept\n');
      const tree = start(dir);

      if (afterStart === null) remove(rules);
      else write(rules, afterStart);

      expectRestored(run(dir, '--undo', tree), 1);

      expect(read('ignored/kept.txt')).toBe('kept\n');
      if (atStart === null) expect(has(rules)).toBe(false);
      else expect(read(rules)).toBe(atStart);
      expect(start(dir)).toBe(tree);
    },
  );

  it('AC-8: when a file can not be restored, it exits 2, names it and removes nothing', () => {
    const { dir, write, read, loseBlob } = makeRepo();
    const tree = start(dir);
    write('src/a.ts', 'refactored\n');
    write('src/added.ts', 'added\n');
    loseBlob(tree, 'src/a.ts');

    const res = run(dir, '--undo', tree);

    expectError(res);
    expect(res.stderr).toContain('src/a.ts');
    expect(read('src/added.ts')).toBe('added\n');
  });

  it('AC-8: a folder that replaced a file is kept when it holds an ignored file', () => {
    const { dir, write, read, remove } = makeRepo();
    write('.gitignore', '*.log\n');
    const tree = start(dir);
    remove('src/a.ts');
    write('src/a.ts/kept.log', 'kept\n');

    const res = run(dir, '--undo', tree);

    expectError(res);
    expect(res.stderr).toContain('src/a.ts');
    expect(read('src/a.ts/kept.log')).toBe('kept\n');
  });

  it('AC-8: when .gitignore can not be restored, the ignored file it covered is kept', () => {
    const { dir, write, read, loseBlob } = makeRepo();
    write('.gitignore', 'ignored/\n');
    write('ignored/kept.txt', 'kept\n');
    const tree = start(dir);
    write('.gitignore', '');
    loseBlob(tree, '.gitignore');

    const res = run(dir, '--undo', tree);

    expectError(res);
    expect(res.stderr).toContain('.gitignore');
    expect(read('ignored/kept.txt')).toBe('kept\n');
  });

  it.each([
    ['an unknown hash', () => ['0123456789abcdef'.repeat(4)]],
    ['a word that is no hash', () => ['not-a-hash']],
    ['the hash of a file, not of a tree', (tree: string, blob: string) => [blob]],
    ['no hash', () => []],
    ['two hashes', (tree: string) => [tree, tree]],
  ])('AC-8: --undo with %s exits 2 and changes nothing', (_, args) => {
    const { dir, git, write, read, state } = makeRepo();
    const tree = start(dir);
    const blob = git(['rev-parse', `${tree}:src/a.ts`]).trim();
    write('src/a.ts', 'refactored\n');
    write('src/added.ts', 'added\n');
    const before = state();

    expectError(run(dir, '--undo', ...args(tree, blob)));

    expect(state()).toEqual(before);
    expect(read('src/a.ts')).toBe('refactored\n');
    expect(read('src/added.ts')).toBe('added\n');
    // The same repo accepts its real snapshot, so it was the arguments that were refused.
    expectRestored(run(dir, '--undo', tree), 2);
  });

  it('AC-8: --undo outside a git repo exits 2 and changes nothing', () => {
    const { dir, write } = makeRepo();
    const tree = start(dir);
    write('src/a.ts', 'refactored\n');
    const outside = tmp();
    writeFileSync(join(outside, 'keep.ts'), 'keep\n');

    expectError(run(outside, '--undo', tree));

    expect(readFileSync(join(outside, 'keep.ts'), 'utf8')).toBe('keep\n');
    // The same hash works inside its repo.
    expectRestored(run(dir, '--undo', tree), 1);
  });
});
