/**
 * Spec: docs/specs/context-budget.md (slice 1: AC-1 to AC-3).
 *
 * `src/context-budget.ts` exports `checkContextBudget(root): string[]`, one
 * `context-budget: <problem>` message per problem.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { readLimit, section } from './specs.ts';

// Imported per test, so the other criteria still run and fail on their own.
const load = async () =>
  (await import('./context-budget.ts')) as Record<string, unknown> as {
    checkContextBudget: (root: string) => string[];
  };

const readRepo = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
/** A temp project with `files` (repo-relative path → text). */
function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'context-budget-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/** An AGENTS.md with a Limits table; `cap` undefined leaves the size row out. */
const agentsMd = (cap?: number) =>
  [
    '# AGENTS\n\nCafé → naïve.\n\n## Limits\n',
    '| Limit          | Where     | Value |',
    '| -------------- | --------- | ----- |',
    '| Review rounds  | Subagents | 2     |',
    ...(cap === undefined ? [] : [`| AGENTS.md size | harness   | ${cap} |`]),
    '',
  ].join('\n');
describe('context-budget', () => {
  it('AC-1: an AGENTS.md over its size row gives the message, in UTF-8 bytes', async () => {
    const { checkContextBudget } = await load();
    // Every cap used here has five digits, so the file's size doesn't depend on it.
    const padded = (cap: number) => agentsMd(cap) + 'é'.repeat(6000);
    const bytes = Buffer.byteLength(padded(10_000));
    expect(bytes).toBeGreaterThan(padded(10_000).length);
    expect(checkContextBudget(project({ 'AGENTS.md': padded(bytes - 1) }))).toEqual([
      `context-budget: AGENTS.md is ${bytes} bytes, cap ${bytes - 1} (AGENTS.md Limits)`,
    ]);
    expect(checkContextBudget(project({ 'AGENTS.md': padded(bytes) }))).toEqual([]);
  });

  it('AC-1: an AGENTS.md without the size row gives the missing-row message', async () => {
    const { checkContextBudget } = await load();
    expect(checkContextBudget(project({ 'AGENTS.md': agentsMd() }))).toEqual([
      'context-budget: AGENTS.md Limits has no "AGENTS.md size" row',
    ]);
  });

  it('AC-1: this repo passes, with a size row of at most 27500', async () => {
    const { checkContextBudget } = await load();
    expect(readLimit(readRepo('AGENTS.md'), 'AGENTS.md size')).toBeLessThanOrEqual(27_500);
    expect(checkContextBudget(REPO_ROOT)).toEqual([]);
  });

  it('AC-2: each re-read of root AGENTS.md gives one error naming path and line', async () => {
    const { checkContextBudget } = await load();
    const root = project({
      'AGENTS.md': agentsMd(27_500),
      '.claude/skills/one/SKILL.md': '# one\n\n1. Read `AGENTS.md` at the root.\n',
      '.claude/agents/two.md': '# two\n\n## Steps\n\n1. Read AGENTS.md first.\n',
      '.claude/skills/three/SKILL.md':
        '# three\n\n## Read first\n\n\n\n- `AGENTS.md` at the root.\n',
    });
    const errors = checkContextBudget(root).sort();
    expect(errors).toHaveLength(3);
    const places = [
      '.claude/agents/two.md:5',
      '.claude/skills/one/SKILL.md:3',
      '.claude/skills/three/SKILL.md:7',
    ];
    for (const place of places) {
      expect(
        errors.filter((e) => e.startsWith('context-budget: ') && e.includes(place)),
      ).toHaveLength(1);
    }
  });

  it('AC-2: (in context) lines and package AGENTS.md reads pass', async () => {
    const { checkContextBudget } = await load();
    const allowed = [
      '- `AGENTS.md` (in context): Limits, Boundaries.',
      '1. Read `AGENTS.md` (in context) again only for Limits.',
      '- `apps/worker/AGENTS.md`: scraping rules.',
      '2. Read `packages/db/AGENTS.md`.',
      '3. Read the `AGENTS.md` of each package you touch.',
    ].join('\n');
    const root = project({
      'AGENTS.md': agentsMd(27_500),
      '.claude/skills/one/SKILL.md': allowed,
      '.claude/agents/two.md': allowed,
    });
    expect(checkContextBudget(root)).toEqual([]);
  });

  it("AC-2: this repo's own skills and agents give no error", async () => {
    const { checkContextBudget } = await load();
    expect(checkContextBudget(REPO_ROOT).filter((e) => e.includes('.claude/'))).toEqual([]);
  });

  it('AC-3: Status is short, points at the spec index and keeps the _planned_ rule', () => {
    const status = section(readRepo('AGENTS.md'), 'Status').trim();
    expect(Buffer.byteLength(status)).toBeLessThanOrEqual(700);
    expect(status).toContain('docs/specs/README.md');
    expect(status.replace(/\s+/g, ' ')).toMatch(/commands marked _planned_ don't exist yet/i);
  });
});
