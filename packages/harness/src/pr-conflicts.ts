// `pnpm pr:conflicts [--head <ref>] <ref>...` (docs/specs/cross-pr-conflicts.md): would merging
// this branch with each open PR's head conflict? `--all --json <ref>...` checks every pair of
// refs instead, for .github/workflows/pr-conflicts.yml. Node built-ins only.
import { MergeTreeError, conflictPaths, failure, git, requireMergeTree } from './merge-tree.ts';

export interface PrConflictsResult {
  stdout: string;
  stderr: string;
  code: 0 | 1 | 2;
}

const USAGE = 'usage: pr-conflicts [--head <ref>] <ref>... | pr-conflicts --all --json <ref>...';
const MARKER = '<!-- pr-conflicts -->';

/** Runs `pr-conflicts` with `args` in `cwd` (inside a git work tree). */
export function prConflicts(args: string[], cwd: string): PrConflictsResult {
  try {
    return check(args, cwd);
  } catch (error) {
    if (!(error instanceof MergeTreeError)) throw error;
    return { stdout: '', stderr: `pr-conflicts: ${error.message}\n`, code: 2 };
  }
}

/** A fetched PR head; the group is the PR number. */
const PR_REF = /^(?:refs\/remotes\/)?origin\/pr\/(\d+)$/;

/** `#<n>` for a fetched PR head, else the ref name. */
const display = (ref: string) => ref.replace(PR_REF, '#$1');

/** The `--json` key: the bare PR number for a fetched PR head, else the ref name. */
const key = (ref: string) => ref.replace(PR_REF, '$1');

function requireCommits(cwd: string, refs: string[]): void {
  requireMergeTree(cwd);
  for (const ref of refs) {
    if (git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status !== 0) {
      throw new MergeTreeError(`unknown ref ${JSON.stringify(ref)}`);
    }
  }
}

/** Is `ref` already contained in `head`? */
function contains(cwd: string, head: string, ref: string): boolean {
  const res = git(cwd, ['merge-base', '--is-ancestor', ref, head]);
  if (res.status > 1) throw failure('merge-base', res);
  return res.status === 0;
}

/** Text safe in a Markdown table cell. */
const cell = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('|', '\\|');

/** A path as a code span, so `__tests__` or `@name` is not rendered as Markdown or a mention. */
function code(path: string): string {
  const runs = (path.match(/`+/g) ?? []).map((run) => run.length);
  const fence = '`'.repeat(Math.max(0, ...runs) + 1);
  const pad = runs.length ? ' ' : '';
  return `${fence}${pad}${cell(path)}${pad}${fence}`;
}

/** `--all --json`: a comment body for each ref that conflicts with another ref. */
function checkAll(cwd: string, refs: string[]) {
  if (refs.length) requireCommits(cwd, ['origin/main', ...refs]);
  const mainConflicts: string[] = [];
  const live: string[] = [];
  for (const ref of refs) {
    if (conflictPaths(cwd, 'origin/main', ref)) mainConflicts.push(key(ref));
    else live.push(ref);
  }

  const rows = new Map<string, string[]>();
  const addRow = (ref: string, other: string, paths: string[]) => {
    const row = `| ${cell(display(other))} | ${paths.map(code).join(', ')} |`;
    rows.set(ref, [...(rows.get(ref) ?? []), row]);
  };
  for (const [i, a] of live.entries()) {
    for (const b of live.slice(i + 1)) {
      // A stacked PR holds its parent's commits: not a pair that can merge in either order.
      if (contains(cwd, a, b) || contains(cwd, b, a)) continue;
      const paths = conflictPaths(cwd, a, b);
      if (!paths) continue;
      addRow(a, b, paths);
      addRow(b, a, paths);
    }
  }

  const comments: Record<string, string> = {};
  for (const [ref, lines] of rows) {
    const table = ['| PR | Files |', '| --- | --- |', ...lines].join('\n');
    const advice = 'Whichever merges second merges main again (`open-pr` step 2).';
    comments[key(ref)] = `${MARKER}\n\n${table}\n\n${advice}`;
  }
  return { mainConflicts, comments };
}

function check(args: string[], cwd: string): PrConflictsResult {
  let head = 'HEAD';
  let headGiven = false;
  let all = false;
  let json = false;
  const refs = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    const next = args[i + 1];
    if (arg === '--head' && next !== undefined) {
      head = args[++i] ?? head;
      headGiven = true;
    } else if (arg === '--all') all = true;
    else if (arg === '--json') json = true;
    else if (!arg.startsWith('-')) refs.add(arg);
    else throw new MergeTreeError(USAGE);
  }
  if (all !== json || (all && headGiven)) throw new MergeTreeError(USAGE);
  if (all) {
    const report = checkAll(cwd, [...refs]);
    return { stdout: `${JSON.stringify(report)}\n`, stderr: '', code: 0 };
  }
  if (refs.size === 0) {
    return { stdout: 'pr-conflicts: no open PRs to check\n', stderr: '', code: 0 };
  }

  requireCommits(cwd, [head, 'origin/main', ...refs]);

  let stdout = '';
  let checked = 0;
  let conflicting = 0;
  for (const ref of refs) {
    if (contains(cwd, head, ref)) continue;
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
