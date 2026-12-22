// The core-lines rule (docs/specs/vertical-slices.md, AC-8 and AC-11): what counts toward a
// slice's size. Shared by the retro's `Core lines` column and `pnpm slice:size`
// (`packages/harness/src/slice-size.ts` imports it by relative path).

const LOCKFILES = new Set(['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']);

/** Whether a changed file (repo-relative, `/`-separated) counts toward core lines. */
export function isCoreFile(path: string): boolean {
  const parts = path.split('/');
  if (LOCKFILES.has(parts.at(-1) ?? '')) return false;
  if (parts.slice(0, -1).includes('test-fixtures')) return false;
  return !path.startsWith('packages/db/migrations/meta/');
}

/** Additions plus deletions of core files, or `'?'` when the PR has no file stats. */
export function prCoreLines(
  files?: { path: string; additions: number; deletions: number }[],
): number | '?' {
  if (!files || files.length === 0) return '?';
  let total = 0;
  for (const f of files) if (isCoreFile(f.path)) total += f.additions + f.deletions;
  return total;
}
