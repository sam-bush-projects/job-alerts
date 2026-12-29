// `pnpm handoffs` (docs/specs/usage-handoff.md): the open handoffs, each with its next slice and
// `Now:` line. A handoff is open unless its spec is `implemented` or `superseded`. Reads the working
// tree, changes nothing and never fetches. Run by `bin/handoffs.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter.ts';
import { finishedStatus, handoffFiles, nowLine } from './handoffs.ts';
import { failure, git, MergeTreeError } from './merge-tree.ts';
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

/** The `open:` line of a handoff, or undefined when its spec is finished. */
function openLine(root: string, file: string): string | undefined {
  const text = readFileSync(join(root, 'docs/handoffs', file), 'utf8');
  let slice: string;
  try {
    const spec = parseFrontmatter(file, text).frontmatter['spec'] ?? '';
    if (finishedStatus(root, spec)) return undefined;
    slice = spec === 'none' ? 'no slices' : nextSlice(text);
  } catch {
    // Still listed, so the work isn't lost. `pnpm check` says what is wrong with it.
    slice = 'broken frontmatter';
  }
  return `open: docs/handoffs/${file} · ${slice} · Now: ${nowLine(text) ?? 'none'}`;
}

export function handoffs(cwd: string): HandoffsResult {
  try {
    // The repo root, so a subfolder works too.
    const top = git(cwd, ['rev-parse', '--show-toplevel']);
    if (top.status !== 0) throw failure('rev-parse', top);
    const root = top.stdout.trimEnd();
    const open = handoffFiles(root)
      .map((file) => openLine(root, file))
      .filter((line) => line !== undefined);
    const stdout = `${open.join('\n') || 'handoffs: nothing to pick up'}\n`;
    return { stdout, stderr: '', code: 0 };
  } catch (error) {
    if (!(error instanceof MergeTreeError)) throw error;
    return { stdout: '', stderr: `handoffs: ${error.message}\n`, code: 1 };
  }
}
