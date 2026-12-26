/**
 * Spec: docs/specs/session-per-slice.md (slices 1 and 2: AC-1 to AC-5; AC-6 is a live procedure).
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

/** A demo spec whose Slices table has the slices `numbers`. */
const slicedSpec = (numbers: number[]) =>
  [
    '---\nstatus: approved\n---\n\n# demo\n\n## Slices\n',
    '| #   | ACs  | What ships | Est. core lines |',
    '| --- | ---- | ---------- | --------------- |',
    ...numbers.map((n) => `| ${n} | AC-${n} | Part ${n}. | 100 |`),
    '',
  ].join('\n');
/** Handoff rows as `[#, state, branch]`. */
type Row = [number, string, string?];
const rowsHandoff = (rows: Row[]) =>
  handoff().replace(
    '## Slices\n\nText.\n',
    [
      '## Slices\n',
      '| #   | State | Branch | PR  |',
      '| --- | ----- | ------ | --- |',
      ...rows.map(([n, state, branch = '']) => `| ${n} | ${state} | ${branch} |  |`),
      '',
      'States: `not started`, `in progress`, `in review`, `merged`.',
      '',
    ].join('\n'),
  );
const slicedProject = (numbers: number[], text: string) =>
  project({ 'docs/specs/demo.md': slicedSpec(numbers), 'docs/handoffs/demo.md': text });

