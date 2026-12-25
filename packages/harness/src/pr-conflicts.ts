// `pnpm pr:conflicts [--head <ref>] <ref>...` (docs/specs/cross-pr-conflicts.md): would merging
// this branch with each open PR's head conflict? Node built-ins only.
import { MergeTreeError, conflictPaths, failure, git, requireMergeTree } from './merge-tree.ts';

export interface PrConflictsResult {
  stdout: string;
  stderr: string;
  code: 0 | 1 | 2;
}

/** Runs `pr-conflicts [--head <ref>] <ref>...` in `cwd` (inside a git work tree). */
export function prConflicts(args: string[], cwd: string): PrConflictsResult {
  try {
    return check(args, cwd);
  } catch (error) {
    if (!(error instanceof MergeTreeError)) throw error;
    return { stdout: '', stderr: `pr-conflicts: ${error.message}\n`, code: 2 };
  }
}

/** `#<n>` for a fetched PR head, else the ref name. */
const display = (ref: string) => ref.replace(/^(?:refs\/remotes\/)?origin\/pr\/(\d+)$/, '#$1');

function check(args: string[], cwd: string): PrConflictsResult {
  let head = 'HEAD';
  const refs = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    const next = args[i + 1];
    if (arg === '--head' && next !== undefined) head = args[++i] ?? head;
    else if (!arg.startsWith('-')) refs.add(arg);
    else throw new MergeTreeError('usage: pr-conflicts [--head <ref>] <ref>...');
  }
  if (refs.size === 0) {
    return { stdout: 'pr-conflicts: no open PRs to check\n', stderr: '', code: 0 };
  }

  requireMergeTree(cwd);
  for (const ref of [head, 'origin/main', ...refs]) {
    if (git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status !== 0) {
      throw new MergeTreeError(`unknown ref ${JSON.stringify(ref)}`);
    }
  }

  let stdout = '';
  let checked = 0;
  let conflicting = 0;
  for (const ref of refs) {
    const contained = git(cwd, ['merge-base', '--is-ancestor', ref, head]);
    if (contained.status === 0) continue;
    if (contained.status !== 1) throw failure('merge-base', contained);
    if (conflictPaths(cwd, 'origin/main', ref)) {
      stdout += `pr-conflicts: ${display(ref)} conflicts with origin/main (GitHub shows it), skipped\n`;
      continue;
    }
    checked++;
    const paths = conflictPaths(cwd, head, ref);
    if (!paths) continue;
    conflicting++;
    stdout += `pr-conflicts: HEAD conflicts with ${display(ref)} in ${paths.join(', ')}\n`;
  }
  stdout += conflicting
    ? `pr-conflicts: conflicts with ${conflicting} of ${checked} open PRs\n`
    : `pr-conflicts: no conflicts (open PRs checked: ${checked})\n`;
  return { stdout, stderr: '', code: conflicting ? 1 : 0 };
}
