/**
 * Spec: docs/specs/session-per-slice.md (slice 1: AC-1 to AC-3).
 *
 * `src/handoffs.ts` exports `checkHandoffs(root): string[]`, one
 * `handoffs: docs/handoffs/<file>: <problem>` message per problem.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { section } from './specs.ts';

// Imported per test, so the other criteria still run and fail on their own.
const load = async () =>
  (await import('./handoffs.ts')) as Record<string, unknown> as {
    checkHandoffs: (root: string) => string[];
  };

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const flat = (text: string) => text.replace(/\s+/g, ' ');
/** Top-level numbered items, each on one line. */
const numbered = (text: string) =>
  text
    .split(/^(?=\d+\. )/m)
    .filter((item) => /^\d+\. /.test(item))
    .map(flat);

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
/** A temp project with a demo spec and `files` (repo-relative path → text). */
function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'handoffs-'));
  roots.push(root);
  const all = { 'docs/specs/demo.md': '---\nstatus: approved\n---\n\n# demo\n', ...files };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const SECTIONS = ['Plan', 'Slices', 'Next session'];
const body = (omit = '') =>
  SECTIONS.filter((name) => name !== omit)
    .map((name) => `## ${name}\n\nText.\n`)
    .join('\n');
const handoff = (head = 'spec: docs/specs/demo.md', omit = '') =>
  `---\n${head}\n---\n\n# demo: handoff\n\n${body(omit)}`;

describe('session-per-slice', () => {
  it("AC-1: the template and this spec's handoff exist and the repo passes", async () => {
    const { checkHandoffs } = await load();
    for (const file of ['_template.md', 'session-per-slice.md']) {
      expect(existsSync(join(REPO_ROOT, 'docs/handoffs', file)), file).toBe(true);
    }
    expect(checkHandoffs(REPO_ROOT)).toEqual([]);
  });

  it('AC-1: each broken handoff gives one message naming the file and the problem', async () => {
    const { checkHandoffs } = await load();
    const cases: [string, string, RegExp][] = [
      ['no frontmatter', `# demo: handoff\n\n${body()}`, /frontmatter/i],
      ['no spec:', handoff('owner: sam'), /spec:|\bno spec\b|missing spec/i],
      ['missing spec file', handoff('spec: docs/specs/gone.md'), /docs\/specs\/gone\.md/],
      ...SECTIONS.map((name): [string, string, RegExp] => [
        `no ${name} section`,
        handoff(undefined, name),
        new RegExp(name),
      ]),
    ];
    for (const [name, text, problem] of cases) {
      const messages = checkHandoffs(project({ 'docs/handoffs/demo.md': text }));
      expect(messages, name).toHaveLength(1);
      expect(messages[0], name).toMatch(/^handoffs: docs\/handoffs\/demo\.md: /);
      expect(messages[0]?.replace(/^handoffs: [^:]+: /, ''), name).toMatch(problem);
    }
  });

  it('AC-1: a project with no docs/handoffs/ passes, and _template.md is skipped', async () => {
    const { checkHandoffs } = await load();
    expect(checkHandoffs(project({}))).toEqual([]);
    const template = { 'docs/handoffs/_template.md': '# no frontmatter, no sections\n' };
    expect(checkHandoffs(project(template))).toEqual([]);
  });

  it('AC-2: implement-spec builds one slice per session from the plan in the handoff', () => {
    const skill = read('.claude/skills/implement-spec/SKILL.md');
    const steps = numbered(section(skill, 'Steps'));
    const all = steps.join('\n');
    const has = (...wanted: RegExp[]) => steps.some((s) => wanted.every((re) => re.test(s)));

    expect(all, 'handoff path').toContain('docs/handoffs/<slug>.md');
    expect(all, 'an existing handoff needs no new approval').toMatch(
      /\b(no|without( a)?) (new|second|another|fresh) (plan )?approval\b|\b(not|never) (approved|ask\w*( for)? approval) again\b/i,
    );
    expect(
      has(/\bapprov/i, /\bwrite\b[^.]*(handoff|docs\/handoffs)/i),
      'the handoff is written after the plan is approved',
    ).toBe(true);
    expect(all, 'partly built spec').toMatch(/partly[- ]built|partially[- ]built/i);
    expect(all, 'one slice per session').toMatch(
      /\bone slice (per|each|in a|in one|a) session\b|\bsession (builds|does|takes) (exactly |only )?one slice\b/i,
    );

    const row = steps.findIndex((s) => /\brow\b.*`in review`|`in review`.*\brow\b/i.test(s));
    expect(row, "a step sets the slice's row to `in review`").toBeGreaterThanOrEqual(0);
    expect(steps[row], 'the row gets its branch').toMatch(/\bbranch\b/i);
    const commit = steps.findIndex((s) => /\bcommit the slice\b/i.test(s));
    expect(row, 'the row is set no later than the commit step').toBeLessThanOrEqual(commit);
    expect(all, 'writes Next session').toMatch(/\b(write|fill|set|update)\w*\b[^.]*Next session/i);
    expect(all, 'ends the session').toMatch(/\bend(s)? (the|this|your) session\b/i);

    expect(flat(section(skill, 'Never')), 'no second slice').toMatch(
      /\b(second|another|next|more than one|two) slices?\b[^.]*\bsession\b|\bsession\b[^.]*\b(second|another|more than one|two) slices?\b/i,
    );
    expect(skill).not.toMatch(/scratchpad/i);
  });

  it('AC-3: AGENTS.md has a Sessions section and a docs/handoffs row in the Architecture map', () => {
    const agents = read('AGENTS.md');
    const sessions = flat(section(agents, 'Sessions'));
    const rules: [string, RegExp][] = [
      [
        'one session per task or slice',
        /\bone session (per|for each) (task or slice|slice or task)\b/i,
      ],
      ['a building session ends at a handoff', /\bbuild\w*\b[^.]*\bends?\b[^.]*\bhandoff\b/i],
      [
        'an approved plan is not approved again',
        /\bplan\b[^.]*\b(not|never) (re-?)?approved again\b|\bapproved plan\b[^.]*\b(not|never) re-?approved\b/i,
      ],
      [
        "hand off when the slice's PR is open",
        /\bPR is open(ed)?\b|\bopen(ed|ing)? (the|its) PR\b/i,
      ],
      ['hand off after the context is summarized', /summari[sz]ed|summari[sz]ation|compact/i],
      ['hand off past half the window', /\bhalf\b[^.]*\bwindow\b/i],
    ];
    for (const [name, rule] of rules) expect(sessions, name).toMatch(rule);
    expect(section(agents, 'Architecture map')).toMatch(/^docs\/handoffs\b/m);
  });
});
