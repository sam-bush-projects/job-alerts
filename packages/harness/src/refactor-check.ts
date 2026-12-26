// `pnpm refactor:check --start | <tree> | --undo <tree>` (docs/specs/refactor-step.md): did a
// refactor change a protected file? `--start` prints the hash of the working tree, untracked files
// included; `<tree>` compares that snapshot with the files now. Neither changes the files or the
// index. `--undo <tree>` puts the files back to the snapshot, leaving the index and ignored files
// alone. Exits 0 when fine, 1 when a protected file was changed, added or deleted, and 2 when it
// can't compare or restore (one `refactor-check:` line on stderr).
// Protected: tests (`*.test.*`, `*.spec.*`, `e2e/`), `packages/test-utils/`, `test-fixtures/`,
// `conflict-autofix-fixture.ts`, root `vitest.*` and `playwright.config.ts`, `docs/specs/`,
// `packages/db/migrations/` and `src/schema.ts`, every `package.json`, the pnpm workspace and lock.
// Blind spot: a file that git ignores is in no snapshot, so a change to it isn't reported.
// Node built-ins only.
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { snapshotTree } from '../../../.claude/hooks/review-record.ts';

const PROTECTED = [
  /\.(test|spec)\.[^/]*$/,
  /(^|\/)(e2e|test-fixtures)\//,
  /^(packages\/test-utils|docs\/specs|packages\/db\/migrations)\//,
  /^packages\/harness\/src\/conflict-autofix-fixture\.ts$/,
  /^packages\/db\/src\/schema\.ts$/,
  /^(vitest\.[^/]*|playwright\.config\.ts|pnpm-workspace\.yaml|pnpm-lock\.yaml)$/,
  /(^|\/)package\.json$/,
];

export interface RefactorCheckResult {
  stdout: string;
  stderr: string;
  code: 0 | 1 | 2;
}

function git(cwd: string, args: string[], env: Record<string, string> = {}): string {
  const res = spawnSync('git', args, {
    cwd,
    // eslint-disable-next-line no-restricted-properties -- git inherits the parent env
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`git ${args[0]} failed: ${res.stderr.trim()}`);
  return res.stdout;
}

function checkTree(tree: string, cwd: string): string {
  const isHash = /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(tree);
  if (!isHash || git(cwd, ['cat-file', '-t', tree]).trim() !== 'tree') {
    throw new Error(`not a tree hash: ${JSON.stringify(tree)}`);
  }
  return tree;
}

/** The files that differ between `tree` and the working tree now. */
function changes(tree: string, cwd: string) {
  const now = snapshotTree(cwd);
  const diff = ['diff-tree', '-r', '--no-renames', '--name-status', '-z', tree, now.tree];
  // `<status>\0<path>\0` per file.
  const fields = git(now.top, diff).split('\0').slice(0, -1);
  const files = [];
  for (let i = 0; i < fields.length; i += 2) {
    files.push({ added: fields[i] === 'A', path: fields[i + 1] ?? '' });
  }
  return { top: now.top, tree: now.tree, files };
}

/**
 * Whether writing `path` would delete an ignored file: one that sits where a folder of the path
 * must be, or inside a folder that now has the path's name.
 */
function coversIgnored(top: string, path: string): boolean {
  const parts = path.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const prefix = parts.slice(0, i).join('/');
    const stat = lstatSync(join(top, prefix), { throwIfNoEntry: false });
    if (!stat) return false;
    // A folder on the way is fine, and so is a file at the path itself: it is in the snapshot.
    if (stat.isDirectory() !== (i === parts.length)) continue;
    const list = ['ls-files', '-o', '-i', '--exclude-standard', '-z', '--', prefix];
    return git(top, ['--literal-pathspecs', ...list]) !== '';
  }
  return false;
}

/** Removes a file and the folders that leaves empty. */
function removeFile(top: string, path: string): void {
  rmSync(join(top, path), { force: true });
  for (let dir = dirname(path); dir !== '.'; dir = dirname(dir)) {
    try {
      rmdirSync(join(top, dir));
    } catch {
      return;
    }
  }
}

