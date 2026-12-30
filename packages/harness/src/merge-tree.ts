// Simulates merges in memory with `git merge-tree --write-tree` (git 2.38 or later): no working
// tree, index or ref changes. Used by pr-conflicts.ts (would these two conflict?) and
// handoffs-cli.ts (would this branch add anything?). Node built-ins only.
import { spawnSync } from 'node:child_process';

export class MergeTreeError extends Error {}

export interface GitResult {
  status: number;
  stdout: string;
  stderr: string;
}

/** Runs git in `cwd`. Returns a non-zero status to the caller; throws only if git can't run. */
export function git(cwd: string, args: string[]): GitResult {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  if (res.error) throw new MergeTreeError(`git ${args[0]}: ${res.error.message}`);
  // No status: a signal killed git. That must not read as exit 1, "conflicts".
  if (res.status === null) throw new MergeTreeError(`git ${args[0]} was killed by ${res.signal}`);
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

/** The error for a git call that failed: its first stderr line. */
export function failure(command: string, res: GitResult): MergeTreeError {
  const first = res.stderr.trim().split('\n')[0] || `exit ${res.status}`;
  return new MergeTreeError(`git ${command} failed: ${first}`);
}

/** Throws when git is older than 2.38, the first with `merge-tree --write-tree`. */
export function requireMergeTree(cwd: string): void {
  const [, major, minor] = /git version (\d+)\.(\d+)/.exec(git(cwd, ['version']).stdout) ?? [];
  if (Number(major) < 2 || (Number(major) === 2 && Number(minor) < 38)) {
    throw new MergeTreeError('needs git 2.38 or later');
  }
}

/** The conflicted paths of merging `ref` into `base`, or null when it merges cleanly. */
export function conflictPaths(cwd: string, base: string, ref: string): string[] | null {
  const merge = ['merge-tree', '--write-tree', '--name-only', '--no-messages', base, ref];
  const res = git(cwd, ['-c', 'core.quotePath=false', ...merge]);
  if (res.status === 0) return null;
  if (res.status !== 1) throw failure('merge-tree', res);
  // The first line is the merged tree's ID.
  const paths = res.stdout.split('\n').slice(1);
  return [...new Set(paths.filter((path) => path !== ''))];
}

/**
 * Whether merging `ref` into `base`, whose tree is `baseTree`, would change nothing, as after a
 * squash merge. A conflict is a change. Unrelated histories are allowed: an orphan branch must not
 * fail the caller.
 */
export function addsNothing(cwd: string, base: string, baseTree: string, ref: string): boolean {
  const merge = ['merge-tree', '--write-tree', '--allow-unrelated-histories', base, ref];
  const res = git(cwd, merge);
  if (res.status === 1) return false;
  if (res.status !== 0) throw failure('merge-tree', res);
  return res.stdout.split('\n')[0] === baseTree;
}
