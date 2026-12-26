// `pnpm refactor:check --start | <tree>` (docs/specs/refactor-step.md): did a refactor change a
// protected file? `--start` prints the hash of the working tree, untracked files included;
// `<tree>` compares that snapshot with the files now. Neither changes the files or the index.
// Exits 0 when fine, 1 when a protected file was changed, added or deleted, and 2 when it can't
// compare (one `refactor-check:` line on stderr).
// Protected: tests (`*.test.*`, `*.spec.*`, `e2e/`), `packages/test-utils/`, `test-fixtures/`,
// `conflict-autofix-fixture.ts`, root `vitest.*` and `playwright.config.ts`, `docs/specs/`,
// `packages/db/migrations/` and `src/schema.ts`, every `package.json`, the pnpm workspace and lock.
// Blind spot: a file that git ignores is in no snapshot, so a change to it isn't reported.
// Node built-ins only.
import { spawnSync } from 'node:child_process';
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

function git(cwd: string, args: string[]): string {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`git ${args[0]} failed: ${res.stderr.trim()}`);
  return res.stdout;
}

function compare(tree: string, cwd: string): RefactorCheckResult {
  const isHash = /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(tree);
  if (!isHash || git(cwd, ['cat-file', '-t', tree]).trim() !== 'tree') {
    throw new Error(`not a tree hash: ${JSON.stringify(tree)}`);
  }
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

/** Runs `refactor-check --start | <tree>` in `cwd` (inside a git work tree). */
export function refactorCheck(args: string[], cwd: string): RefactorCheckResult {
  try {
    const [arg, ...rest] = args;
    if (arg === '--start' && !rest.length) {
      return { stdout: `${snapshotTree(cwd).tree}\n`, stderr: '', code: 0 };
    }
    if (arg === undefined || arg.startsWith('-') || rest.length) {
      throw new Error('usage: refactor-check --start | <tree>');
    }
    return compare(arg, cwd);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { stdout: '', stderr: `refactor-check: ${message.split('\n')[0]}\n`, code: 2 };
  }
}
