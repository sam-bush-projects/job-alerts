/**
 * Spec: docs/specs/context-budget.md. Keeps what every session loads small: a size cap on root
 * AGENTS.md, no skill or agent telling the model to read it again, and `.claude/rules/*.md` files
 * that load for real paths and that AGENTS.md names.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { parse } from 'yaml';
import { readLimit } from './specs.ts';

/**
 * A "Read AGENTS.md" or "read … root AGENTS.md", or a list item that starts with it. A package's
 * path doesn't match.
 */
const REREAD =
  /\bread\s+`?AGENTS\.md|\bread\b[^.;]*\broot\s+`?AGENTS\.md|^\s*(?:[-*+]|\d+\.)\s+`AGENTS\.md`/i;

/** Repo-relative paths of the skill and agent files under `root`. */
function instructionFiles(root: string): string[] {
  const list = (dir: string) =>
    existsSync(join(root, dir)) ? readdirSync(join(root, dir)).sort() : [];
  return [
    ...list('.claude/skills').map((name) => `.claude/skills/${name}/SKILL.md`),
    ...list('.claude/agents')
      .filter((name) => name.endsWith('.md'))
      .map((name) => `.claude/agents/${name}`),
  ].filter((path) => existsSync(join(root, path)));
}

/** Paths git tracks under `root`. A hook's GIT_* variables would point git at another repository. */
function trackedFiles(root: string): string[] {
  // eslint-disable-next-line no-restricted-properties -- git inherits the parent env
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  const res = spawnSync('git', ['ls-files', '-z'], {
    cwd: root,
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) {
    const reason = res.error?.message ?? res.stderr.trim();
    throw new Error(`context-budget: git ls-files failed in ${root}: ${reason}`);
  }
  return res.stdout.split('\0').filter(Boolean);
}

/** The `paths:` globs in a rule file's frontmatter, or none if it isn't a list of strings. */
function rulePaths(text: string): string[] {
  const head = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)?.[1] ?? '';
  try {
    const paths = (parse(head) as { paths?: unknown } | null)?.paths;
    return Array.isArray(paths) && paths.every((p) => typeof p === 'string') ? paths : [];
  } catch {
    return [];
  }
}

/** Problems in `.claude/rules/*.md`: a rule must load for a tracked file and be named. */
function ruleErrors(root: string, agentsMd: string): string[] {
  const dir = '.claude/rules';
  const rules = existsSync(join(root, dir))
    ? readdirSync(join(root, dir))
        .filter((name) => name.endsWith('.md'))
        .sort()
    : [];
  if (rules.length === 0) return [];
  const tracked = trackedFiles(root);
  return rules.flatMap((name) => {
    const path = `${dir}/${name}`;
    const globs = rulePaths(readFileSync(join(root, path), 'utf8'));
    const errors =
      globs.length === 0
        ? [`context-budget: ${path}: \`paths:\` must be a non-empty list of globs`]
        : globs
            .filter((glob) => !tracked.some((file) => matchesGlob(file, glob)))
            .map(
              (glob) =>
                `context-budget: ${path}: \`paths:\` glob "${glob}" matches no tracked file`,
            );
    if (!agentsMd.includes(path)) {
      errors.push(`context-budget: ${path}: AGENTS.md never names it; add a pointer`);
    }
    return errors;
  });
}

/** One `context-budget: <problem>` message per problem in the project at `root`. */
export function checkContextBudget(root: string): string[] {
  const errors: string[] = [];
  const agentsMd = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  const cap = readLimit(agentsMd, 'AGENTS.md size');
  const bytes = Buffer.byteLength(agentsMd);
  if (Number.isNaN(cap)) {
    errors.push('context-budget: AGENTS.md Limits has no "AGENTS.md size" row');
  } else if (bytes > cap) {
    errors.push(`context-budget: AGENTS.md is ${bytes} bytes, cap ${cap} (AGENTS.md Limits)`);
  }
  for (const path of instructionFiles(root)) {
    readFileSync(join(root, path), 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (!REREAD.test(line) || line.includes('(in context)')) return;
        errors.push(
          `context-budget: ${path}:${index + 1}: tells the model to read AGENTS.md, which is already in context; write \`AGENTS.md\` (in context): <sections>`,
        );
      });
  }
  return [...errors, ...ruleErrors(root, agentsMd)];
}
