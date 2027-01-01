import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './agents.ts';
import { parseFrontmatter } from './frontmatter.ts';

export const SKILLS_DIR = join(REPO_ROOT, '.claude/skills');

export type SkillDefinition = {
  /** Directory name under `.claude/skills/`. */
  dir: string;
  frontmatter: Record<string, string>;
  body: string;
};

/** Every skill in `.claude/skills/<dir>/SKILL.md`, sorted by directory name. */
export function loadSkills(dir: string = SKILLS_DIR): SkillDefinition[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      const file = join(dir, name, 'SKILL.md');
      if (!existsSync(file)) throw new Error(`${name}: SKILL.md is missing`);
      return { dir: name, ...parseFrontmatter(`${name}/SKILL.md`, readFileSync(file, 'utf8')) };
    });
}

/**
 * Backticked repo paths in a skill body that don't exist under `root`. Paths inside `.git/`
 * are git's own: in a linked worktree `.git` is a file, so they never exist there.
 */
export function missingPaths(body: string, root: string = REPO_ROOT): string[] {
  const missing: string[] = [];
  for (const match of body.matchAll(/`([^`\s]+)`/g)) {
    let token = match[1] ?? '';
    while (/[.,;:]$/.test(token)) token = token.slice(0, -1); // a `+$` regex is slow on many commas
    if (!token.includes('/')) continue; // bare names (robots.txt, _template.md) are not repo paths
    if (/[<>*…{}]/.test(token) || token.includes('://') || token.startsWith('@')) continue;
    if (token.startsWith('~') || token.startsWith('/') || token.startsWith('--')) continue;
    if (token.startsWith('.git/')) continue;
    if (!existsSync(join(root, token))) missing.push(token);
  }
  return missing;
}
