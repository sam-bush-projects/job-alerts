/**
 * Spec: docs/specs/context-budget.md. Keeps what every session loads small: a size cap on root
 * AGENTS.md, and no skill or agent telling the model to read it again.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readLimit } from './specs.ts';

/** A "Read AGENTS.md", or a list item that starts with it. A package's path doesn't match. */
const REREAD = /\bread\s+`?AGENTS\.md|^\s*(?:[-*+]|\d+\.)\s+`AGENTS\.md`/i;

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
  return errors;
}
