/**
 * Spec: docs/specs/evidence-based-recommendations.md (slice 1: AC-1 to AC-4).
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

  it.each(['1. Which cap?', '* Which cap?', 'Which cap?'])(
    'AC-1: a question that is not a `- ` bullet (%s) is not skipped',
    (question) => {
      const text = `---\nevidence-date: 2026-12-17\n---\n\n## Open questions\n\n${question}\n`;
      expect(run(text)).toEqual(['good: open question 1 has no options table']);
    },
  );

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
});
