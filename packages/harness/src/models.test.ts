/** Spec: docs/specs/model-selection.md (AC-1 to AC-4; AC-5 is a live procedure). */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { checkModels } from './models.ts';

const WORKFLOW = '.github/workflows/pr-review.yml';
const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
/** The text under `## <name>`, up to the next `## ` heading. */
const section = (text: string, name: string): string =>
  new RegExp(`^## ${name}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(text)?.[1] ?? '';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temp project root holding `files` (path to content). */
function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'models-'));
  dirs.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
const doc = (rows: [string, string, string][], checked = 'Checked: 2026-12-23') =>
  `# Models\n\n${checked}\n\n## Agents\n\n| Runs | Model | Effort | Why |\n| --- | --- | --- | --- |\n` +
  rows.map(([runs, model, effort]) => `| ${runs} | ${model} | ${effort} | x |\n`).join('');
const agent = (name: string, fields: string) =>
  [`.claude/agents/${name}.md`, `---\nname: ${name}\n${fields}\n---\n\nBody.\n`] as const;
/** A Claude workflow with a folded `claude_args`, like the real pr-review.yml. */
const workflow = (flags: string) => `jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: anthropics/claude-code-action@d305b0f28abc435c6c13fb5a49abec683fbfc74f # v1.0.296
        with:
          claude_args: >-
            --settings '{"sandbox":{"enabled":false}}'
            ${flags}
            --allowedTools "Read,Grep,Bash(git diff:*)"
`;

describe('model-selection', () => {
  it('AC-1: the repo passes the check and docs/models.md has its date, tables and rows', () => {
    expect(checkModels(REPO_ROOT)).toEqual([]);
    const models = read('docs/models.md');
    expect(models).toMatch(/^Checked: \d{4}-\d{2}-\d{2}$/m);
    expect(models).toMatch(/\|\s*Runs\s*\|\s*Model\s*\|\s*Effort\s*\|\s*Why\s*\|/);
    expect(models).toMatch(/\|\s*Session\s*\|\s*Model\s*\|\s*Why\s*\|/);
    for (const runs of ['planner', 'test-writer', 'implementer', 'reviewer', WORKFLOW]) {
      expect(models, runs).toMatch(new RegExp(`^\\|\\s*\`?${runs}\`?\\s*\\|`, 'm'));
    }
  });

  it('AC-2: each problem with the table and the agents gives its message, and no other', () => {
    const root = project({
      'docs/models.md': doc(
        [
          ['`implementer`', 'sonnet', 'medium'],
          ['`reviewer`', 'opus', 'high'],
          ['`planner`', 'claude-opus-5-6', 'medium'],
          ['`test-writer`', 'sonnet', 'hihg'],
          ['`ghost`', 'opus', 'low'],
        ],
        '',
      ),
      ...Object.fromEntries([
        agent('implementer', 'model: opus\neffort: medium'),
        agent('reviewer', 'model: opus'),
        agent('planner', 'model: opus\neffort: medium'),
        agent('test-writer', 'model: sonnet\neffort: medium'),
        agent('extra', 'model: haiku\neffort: low'),
      ]),
    });
    expect(checkModels(root).sort()).toEqual(
      [
        'docs/models.md: no Checked: YYYY-MM-DD line',
        'docs/models.md: planner: model "claude-opus-5-6" is not opus, sonnet or haiku',
        'docs/models.md: test-writer: effort "hihg" is not low, medium, high, xhigh or max',
        'docs/models.md: ghost: file not found',
        'implementer.md: model "opus" differs from docs/models.md ("sonnet")',
        'reviewer.md: effort "none" differs from docs/models.md ("high")',
        'extra.md: no row in docs/models.md',
      ].sort(),
    );
  });

  const differs = (field: string, found: string, expected: string) =>
    `${WORKFLOW}: ${field} "${found}" differs from docs/models.md ("${expected}")`;
  const row: [string, string, string][] = [[WORKFLOW, 'opus', 'high']];
  it.each([
    ['no --model', row, '--effort high', [differs('model', 'none', 'opus')]],
    ['another --model', row, '--model sonnet --effort high', [differs('model', 'sonnet', 'opus')]],
    ['another --effort', row, '--model opus --effort low', [differs('effort', 'low', 'high')]],
    ['no row', [], '--model opus --effort high', [`${WORKFLOW}: no row in docs/models.md`]],
    ['matching flags', row, '--model opus --effort high', []],
  ])('AC-3: a Claude workflow with %s', (_name, rows, flags, messages) => {
    const root = project({
      'docs/models.md': doc([['`implementer`', 'sonnet', 'medium'], ...rows]),
      ...Object.fromEntries([agent('implementer', 'model: sonnet\neffort: medium')]),
      [WORKFLOW]: workflow(flags),
      // No Claude action, so it needs no row.
      '.github/workflows/ci.yml':
        'jobs:\n  check:\n    steps:\n      - uses: actions/checkout@v7\n',
    });
    expect(checkModels(root).sort()).toEqual(messages);
  });

  it('AC-4: AGENTS.md points to docs/models.md, whose rules give the one exception', () => {
    const subagents = section(read('AGENTS.md'), 'Subagents').replace(/\s+/g, ' ');
    expect(subagents).toContain('docs/models.md');
    expect(subagents).toMatch(/pass(es)? (neither|no `?model`? (or|and|nor) `?effort`?)/i);
    expect(subagents).toMatch(/otherwise|except|unless/i);
    const rules = section(read('docs/models.md'), 'Rules').replace(/\s+/g, ' ');
    expect(rules).toContain('model: opus');
    expect(rules).toMatch(/blocking findings/i);
    expect(rules).toContain('implementer');
    expect(rules).toContain('test-writer');
  });
});