const isIgnoreFile = (path: string) => /(^|\/)\.gitignore$/.test(path);

function undo(tree: string, cwd: string): RefactorCheckResult {
  const dir = mkdtempSync(join(tmpdir(), 'refactor-index-'));
  const env = { GIT_INDEX_FILE: join(dir, 'index') };
  const restored = new Set<string>();
  const failed: string[] = [];
  const putBack = (top: string, { added, path }: { added: boolean; path: string }) => {
    try {
      if (added) removeFile(top, path);
      else if (coversIgnored(top, path)) throw new Error('an ignored file is in the way');
      else git(top, ['checkout-index', '-f', '--', path], env);
      restored.add(path);
    } catch {
      failed.push(path);
    }
  };
  try {
    const first = changes(tree, cwd);
    git(first.top, ['read-tree', tree], env);
    // Ignore rules go first: a changed .gitignore must not make an ignored file look added.
    const rules = first.files.filter(({ path }) => isIgnoreFile(path));
    const others = first.files.filter(({ added, path }) => !added && !isIgnoreFile(path));
    for (const file of [...rules, ...others]) putBack(first.top, file);
    // Remove nothing if a restore failed: the ignore rules may be wrong.
    if (!failed.length) {
      const next = changes(tree, cwd);
      for (const file of next.files.filter(({ added }) => added)) putBack(next.top, file);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const left = changes(tree, cwd);
  if (failed.length || left.tree !== tree) {
    const paths = new Set([...failed, ...left.files.map(({ path }) => path)]);
    throw new Error(`could not restore ${[...paths].join(', ')}`);
  }
  return { stdout: `refactor-check: restored ${restored.size} files\n`, stderr: '', code: 0 };
}

function compare(tree: string, cwd: string): RefactorCheckResult {
  const now = snapshotTree(cwd);
  // One `<added>\t<deleted>\t<path>` record per file; binary files have `-` and count no lines.
  const diff = ['diff-tree', '-r', '--no-renames', '--numstat', '-z', tree, now.tree];
  const files = git(now.top, diff)
    .split('\0')
    .filter((record) => record !== '')
    .map((record) => {
      const [added, deleted, ...path] = record.split('\t');
      return { added: Number(added) || 0, deleted: Number(deleted) || 0, path: path.join('\t') };
    });
  const bad = files.filter(({ path }) => PROTECTED.some((pattern) => pattern.test(path)));
  if (bad.length) {
    const lines = bad.map(({ path }) => `refactor-check: protected file changed: ${path}\n`);
    return { stdout: lines.join(''), stderr: '', code: 1 };
  }
  const added = files.reduce((sum, file) => sum + file.added, 0);
  const deleted = files.reduce((sum, file) => sum + file.deleted, 0);
  const summary = `refactor-check: ${files.length} files changed, +${added} -${deleted}\n`;
  return { stdout: summary, stderr: '', code: 0 };
}

/** Runs `refactor-check --start | <tree> | --undo <tree>` in `cwd` (inside a git work tree). */
export function refactorCheck(args: string[], cwd: string): RefactorCheckResult {
  try {
    const [arg, ...rest] = args;
    if (arg === '--start' && !rest.length) {
      return { stdout: `${snapshotTree(cwd).tree}\n`, stderr: '', code: 0 };
    }
    const [hash, ...extra] = rest;
    if (arg === '--undo' && hash !== undefined && !extra.length) {
      return undo(checkTree(hash, cwd), cwd);
    }
    if (arg === undefined || arg.startsWith('-') || rest.length) {
      throw new Error('usage: refactor-check --start | <tree> | --undo <tree>');
    }
    return compare(checkTree(arg, cwd), cwd);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { stdout: '', stderr: `refactor-check: ${message.split('\n')[0]}\n`, code: 2 };
  }
}
