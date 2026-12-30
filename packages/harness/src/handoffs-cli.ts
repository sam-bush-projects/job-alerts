// `pnpm handoffs` (docs/specs/usage-handoff.md): the open handoffs, each with its next slice and
// `Now:` line, then the cleanup that is due. A handoff is open unless its spec is `implemented` or
// `superseded`. Reads the handoffs in the working tree, changes nothing and never fetches. Run by
// `bin/handoffs.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter.ts';
import { finishedStatus, handoffFiles, nowLine } from './handoffs.ts';
import { addsNothing, failure, git, MergeTreeError, requireMergeTree } from './merge-tree.ts';
import { section, table } from './specs.ts';

export interface HandoffsResult {
  stdout: string;
  stderr: string;
  code: 0 | 1;
}

/** The first slice that is not merged, with its state. */
function nextSlice(text: string): string {
  const rows = table(section(text, 'Slices'));
  if (rows.length === 0) return 'no slices';
  const row = rows.find((r) => r['State'] !== 'merged');
  return row ? `slice ${row['#']} ${row['State']}` : 'all slices merged';
}

function readHandoff(root: string, file: string): string {
  try {
    return readFileSync(join(root, 'docs/handoffs', file), 'utf8');
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code;
    throw new MergeTreeError(`cannot read docs/handoffs/${file}: ${reason}`);
  }
}

/** The `open:` line of a handoff, or its `cleanup:` line when its spec is finished. */
function handoffLine(root: string, file: string): string {
  const text = readHandoff(root, file);
  let slice: string;
  try {
    const spec = parseFrontmatter(file, text).frontmatter['spec'] ?? '';
    const status = finishedStatus(root, spec);
    if (status) return `cleanup: docs/handoffs/${file} (spec ${status})`;
    slice = spec === 'none' ? 'no slices' : nextSlice(text);
  } catch {
    // Still listed, so the work isn't lost. `pnpm check` says what is wrong with it.
    slice = 'broken frontmatter';
  }
  return `open: docs/handoffs/${file} · ${slice} · Now: ${nowLine(text) ?? 'none'}`;
}

/** Git's output, or the error for its failure. */
function gitOutput(cwd: string, args: string[]): string {
  const res = git(cwd, args);
  if (res.status !== 0) throw failure(args[0] ?? '', res);
  // Only the end: `%(HEAD)` starts a line with a space.
  return res.stdout.trimEnd();
}

/** The `cleanup:` lines for merged local branches, then for the worktrees on them. */
function mergedCleanup(root: string): string[] {
  requireMergeTree(root);
  const base = 'refs/remotes/origin/main';
  // Checked here: with no other branch, nothing else would notice that it is missing.
  const tree = git(root, ['rev-parse', '--verify', '--quiet', `${base}^{tree}`]);
  if (tree.status !== 0) {
    throw new MergeTreeError('origin/main not found; run git fetch origin main');
  }
  const baseTree = tree.stdout.trim();
  // `%(HEAD)` is `*` for the current branch. Full ref names: short ones can be ambiguous.
  const merged = gitOutput(root, ['for-each-ref', '--format=%(HEAD)%(refname)', 'refs/heads'])
    .split('\n')
    .filter((line) => line.startsWith(' '))
    .map((line) => line.slice(1))
    .filter((ref) => ref !== 'refs/heads/main' && addsNothing(root, base, baseTree, ref));
  const name = (ref: string) => ref.slice('refs/heads/'.length);
  const lines = merged.map((ref) => `cleanup: branch ${name(ref)} (merged into origin/main)`);

  const worktrees = gitOutput(root, ['worktree', 'list', '--porcelain'])
    .split('\n\n')
    .map((entry) => ({
      path: /^worktree (.*)$/m.exec(entry)?.[1] ?? '',
      ref: /^branch (.*)$/m.exec(entry)?.[1] ?? '',
    }));
  // The first entry is the main worktree, also when run from a linked one.
  const ours = `${worktrees[0]?.path}/.claude/worktrees/`;
  for (const { path, ref } of worktrees) {
    if (path.startsWith(ours) && merged.includes(ref)) {
      lines.push(`cleanup: worktree ${path} (branch ${name(ref)} merged)`);
    }
  }
  return lines;
}

export function handoffs(cwd: string): HandoffsResult {
  try {
    // The repo root, so a subfolder works too.
    const root = gitOutput(cwd, ['rev-parse', '--show-toplevel']);
    const lines = handoffFiles(root).map((file) => handoffLine(root, file));
    const open = lines.filter((line) => line.startsWith('open:'));
    const cleanup = [
      ...lines.filter((line) => line.startsWith('cleanup:')),
      ...mergedCleanup(root),
    ];
    // Everything is computed before anything is returned, so a failure prints only its own line.
    const stdout = [
      ...(open.length > 0 ? open : ['handoffs: nothing to pick up']),
      ...(cleanup.length > 0 ? cleanup : ['handoffs: nothing to clean up']),
    ];
    return { stdout: `${stdout.join('\n')}\n`, stderr: '', code: 0 };
  } catch (error) {
    if (!(error instanceof MergeTreeError)) throw error;
    return { stdout: '', stderr: `handoffs: ${error.message}\n`, code: 1 };
  }
}
