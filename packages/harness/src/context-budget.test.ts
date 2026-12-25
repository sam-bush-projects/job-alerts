/**
 * Spec: docs/specs/context-budget.md (slices 1 to 3: AC-1 to AC-4 and AC-6).
 *
 * `src/context-budget.ts` exports `checkContextBudget(root): string[]`, one
 * `context-budget: <problem>` message per problem. A `.claude/rules/*.md` file needs a `paths:` list of globs that match
 * files in `git ls-files`, and a mention in AGENTS.md (AC-4; AC-5 is a live procedure). This repo's
 * AGENTS.md is at most 18000 bytes and under 200 lines, with the pull request detail in
 * `.claude/rules/pr.md` (AC-6).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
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

const RULE = '.claude/rules/demo.md';
const ruleText = (head: string) => `---\n${head}\n---\n\n# Demo\n`;
/** A git project with one rule file. All `files` are tracked; `untracked` ones are not. */
function ruleProject(
  rule: string,
  { named = true, files = ['src/a.ts'], untracked = [] as string[] } = {},
): string {
  const root = project({
    'AGENTS.md': agentsMd(27_500) + (named ? `\nRead \`${RULE}\` first.\n` : ''),
    [RULE]: rule,
    ...Object.fromEntries([...files, ...untracked].map((path) => [path, 'x\n'])),
  });
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  const env = { ...process.env };
  // A hook's GIT_* variables would point git at the outer repository.
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  for (const args of [
    ['init', '-q'],
    ['add', 'AGENTS.md', RULE, ...files],
  ]) {
    const res = spawnSync('git', args, { cwd: root, encoding: 'utf8', env });
    expect(res.status, res.stderr).toBe(0);
  }
  return root;
}

/** The AGENTS.md section names the rule file, and its `paths:` cover every target. */
function expectRuleFor(title: string, name: string, targets: string[]) {
  const path = `.claude/rules/${name}.md`;
  expect(section(readRepo('AGENTS.md'), title)).toContain(path);
  expect(existsSync(join(REPO_ROOT, path)), path).toBe(true);
  const head = /^---\n([\s\S]*?)\n---\n/.exec(readRepo(path))?.[1] ?? '';
  const { paths } = parse(head) as { paths: string[] };
  for (const target of targets) {
    expect(
      paths.some((glob) => matchesGlob(target, glob)),
      target,
    ).toBe(true);
  }
}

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

  it('AC-2: "root AGENTS.md" later in a read sentence is a re-read too', async () => {
    const { checkContextBudget } = await load();
    const root = project({
      'AGENTS.md': agentsMd(27_500),
      '.claude/skills/one/SKILL.md': '1. Read the root `AGENTS.md`.\n',
      '.claude/agents/two.md': '1. Read root AGENTS.md first.\n',
    });
    const errors = checkContextBudget(root).sort();
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('.claude/agents/two.md:1');
    expect(errors[1]).toContain('.claude/skills/one/SKILL.md:1');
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

  it.each([
    ['no paths:', ruleText('description: demo')],
    ['an empty list', ruleText('paths: []')],
    ['a string, not a list', ruleText('paths: src/a.ts')],
    ['a list with a non-string', ruleText('paths:\n  - src/a.ts\n  - 3')],
    ['no frontmatter', '# Demo\n'],
    ['invalid YAML', ruleText('paths: [src/a.ts')],
  ])('AC-4: a rule file with %s gives one error about paths', async (_, rule) => {
    const { checkContextBudget } = await load();
    const errors = checkContextBudget(ruleProject(rule));
    expect(errors).toHaveLength(1);
    expect(errors[0]?.startsWith(`context-budget: ${RULE}`), errors[0]).toBe(true);
    expect(errors[0]).toContain('paths');
  });

  it.each(['gone/**', 'src/new.ts', 'src/*.md'])(
    'AC-4: the glob `%s`, matching no tracked file, gives one error naming file and glob',
    async (glob) => {
      const { checkContextBudget } = await load();
      const root = ruleProject(ruleText(`paths:\n  - src/a.ts\n  - '${glob}'`), {
        files: ['src/a.ts', 'src/deep/b.md'],
        untracked: ['src/new.ts'],
      });
      const errors = checkContextBudget(root);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain(`context-budget: ${RULE}`);
      expect(errors[0]).toContain(glob);
    },
  );

  it('AC-4: globs with braces and ** that match tracked files pass', async () => {
    const { checkContextBudget } = await load();
    const rule = ruleText("paths:\n  - 'src/**'\n  - '**/*.md'\n  - 'src/*.{ts,js}'");
    const root = ruleProject(rule, { files: ['src/a.ts', 'src/deep/b.md'] });
    expect(checkContextBudget(root)).toEqual([]);
  });

  it('AC-4: a rule file AGENTS.md never names gives one error naming both', async () => {
    const { checkContextBudget } = await load();
    const errors = checkContextBudget(
      ruleProject(ruleText('paths:\n  - src/a.ts'), { named: false }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(RULE);
    expect(errors[0]).toContain('AGENTS.md');
  });

  it('AC-4: a rule file with several problems gives one error for each', async () => {
    const { checkContextBudget } = await load();
    const rule = ruleText('paths:\n  - gone/**\n  - also/gone.ts');
    const errors = checkContextBudget(ruleProject(rule, { named: false }));
    expect(errors).toHaveLength(3);
    for (const glob of ['gone/**', 'also/gone.ts']) {
      expect(errors.filter((e) => e.includes(glob))).toHaveLength(1);
    }
  });

  it('AC-4: a project without .claude/rules passes, git repo or not', async () => {
    const { checkContextBudget } = await load();
    expect(checkContextBudget(project({ 'AGENTS.md': agentsMd(27_500) }))).toEqual([]);
  });

  it.each([
    ['Hooks', 'hooks', ['.claude/hooks/guard-merge.ts', '.claude/settings.json']],
    ['Guardrails', 'guardrails', ['.claude/settings.json']],
  ])("AC-4: this repo's %s section names its rule file", (title, name, targets) => {
    expectRuleFor(title, name, targets);
  });

  it('AC-4: this repo passes, with a size row of at most 23000', async () => {
    const { checkContextBudget } = await load();
    expect(readLimit(readRepo('AGENTS.md'), 'AGENTS.md size')).toBeLessThanOrEqual(23_000);
    expect(checkContextBudget(REPO_ROOT)).toEqual([]);
  });

  it('AC-6: this repo passes, with a size row of at most 18000', async () => {
    const { checkContextBudget } = await load();
    expect(readLimit(readRepo('AGENTS.md'), 'AGENTS.md size')).toBeLessThanOrEqual(18_000);
    expect(checkContextBudget(REPO_ROOT)).toEqual([]);
  });

  it("AC-6: this repo's AGENTS.md has fewer than 200 lines", () => {
    expect(readRepo('AGENTS.md').trimEnd().split('\n').length).toBeLessThan(200);
  });

  it("AC-6: this repo's Pull requests section names its rule file", () => {
    expectRuleFor('Pull requests', 'pr', [
      '.github/workflows/pr-review.yml',
      'docs/setup.md',
      '.claude/skills/open-pr/SKILL.md',
    ]);
  });
});
