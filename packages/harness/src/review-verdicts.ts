// `pnpm review:verdicts [--base <ref>]`: does this branch need a security review? With --check
// (no --base), do the verdict lines of the PR description pass? (docs/specs/review-verdicts.md).
// Compares the committed HEAD with its merge base with the base.
// The globs of HEAD, of that merge base and of the merge base with origin/main all count, so a
// branch can't drop one to avoid its own review, whatever --base is.
import { spawnSync } from 'node:child_process';
import { verdictProblems } from './pr-verdicts.ts';
import { LIST, parsePatterns, sensitivePaths } from './security-paths.ts';

export interface ReviewVerdictsResult {
  stdout: string;
  stderr: string;
  code: 0 | 1 | 2;
}

class ReviewVerdictsError extends Error {}

/**
 * Runs `review-verdicts [--base <ref> | --check]` in `cwd` (inside a git work tree). `body` is the
 * PR description, which only --check reads.
 */
export function reviewVerdicts(args: string[], cwd: string, body?: string): ReviewVerdictsResult {
  try {
    return { ...run(args, cwd, body), stderr: '' };
  } catch (error) {
    if (!(error instanceof ReviewVerdictsError)) throw error;
    return { stdout: '', stderr: `review-verdicts: ${error.message}\n`, code: 2 };
  }
}

function git(cwd: string, args: string[]): string {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  if (res.error) throw new ReviewVerdictsError(`git ${args[0]}: ${res.error.message}`);
  if (res.status !== 0) {
    const first = res.stderr.trim().split('\n')[0] || `exit ${res.status}`;
    throw new ReviewVerdictsError(`git ${args[0]} failed: ${first}`);
  }
  return res.stdout;
}

/** The globs in the list at a commit; none if the commit has no list. */
function patternsAt(cwd: string, commit: string): string[] {
  const found = git(cwd, ['ls-tree', '--full-tree', '--name-only', commit, LIST]);
  return found === '' ? [] : parsePatterns(git(cwd, ['show', `${commit}:${LIST}`]));
}

function run(args: string[], cwd: string, body: string | undefined) {
  const main = 'origin/main';
  let base: string | undefined;
  let check = false;
  for (let i = 0; i < args.length; i++) {
    const next = args[i + 1];
    if (args[i] === '--base' && next !== undefined) base = args[++i];
    else if (args[i] === '--check') check = true;
    else
      throw new ReviewVerdictsError(
        `unknown argument ${JSON.stringify(args[i])} (usage: review-verdicts [--base <ref> | --check])`,
      );
  }
  // The check judges the whole PR: a later base would hide sensitive paths.
  if (check && base !== undefined) throw new ReviewVerdictsError('--check takes no --base');
  if (check && body === undefined)
    throw new ReviewVerdictsError('PR_BODY is not set; --check reads the PR description from it');
  base ??= main;
  if (base === '' || base.startsWith('-'))
    throw new ReviewVerdictsError(`bad base ref ${JSON.stringify(base)}`);

  const from = git(cwd, ['merge-base', base, 'HEAD']).trim();
  const own = patternsAt(cwd, 'HEAD');
  if (own.length === 0) throw new ReviewVerdictsError(`${LIST} is missing or has no paths in HEAD`);
  const globs = [...own, ...patternsAt(cwd, from)];
  if (base !== main) globs.push(...patternsAt(cwd, git(cwd, ['merge-base', main, 'HEAD']).trim()));

  // Without rename detection, a renamed file is listed under both names.
  const diff = ['diff', '--name-only', '--no-renames', '--no-relative', '-z', from, 'HEAD'];
  const changed = git(cwd, diff).split('\0').filter(Boolean);
  // A file name may hold a newline; each output line stays one line.
  const paths = sensitivePaths(changed, globs).map((path) => path.replace(/\p{Cc}/gu, '?'));
  if (check) {
    const problems = verdictProblems(body ?? '', changed, paths);
    const stdout = problems.map((problem) => `review-verdicts: ${problem}\n`).join('');
    return { stdout, code: problems.length > 0 ? (1 as const) : (0 as const) };
  }
  const verdict = paths.length > 0 ? `required: ${paths.join(', ')}` : 'not needed';
  return { stdout: `review-verdicts: security review ${verdict}\n`, code: 0 as const };
}
