/**
 * Spec: docs/specs/evidence-based-recommendations.md (slices 1 to 3: AC-1 to AC-7).
 *
 * `src/specs.ts` exports `checkSpecEvidence(specsDir, agentsMd): string[]` and
 * `LEGACY_NO_EVIDENCE`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import * as specs from './specs.ts';

/** The checker under test, looked up per test, so each test fails on its own. */
const load = () => {
  const mod = specs as Record<string, unknown>;
  const check = mod['checkSpecEvidence'];
  expect(typeof check, 'src/specs.ts exports checkSpecEvidence()').toBe('function');
  return {
    check: check as (specsDir: string, agentsMd: string) => string[],
    legacy: mod['LEGACY_NO_EVIDENCE'] as readonly string[] | undefined,
  };
};

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const good = read('packages/harness/test-fixtures/evidence/good.md');

const LIMITS_MD = `## Limits

| Limit                | Value     | Set in                          |
| -------------------- | --------- | ------------------------------- |
| Trend source max age | 12 months | \`packages/harness/src/specs.ts\` |
`;

/** `text` with one edit, which must change something. */
function edit(text: string, from: string | RegExp, to: string): string {
  const changed = text.replace(from, to);
  expect(changed, `the edit ${String(from)} applies`).not.toBe(text);
  return changed;
}