/** Asserts exactly one message, about `file`, whose problem matches every rule. */
function expectOne(messages: string[], name: string, file: string, ...rules: RegExp[]) {
  expect(messages, name).toHaveLength(1);
  const prefix = `handoffs: docs/handoffs/${file}: `;
  expect(messages[0]?.startsWith(prefix), `${name}: ${messages[0]}`).toBe(true);
  for (const rule of rules) expect(messages[0]?.slice(prefix.length), name).toMatch(rule);
}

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

  it('AC-1: spec: must be a docs/specs/<name>.md file, not just any existing path', async () => {
    const { checkHandoffs } = await load();
    const others = {
      'AGENTS.md': '# AGENTS\n',
      'docs/specs/README.md': '# Specs\n',
      'docs/specs/_template.md': '# Template\n',
    };
    for (const spec of [...Object.keys(others), 'docs/specs/../../AGENTS.md']) {
      const root = project({ ...others, 'docs/handoffs/demo.md': handoff(`spec: ${spec}`) });
      const messages = checkHandoffs(root);
      expectOne(messages, spec, 'demo.md', /spec/i);
      expect(messages[0], spec).toContain(spec);
    }
  });

  it("AC-1: a handoff is named after its spec's file", async () => {
    const { checkHandoffs } = await load();
    const root = project({ 'docs/handoffs/other.md': handoff() });
    expectOne(checkHandoffs(root), 'other.md for demo.md', 'other.md', /demo|name/i);
  });

  it('AC-4: a valid slice table passes, and a spec with no table skips the numbers', async () => {
    const { checkHandoffs } = await load();
    const rows: Row[] = [
      [1, 'merged', 'feat/one'],
      [2, 'in review', 'feat/two'],
      [3, 'in progress'],
      [4, 'not started'],
    ];
    expect(checkHandoffs(slicedProject([1, 2, 3, 4], rowsHandoff(rows)))).toEqual([]);
    const unsliced = { 'docs/handoffs/demo.md': rowsHandoff(rows) };
    expect(checkHandoffs(project(unsliced))).toEqual([]);
  });

  it('AC-4: each broken slice table gives one message naming the problem', async () => {
    const { checkHandoffs } = await load();
    const one: Row = [1, 'merged', 'feat/one'];
    const two: Row = [2, 'not started'];
    const three: Row = [3, 'not started'];
    const numbers = /slice/i;
    const cases: [string, string, ...RegExp[]][] = [
      ['an extra slice', rowsHandoff([one, two, three, [4, 'not started']]), numbers],
      ['another slice number', rowsHandoff([one, two, [4, 'not started']]), numbers],
      ['a missing slice', rowsHandoff([one, two]), numbers],
      ['no table', handoff(), /slice|table/i],
      ['an unknown state', rowsHandoff([one, [2, 'done'], three]), /state/i, /\bdone\b/],
      [
        'two rows in progress',
        rowsHandoff([one, [2, 'in progress', 'feat/two'], [3, 'in progress', 'feat/three']]),
        /in progress/i,
      ],
      ['in review with no branch', rowsHandoff([one, [2, 'in review'], three]), /branch/i],
      ['merged with no branch', rowsHandoff([[1, 'merged'], two, three]), /branch/i],
    ];
    for (const [name, text, ...rules] of cases) {
      expectOne(checkHandoffs(slicedProject([1, 2, 3], text)), name, 'demo.md', ...rules);
    }
  });

  it('AC-5: open-pr updates the handoff, then reports and stops without watching CI', () => {
    const skill = read('.claude/skills/open-pr/SKILL.md');
    const steps = numbered(section(skill, 'Steps'));

    const commit = steps.findIndex((s) => /\bgit commit\b/.test(s));
    expect(commit, 'the commit is in step 2').toBe(1);
    const update = steps.findIndex(
      (s) =>
        s.includes('docs/handoffs/<slug>.md') &&
        /\b(update|set|write|fill)\w*\b/i.test(s) &&
        /\brow\b/i.test(s) &&
        /\bbranch\b/i.test(s),
    );
    expect(update, "a step updates the handoff's row and branch").toBeGreaterThanOrEqual(0);
    expect(update, 'no later than the commit step').toBeLessThanOrEqual(commit);

    expect(
      steps.some(
        (s) =>
          /\bPR link\b|\blink to the PR\b/i.test(s) &&
          /\bCI (state|status)\b|\bstate of CI\b/i.test(s) &&
          /\bstop\b(?! you)/i.test(s),
      ),
      'a step reports the PR link and the CI state, then stops',
    ).toBe(true);
    expect(skill).not.toContain('--watch');
    const never = flat(section(skill, 'Never'));
    expect(never, 'no polling on CI').toMatch(/\bpoll\w*\b[^.]*\bCI\b/i);
    expect(never, 'no sleeping on CI').toMatch(/\bsleep\w*\b[^.]*\bCI\b/i);

    expect(steps[5], 'step 6 is still the queueing step').toMatch(
      /^6\. Queue the PR with `pnpm pr:queue <n>`/,
    );
    expect(steps[1], 'no new branch when the task already started on one').toMatch(
      /\balready\b[^.]*\bbranch\b|\bbranch\b[^.]*\balready\b/i,
    );
    // The Report template has its own `##` heading, so `section()` would cut it off.
    const report = skill.slice(skill.search(/^## Report\s*$/m));
    expect(flat(report), 'should-fix findings under Risks').toMatch(
      /should-fix\b[^|]*\bRisks\b|\bRisks\b[^|]*\bshould-fix\b/i,
    );
  });

  it('AC-5: open-pr and AGENTS.md Sessions say who handles a red check', () => {
    const texts = {
      'open-pr': flat(read('.claude/skills/open-pr/SKILL.md')),
      Sessions: flat(section(read('AGENTS.md'), 'Sessions')),
    };
    for (const [name, text] of Object.entries(texts)) {
      const woken = text.search(/\b(woken|wakes?)\b/i);
      expect(woken, `${name}: a woken cloud thread`).toBeGreaterThanOrEqual(0);
      const near = text.slice(Math.max(0, woken - 200), woken + 500);
      for (const rule of [/\bcloud\b/i, /\bfix\b/i, /\bqueue\b/i, /\breport\b/i]) {
        expect(near, `${name}: the woken cloud thread`).toMatch(rule);
      }
      expect(near, `${name}: for its own PR`).toMatch(
        /\b(that|its( own)?|own) PR\b|\bPR (it|you) opened\b/i,
      );
      expect(text, `${name}: a local session`).toMatch(/\blocal session\b/i);
      expect(text, `${name}: a red check is a new session's task`).toMatch(
        /\bred check\b[^.]*\bnew session\b|\bnew session\b[^.]*\bred check\b/i,
      );
    }
    expect(texts.Sessions, 'Sessions: no polling or sleeping on CI').toMatch(
      /\b(no|never|don't|do not)\b[^.]*\b(poll|sleep)\w*\b[^.]*\bCI\b/i,
    );
  });

  it('AC-2: implement-spec names every hand-off moment and where unsaved work is', () => {
    const skill = read('.claude/skills/implement-spec/SKILL.md');
    const never = section(skill, 'Never')
      .split(/^(?=- )/m)
      .map(flat);
    expect(never.join(' '), 'half the window').toMatch(/\bhalf\b[^.]*\bwindow\b/i);

    const steps = numbered(section(skill, 'Steps')).join('\n');
    const live = steps.search(/live[- ]procedure/i);
    const end = steps.search(/\bend(s)? (the|this|your) session\b/i);
    expect(live, 'a step notes the live procedure').toBeGreaterThanOrEqual(0);
    expect(end, 'a step ends the session').toBeGreaterThanOrEqual(0);
    expect(live, 'noted before the session ends').toBeLessThan(end);

    const uncommitted = never.filter((item) => /uncommitted/i.test(item)).join(' ');
    expect(uncommitted, 'the start line says where uncommitted work is').toMatch(
      /(Next session|start line)[^.]*\b(where|worktree|checkout)\b|\b(where|worktree|checkout)\b[^.]*(Next session|start line)/i,
    );
  });

  it('AC-2: implement-spec builds one slice per session from the plan in the handoff', () => {
    const skill = read('.claude/skills/implement-spec/SKILL.md');
    const steps = numbered(section(skill, 'Steps'));
    const all = steps.join('\n');
    const has = (...wanted: RegExp[]) => steps.some((s) => wanted.every((re) => re.test(s)));

    expect(all, 'handoff path').toContain('docs/handoffs/<slug>.md');
    expect(all, 'an existing handoff needs no new review').toMatch(
      /\b(no|without( a)?) (new|second|another|fresh) (plan )?review\b|\b(not|never) reviewed again\b/i,
    );
    expect(
      has(
        /\breviews? (it|the plan)\b|\breviewed plan\b/i,
        /\bwrite\b[^.]*(handoff|docs\/handoffs)/i,
      ),
      'the handoff is written after the plan is reviewed',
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
        'a reviewed plan is not reviewed again',
        /\bplan\b[^.]*\b(not|never) (re-?)?reviewed again\b|\breviewed plan\b[^.]*\b(not|never) re-?reviewed\b/i,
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
