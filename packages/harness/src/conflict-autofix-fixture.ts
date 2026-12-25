/** Test-only helpers for docs/specs/conflict-autofix.md: temp dirs, a real git repo, PR objects. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const REPO = 'o/r';
const FLAGS = '-c user.name=t -c user.email=t@example.com -c commit.gpgsign=false'.split(' ');

/** Parent env without GIT_* and GITHUB_* variables, so a child never points at the real repo. */
export const env = Object.fromEntries(
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  Object.entries(process.env).filter(([key]) => !/^(GIT|GITHUB)_/.test(key)),
);
const temps: string[] = [];
export function temp() {
  const dir = mkdtempSync(join(tmpdir(), 'conflict-autofix-'));
  temps.push(dir);
  return dir;
}
export const removeTemps = () =>
  temps.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
type Git = (...args: string[]) => string;
type Commit = (path: string, text: string) => void;
/** A SHA-256 repo in `dir`. `branches` runs between the base commit and main's own change. */
export function makeRepo(dir: string, branches: (git: Git, commit: Commit) => void) {
  const git = (...args: string[]) => {
    const res = spawnSync('git', [...FLAGS, ...args], { cwd: dir, encoding: 'utf8', env });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout;
  };
  const commit = (path: string, text: string) => {
    writeFileSync(join(dir, path), text);
    git('add', path);
    git('commit', '-q', '--no-verify', '-m', path);
  };
  git('init', '-q', '-b', 'main', '--object-format=sha256');
  commit('f.md', 'base\n');
  branches(git, commit);
  git('switch', '-q', 'main');
  commit('f.md', 'from main\n');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  return git;
}
/** An open PR as GitHub's pulls API returns it. */
export const pr = (number: number, over: object = {}, ref = `b/pr-${number}.x_y`) => ({
  number,
  draft: false,
  auto_merge: null,
  user: { login: 'someone' },
  labels: [] as { name: string }[],
  head: { ref, repo: { full_name: REPO } as { full_name: string } | null },
  base: { repo: { full_name: REPO } },
  ...over,
});