/** Runs the checker on a directory holding only `text`, as `<slug>.md`. */
function run(text: string, agentsMd = LIMITS_MD, slug = 'good'): string[] {
  const { check } = load();
  const dir = mkdtempSync(join(tmpdir(), 'evidence-'));
  try {
    writeFileSync(join(dir, `${slug}.md`), text);
    return check(dir, agentsMd);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `good` without the first question's table. */
const noTable = () => edit(good, /(?:^ +\|.*\n)+/m, '');

const Q1A = 'good: open question 1 row "A. Twelve months"';
const Q2 = 'good: open question 2';

/** Whitespace runs as one space, so rewrapping and table padding don't matter. */
const flat = (text: string) => text.replace(/\s+/g, ' ');

/** The numbered items of a list, each starting with its number. */
const items = (text: string) => text.split(/^(?=\d+\. )/m).filter((part) => /^\d+\. /.test(part));

/** Item `n` of the numbered list under `## <name>`. */
const item = (path: string, name: string, n: number) =>
  flat(items(specs.section(read(path), name)).find((text) => text.startsWith(`${n}. `)) ?? '');

/**
 * The fenced block under an agent's `## Output`. It has headings of its own, where
 * `specs.section()` would stop.
 */
const outputFormat = (path: string) =>
  /^## Output$[\s\S]*?^```markdown\n([\s\S]*?)^```$/m.exec(read(path))?.[1] ?? '';

const WRITE_SPEC = '.claude/skills/write-spec/SKILL.md';
const IMPLEMENT_SPEC = '.claude/skills/implement-spec/SKILL.md';
const PLANNER = '.claude/agents/planner.md';
const REVIEWER = '.claude/agents/reviewer.md';
const RETRO = '.claude/skills/retro/SKILL.md';
const RETRO_TEMPLATE = 'docs/retros/_template.md';

/** `part` says to show options in the table of docs/evidence.md. */
function expectTheTable(part: string, where: string): void {
  expect(part, `${where} names docs/evidence.md`).toContain('docs/evidence.md');
  expect(part, `${where} shows the options table`).toMatch(/\b(options|the) table\b/i);
}

/** `part` says to say so when the recommended option is judgment only. */
function expectTheJudgment(part: string, where: string): void {
  expect(part, `${where} says it is judgment`).toContain('it is judgment');
  expect(part, `${where} says when`).toMatch(/`judgment`|\bjudgment[- ]only\b/);
}

function expectTheAsk(part: string, where: string): void {
  expectTheTable(part, where);
  expectTheJudgment(part, where);
}

describe('evidence-based-recommendations', () => {
  it('AC-1: a question with no options table, or another header, is an error', () => {
    const wanted = ['good: open question 1 has no options table'];
    expect(run(noTable())).toEqual(wanted);
    expect(run(edit(good, '| Basis ', '| Why '))).toEqual(wanted);
  });

  it('AC-1: a valid table, escaped pipe included, or `None open.` gives no errors', () => {
    expect(run(good)).toEqual([]);
    expect(run('---\nstatus: approved\n---\n\n## Open questions\n\nNone open.\n')).toEqual([]);
  });

  it("AC-1: `None open.` below the template's guide text is no open question", () => {
    const guide = specs
      .section(read('docs/specs/_template.md'), 'Open questions')
      .split(/^- /m)[0]
      ?.trim();
    expect(guide, 'the template has guide text above its first question').toContain('None open.');
    const text = `---\nstatus: approved\n---\n\n## Open questions\n\n${guide}\n`;
    expect(run(`${text}\nNone open.\n`)).toEqual([]);
    expect(run(text), "the guide text alone doesn't answer").toContain(
      'good: open question 1 has no options table',
    );
  });

  it.each([
    '1. Which cap?',
    '* Which cap?',
    'Which cap?',
    '1. Which cap\n\nNone open.',
    '2) Which cap\n\nNone open.',
    '* Which cap\n\nNone open.',
    '+ Which cap\n\nNone open.',
    'Guide text.\n\n  - Which cap\n\nNone open.',
    '### Which cap\n\nNone open.',
    '| Option | Basis |\n\nNone open.',
    '**Which cap?**\n\nNone open.',
    'Which cap? A or B.\n\nNone open.',
    '**Cap value.** → Default: A.\n\nNone open.',
    'Guide text.\n\nNone open except the cap.',
  ])('AC-1: a question that is not a `- ` bullet (%j) is not skipped', (question) => {
    const text = `---\nevidence-date: 2026-12-17\n---\n\n## Open questions\n\n${question}\n`;
    expect(run(text)).toEqual(['good: open question 1 has no options table']);
  });

  it('AC-1: bullets after "None open.", and a numbered question above a bullet, are checked', () => {
    const none = edit(noTable(), '## Open questions\n', '## Open questions\n\nNone open.\n');
    expect(run(none)).toEqual(['good: open question 1 has no options table']);
    const numbered = edit(good, '## Open questions\n', '## Open questions\n\n1. Which cap?\n');
    expect(run(numbered)).toEqual(['good: open question 1 has no options table']);
  });

  it.each(['1.', '*'])('AC-1: a question marked %s fails, even with a valid table', (mark) => {
    const text = edit(good, '- **Maximum age.**', `${mark} **Maximum age.**`);
    expect(run(text)).toEqual(['good: open question 1 has no options table']);
  });

  it("AC-1: the repo's specs pass, exempt only by name, this spec not among them", () => {
    const { check, legacy } = load();
    expect(legacy).toContain('vertical-slices');
    expect(legacy).not.toContain('evidence-based-recommendations');
    expect(run(noTable(), LIMITS_MD, 'vertical-slices')).toEqual([]);
    expect(check(join(REPO_ROOT, 'docs/specs'), read('AGENTS.md'))).toEqual([]);
  });

  it.each([0, 2])('AC-2: %i (recommended) rows is an error', (count) => {
    const text =
      count === 0
        ? edit(good, 'A. Measured (recommended)', 'A. Measured')
        : edit(good, 'B. Vendor default', 'B. Vendor default (recommended)');
    expect(run(text)).toEqual([`${Q2} needs exactly one (recommended) row, found ${count}`]);
  });

  it.each(['opinion', ''])('AC-2: the basis "%s" is unknown', (label) => {
    const text = edit(good, /(B\. Six months\s*\|\s*)judgment/, `$1${label}`);
    expect(run(text)).toEqual([
      `good: open question 1 row "B. Six months" has unknown basis "${label}"`,
    ]);
  });

  it.each([
    ['practice', 'B. Vendor default', 'https://example.com/docs/limits', 'The docs'],
    ['data', 'A. Measured', /`grep[^`]*`/, 'grep'],
  ])('AC-2: a %s row without its kind of source has no source', (label, option, from, to) => {
    expect(run(edit(good, from, to))).toEqual([`${Q2} row "${option}" (${label}) has no source`]);
  });

  it.each([
    ['no link', /https:\S+radar /, ''],
    ['a link but no date', ' (2025-12)', ''],
  ])('AC-2: a trend row with %s has no source', (_name, from, to) => {
    expect(run(edit(good, from, to))).toEqual([`${Q1A} (trend) has no source`]);
  });

  it.each(['', 'evidence-date: YYYY-MM-DD\n'])(
    'AC-2: frontmatter without a real evidence-date (%j) is an error',
    (line) => {
      const text = edit(good, 'evidence-date: 2026-12-17\n', line);
      expect(run(text)).toEqual(['good: frontmatter has no evidence-date']);
    },
  );

  it('AC-2: an evidence-date followed by a # comment is read', () => {
    expect(run(edit(good, '2026-12-17', '2026-12-17 # day the sources were read'))).toEqual([]);
  });

  it.each([
    ['13 months old', '(2025-11)'],
    ['the oldest of two dates', '(2026-04, 2025-11)'],
  ])('AC-3: a trend source %s is too old', (_name, dates) => {
    expect(run(edit(good, '(2025-12)', dates))).toEqual([
      `${Q1A} trend source dated 2025-11 is older than 12 months before evidence-date`,
    ]);
  });

  it('AC-3: a source exactly 12 months old passes, and fails when the Limits row says 11', () => {
    expect(run(good)).toEqual([]);
    expect(run(good, edit(LIMITS_MD, '| 12 ', '| 11 '))).toEqual([
      `${Q1A} trend source dated 2025-12 is older than 11 months before evidence-date`,
    ]);
  });

  it("AC-3: a date inside a command is not the trend source's date", () => {
    expect(run(edit(good, '(2025-12)', '(2025-12), `x --since 2020-01-01`'))).toEqual([]);
  });

  it('AC-3: with no Limits row, that is the only error', () => {
    expect(run(noTable(), '## Limits\n')).toEqual([
      'evidence: AGENTS.md Limits has no "Trend source max age" row',
    ]);
  });

  it('AC-4: the evidence doc, the spec template and AGENTS.md Conventions are in place', () => {
    const doc = read('docs/evidence.md');
    for (const label of ['data', 'practice', 'trend', 'judgment'])
      expect(doc, `evidence.md defines ${label}`).toMatch(
        new RegExp(`^(\\||-)\\s*\\**\`${label}\``, 'm'),
      );
    const template = read('docs/specs/_template.md');
    expect(template).toMatch(/^---\n(?:(?!---\n).*\n)*?evidence-date:/);
    expect(specs.section(template, 'Open questions').replace(/ +/g, ' ')).toContain(
      '| Option | Basis | Evidence | Source |',
    );
    expect(specs.section(read('AGENTS.md'), 'Conventions')).toContain('docs/evidence.md');
  });

  it('AC-5: write-spec step 10 gives each open question the options table', () => {
    expectTheTable(item(WRITE_SPEC, 'Checklist', 10), 'write-spec step 10');
  });

  it('AC-5: write-spec says it is judgment, at step 10 or where step 13 asks', () => {
    const steps = item(WRITE_SPEC, 'Checklist', 10) + item(WRITE_SPEC, 'Checklist', 13);
    expectTheJudgment(steps, 'write-spec step 10 or 13');
  });

  it('AC-5: the write-spec report shows the open questions the same way', () => {
    const text = read(WRITE_SPEC);
    // The report's template has `##` headings of its own, and it is the last section.
    const report = text.slice(text.indexOf('\n## Report\n'));
    expectTheAsk(flat(report), 'the write-spec Report');
  });

  it('AC-5: implement-spec step 3 puts the planner questions to the human in that table', () => {
    expectTheAsk(item(IMPLEMENT_SPEC, 'Steps', 3), 'implement-spec step 3');
  });

  it('AC-5: the planner rules ask for the options table and name judgment', () => {
    expectTheAsk(flat(specs.section(read(PLANNER), 'Planning rules')), 'planner Planning rules');
  });

  it("AC-5: the planner's output format has the table header under Questions", () => {
    const questions = outputFormat(PLANNER)
      .split(/^(?=### )/m)
      .find((part) => part.startsWith('### Questions\n'));
    expect(questions, 'the output format has ### Questions').toBeDefined();
    expect(flat(questions ?? '')).toContain('| Option | Basis | Evidence | Source |');
  });

  it.each(['blocking', 'should-fix'])(
    "AC-6: the reviewer's output format ends the %s finding with Basis:",
    (severity) => {
      const found = items(outputFormat(REVIEWER)).find((text) =>
        new RegExp(`^\\d+\\. \\*\\*${severity}\\*\\*`).test(text),
      );
      expect(found, `the output format has a ${severity} item`).toBeDefined();
      const finding = flat(found ?? '');
      expect(finding).toContain('Basis:');
      expect(finding.indexOf('Basis:'), 'after the fix').toBeGreaterThan(finding.indexOf('Fix:'));
    },
  );

  it('AC-6: a reviewer check makes a bad source or default in a new option should-fix', () => {
    const checks = items(specs.section(read(REVIEWER), 'What to look for, in order'));
    const check = flat(checks.find((text) => text.includes('docs/evidence.md')) ?? '');
    expect(check, 'a reviewer check names docs/evidence.md').not.toBe('');
    expect(check).toContain('should-fix');
    expect(check, 'only new options').toMatch(/\bnew\b[^.]*\boption|\boption[^.]*\bnew\b/i);
    expect(check, 'a missing source').toMatch(
      /\b(missing|no|without)( a| its)? source\b|\bsource( is)? missing\b/i,
    );
    expect(check, 'a trend past the Limits value').toContain('Trend source max age');
    expect(check, 'the default against the recommended row').toMatch(/\bdefault\b/i);
    expect(check).toContain('(recommended)');
  });

  it("AC-7: the retro template tables each lesson's retro:collect measure and this week's value", () => {
    const changes = flat(specs.section(read(RETRO_TEMPLATE), 'Changes'));
    expect(changes).toContain('| Lesson | Measure | This week |');
    expect(changes, 'the measure is a collector column').toContain('retro:collect');
    expect(changes, 'a lesson no column covers').toContain('no column measures this');
  });

  it('AC-7: the retro template’s Data compares each measure with the previous retro', () => {
    const data = flat(specs.section(read(RETRO_TEMPLATE), 'Data'));
    expect(data).toContain('| Lesson | Measure | Value then | Value now |');
    const sentence = data
      .split(/(?<=\.) /)
      .find((text) => /\bcompare\b/i.test(text) && /\b(previous|last) retro\b/i.test(text));
    expect(sentence, 'a Data sentence compares with the previous retro').toBeDefined();
    expect(sentence).toMatch(/\beach measure\b/i);
  });

  it("AC-7: retro step 1 compares the previous retro's measures with this week's data", () => {
    const step = item(RETRO, 'Steps', 1);
    expect(step).toMatch(/\bcompare\b/i);
    expect(step).toMatch(/\b(previous|last) retro\b/i);
    expect(step).toMatch(/\bmeasure/i);
    expect(step).toMatch(/\bthis week['’]s data\b/i);
    expect(step, 'what to write when it named none').toContain('"None"');
  });

  it('AC-7: retro step 3 finds a root cause for a measure that did not improve', () => {
    const step = item(RETRO, 'Steps', 3);
    expect(step).toMatch(/\broot cause\b/i);
    expect(step).toMatch(/\bmeasure\b[^.]*\b(did not|didn['’]t) improve\b/i);
  });

  it('AC-7: retro step 4 names the column each lesson should move, and its value this week', () => {
    const step = item(RETRO, 'Steps', 4);
    expect(step).toMatch(/\blesson/i);
    expect(step).toContain('retro:collect');
    expect(step).toMatch(/\bcolumn\b[^.]*\bshould move\b/i);
    expect(step, 'a lesson no column covers').toContain('no column measures this');
    expect(step).toMatch(/\bvalue this week\b|\bthis week['’]s value\b/i);
    expect(step, 'weeks differ in PR count').toMatch(/\bnumber of PRs\b/i);
  });
});
