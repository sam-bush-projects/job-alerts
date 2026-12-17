// The core-lines rule and `pnpm slice:size` (docs/specs/vertical-slices.md, AC-8 and the
// 2026-12-17 Decision). Core lines are additions plus deletions in `git diff -w --numstat`
// from the merge base with the base ref, plus every line of untracked files, excluding
// lockfiles, files under a `test-fixtures/` directory and Drizzle's migrations/meta snapshots.
// Limits (target and hard cap) come from the AGENTS.md Limits table.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readLimit } from './specs.ts';

const LOCKFILES = new Set(['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']);

/** Whether a changed file (repo-relative, `/`-separated) counts toward core lines. */
export function isCoreFile(path: string): boolean {
  const parts = path.split('/');
  if (LOCKFILES.has(parts.at(-1) ?? '')) return false;
  if (parts.slice(0, -1).includes('test-fixtures')) return false;
  return !path.startsWith('packages/db/migrations/meta/');
}

/** Additions plus deletions of core files in `git diff --numstat` output (`\n` or NUL records). */
export function coreLines(numstat: string): number {
  let total = 0;
  for (const record of numstat.split(/[\n\0]/)) {
    const match = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(record);
    if (!match || !isCoreFile(match[3] ?? '')) continue;
    for (const n of [match[1], match[2]]) if (n !== '-') total += Number(n);
  }
  return total;
}

/** The spec files among `paths`: `docs/specs/*.md` except README.md and _template.md, sorted. */
export function specsTouched(paths: string[]): string[] {
  const specs = paths.filter(
    (p) => /^docs\/specs\/[^/]+\.md$/.test(p) && !/\/(README|_template)\.md$/.test(p),
  );
  return [...new Set(specs)].sort();
}

export interface SliceSizeResult {
  stdout: string;
  stderr: string;
  code: 0 | 1 | 2;
}

class SliceSizeError extends Error {}

/** Runs `slice-size [--base <ref>]` in `cwd` (inside a git work tree). */
export function sliceSize(args: string[], cwd: string): SliceSizeResult {
  try {
    return measure(args, cwd);
  } catch (error) {
    if (!(error instanceof SliceSizeError)) throw error;
    return { stdout: '', stderr: `slice-size: ${error.message}\n`, code: 2 };
  }
}

function git(cwd: string, args: string[]): string {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  if (res.error) throw new SliceSizeError(`git ${args[0]}: ${res.error.message}`);
  if (res.status !== 0) {
    const first = res.stderr.trim().split('\n')[0] || `exit ${res.status}`;
    throw new SliceSizeError(`git ${args[0]} failed: ${first}`);
  }
  return res.stdout;
}

function measure(args: string[], cwd: string): SliceSizeResult {
  let base = 'origin/main';
  for (let i = 0; i < args.length; i++) {
    const next = args[i + 1];
    if (args[i] === '--base' && next !== undefined) base = args[++i] ?? base;
    else
      throw new SliceSizeError(
        `unknown argument ${JSON.stringify(args[i])} (usage: slice-size [--base <ref>])`,
      );
  }
  if (base === '' || base.startsWith('-'))
    throw new SliceSizeError(`bad base ref ${JSON.stringify(base)}`);

  const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
  let agentsMd: string;
  try {
    agentsMd = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  } catch {
    throw new SliceSizeError(`cannot read ${join(root, 'AGENTS.md')}`);
  }
  const target = readLimit(agentsMd, 'Core lines per slice');
  if (Number.isNaN(target))
    throw new SliceSizeError('AGENTS.md Limits has no `Core lines per slice` row');
  const cap = readLimit(agentsMd, 'Core lines per slice, hard cap');
  if (Number.isNaN(cap)) {
    throw new SliceSizeError('AGENTS.md Limits has no `Core lines per slice, hard cap` row');
  }

  const found = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${base}^{commit}`], {
    cwd: root,
    stdio: 'pipe',
  });
  if (found.status !== 0) throw new SliceSizeError(`base ref ${JSON.stringify(base)} not found`);
  // From the merge base, so commits that landed on the base after the branch was cut don't count.
  const from = git(root, ['merge-base', base, 'HEAD']).trim();
  const numstat = git(root, ['diff', '-w', '--numstat', '--no-renames', '-z', from, '--']);
  const tracked = numstat
    .split('\0')
    .map((rec) => /^(?:-|\d+)\t(?:-|\d+)\t(.+)$/.exec(rec)?.[1])
    .filter((p): p is string => p !== undefined);

  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z'])
    .split('\0')
    .filter((p) => p !== '');
  let untrackedLines = 0;
  for (const path of untracked.filter(isCoreFile)) {
    let data: Buffer;
    try {
      data = readFileSync(join(root, path));
    } catch {
      continue;
    }
    if (data.includes(0)) continue; // binary
    let n = 0;
    for (const byte of data) if (byte === 0x0a) n++;
    if (data.length > 0 && data[data.length - 1] !== 0x0a) n++;
    untrackedLines += n;
  }

  const total = coreLines(numstat) + untrackedLines;
  const specs = specsTouched([...tracked, ...untracked]);
  let line = `slice-size: ${total} core lines (target ${target}, cap ${cap}), specs touched: ${specs.length ? specs.join(', ') : 'none'}`;
  if (total > cap) line += ' — over cap';
  else if (total > target) line += ' — over target: say why it is one slice under Risks';
  if (specs.length > 1) line += ' — more than one spec';
  return { stdout: `${line}\n`, stderr: '', code: total > cap || specs.length > 1 ? 1 : 0 };
}
