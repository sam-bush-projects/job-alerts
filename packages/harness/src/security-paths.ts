// The list of paths whose changes need a security review, and how they match
// (docs/specs/review-verdicts.md).

/** The list, from the repo root. */
export const LIST = '.github/security-paths.txt';

/** The globs in the list; blank lines and `#` comments are ignored. */
export function parsePatterns(text: string): string[] {
  const lines = text.split('\n').map((line) => line.trim());
  return lines.filter((line) => line !== '' && !line.startsWith('#'));
}

/** Not `path.matchesGlob`: its `**` skips names that start with a dot. */
function toRegExp(glob: string): RegExp {
  const source = glob.replace(/\*\*\/|\*\*|[*?]|[\\^$.+()[\]{}|]/g, (token) => {
    if (token === '**/') return '(?:.*/)?';
    if (token === '**') return '.*';
    if (token === '*') return '[^/]*';
    return token === '?' ? '[^/]' : `\\${token}`;
  });
  return new RegExp(`^${source}$`, 's');
}

/**
 * Markdown and test source files, where /security-review reports nothing. GitHub and Claude Code
 * run a file under `.github/` or `.claude/` whatever its name, so test-like names there count.
 */
function isExempt(path: string): boolean {
  if (path.endsWith('.md')) return true;
  return !/^\.(github|claude)\//.test(path) && /\.(test|spec)\.[cm]?[jt]sx?$/.test(path);
}

/** The repo-relative, `/`-separated paths that need a security review, in the order given. */
export function sensitivePaths(paths: string[], patterns: string[]): string[] {
  const globs = patterns.map(toRegExp);
  return paths.filter((path) => !isExempt(path) && globs.some((glob) => glob.test(path)));
}
