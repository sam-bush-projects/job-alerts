// `pnpm review:verdicts [--base <ref>]`: does this branch need a security review?
// (docs/specs/review-verdicts.md). Compares the committed HEAD with its merge base with the base.
// The globs of HEAD, of that merge base and of the merge base with origin/main all count, so a
// branch can't drop one to avoid its own review, whatever --base is.
import { spawnSync } from 'node:child_process';
import { LIST, parsePatterns, sensitivePaths } from './security-paths.ts';

export interface ReviewVerdictsResult {
  stdout: string;
  stderr: string;
  code: 0 | 2;
}

class ReviewVerdictsError extends Error {}

/** Runs `review-verdicts [--base <ref>]` in `cwd` (inside a git work tree). */
export function reviewVerdicts(args: string[], cwd: string): ReviewVerdictsResult {
  try {
    return { stdout: `review-verdicts: ${verdict(args, cwd)}\n`, stderr: '', code: 0 };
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

function verdict(args: string[], cwd: string): string {
  const main = 'origin/main';
  let base = main;
  for (let i = 0; i < args.length; i++) {
    const next = args[i + 1];
    if (args[i] === '--base' && next !== undefined) base = args[++i] ?? base;
    else
      throw new ReviewVerdictsError(
        `unknown argument ${JSON.stringify(args[i])} (usage: review-verdicts [--base <ref>])`,
      );
  }
  if (base === '' || base.startsWith('-'))
    throw new ReviewVerdictsError(`bad base ref ${JSON.stringify(base)}`);

  const from = git(cwd, ['merge-base', base, 'HEAD']).trim();
  const own = patternsAt(cwd, 'HEAD');
  if (own.length === 0) throw new ReviewVerdictsError(`${LIST} is missing or has no paths in HEAD`);
  const globs = [...own, ...patternsAt(cwd, from)];
  if (base !== main) globs.push(...patternsAt(cwd, git(cwd, ['merge-base', main, 'HEAD']).trim()));

  // Without rename detection, a renamed file is listed under both names.
  const diff = ['diff', '--name-only', '--no-renames', '--no-relative', '-z', from, 'HEAD'];
  const paths = sensitivePaths(git(cwd, diff).split('\0'), globs);
  if (paths.length === 0) return 'security review not needed';
  // A file name may hold a newline; the output stays one line.
  return `security review required: ${paths.join(', ').replace(/\p{Cc}/gu, '?')}`;
}
