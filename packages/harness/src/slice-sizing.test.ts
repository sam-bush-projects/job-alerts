/**
 * Spec: docs/specs/slice-sizing.md (slice 1: AC-1 to AC-5).
 *
 * Reads the README, agents, skills and PR template. `expect.soft` lists every missing piece of
 * wording in one run.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');

/** The text under `## <name>`, up to the next `## ` heading. */
const section = (text: string, name: string): string =>
  new RegExp(`^## ${name}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(text)?.[1] ?? '';
/** Top-level numbered items, each with its continuation lines. */
const numbered = (text: string): string[] =>
  text.split(/^(?=\d+\. )/m).filter((item) => /^\d+\. /.test(item));
/** Top-level `- ` bullets, each with its continuation lines. */
const bullets = (text: string): string[] =>
  text.split(/^(?=- )/m).filter((item) => item.startsWith('- '));

const SIZE_SIGNS = /\bsize signs?\b/i;
const TARGET_ROW = '`Core lines per slice`';
const CAP_ROW = '`Core lines per slice, hard cap`';

describe('slice-sizing', () => {
  it('AC-1: Slice rules has a Size signs section naming all six signs, a target for planning and a cap that stops', () => {
    const sliceRules = section(read('docs/specs/README.md'), 'Slice rules');
    expect(sliceRules, 'README has Slice rules').not.toBe('');
    const [rules = '', signs = ''] = sliceRules.split(/^### Size signs\s*$/m);
    const names = bullets(signs).map((b) => /^- \*\*(.+?):?\*\*/.exec(b)?.[1]);
    for (const sign of [
      'Two intents',
      'Wide context',
      'Generic helper inside the slice',
      'Heavy test setup',
      'Pass-through',
      'Copied boilerplate',
    ]) {
      expect.soft(names, `### Size signs has a "${sign}" bullet`).toContain(sign);
    }
    expect
      .soft(
        bullets(rules).some(
          (b) => b.includes(TARGET_ROW) && /\btarget\b/i.test(b) && /\bplan/i.test(b),
        ),
        'a rule says the core-lines target is for planning',
      )
      .toBe(true);
    expect
      .soft(
        bullets(rules).some((b) => b.includes(CAP_ROW) && /\bstop\b/i.test(b)),
        'a rule says the hard cap is the stop',
      )
      .toBe(true);
  });

  it('AC-2: the write-spec step that groups criteria checks each slice against the size signs and names the target', () => {
    const steps = numbered(section(read('.claude/skills/write-spec/SKILL.md'), 'Checklist'));
    const step = steps.find((s) => /\bslices\b/.test(s) && /walking skeleton/i.test(s)) ?? '';
    expect(step, 'a step groups criteria into slices').not.toBe('');
    expect.soft(step, 'checks the size signs').toMatch(SIZE_SIGNS);
    expect.soft(step, 'calls the core-lines limit a target').toMatch(/\btarget\b/i);
    expect.soft(step, 'names the target row').toContain(TARGET_ROW);
  });

  it('AC-3: a planning rule checks the size signs; the Slice output has a Size signs line and a target, not a budget', () => {
    const planner = read('.claude/agents/planner.md');
    const rules = bullets(section(planner, 'Planning rules'));
    expect(rules, 'planner has planning rules').not.toEqual([]);
    expect
      .soft(
        rules.some((r) => /\bslice\b/i.test(r) && SIZE_SIGNS.test(r)),
        'a planning rule checks each slice against the size signs',
      )
      .toBe(true);

    const output = /^### Slice <n>[\s\S]*?(?=^### )/m.exec(planner)?.[0].split('\n') ?? [];
    const estimate = output.find((l) => /est\. core lines/i.test(l)) ?? '';
    expect(estimate, 'the Slice output has a core-lines estimate').not.toBe('');
    expect.soft(estimate, 'the estimate is against the target').toMatch(/\btarget\b/i);
    expect.soft(estimate, 'the estimate is not against a budget').not.toMatch(/budget/i);
    expect
      .soft(
        output.some((l) => l.startsWith('Size signs:')),
        'the Slice output has a `Size signs:` line',
      )
      .toBe(true);
  });

  it('AC-4: the reviewer slice discipline item reports size signs the diff shows under should-fix', () => {
    const items = numbered(
      section(read('.claude/agents/reviewer.md'), 'What to look for, in order'),
    );
    const item = items.find((s) => /Slices table/.test(s)) ?? '';
    expect(item, 'a slice discipline item exists').not.toBe('');
    // The item already says should-fix for other findings, so both must be in one sentence.
    expect(
      item.split(/\.\s+/).filter((s) => SIZE_SIGNS.test(s) && /\bshould-fix\b/.test(s)),
      'one sentence reports the size signs under should-fix',
    ).not.toEqual([]);
  });

  it('AC-5: open-pr step 1 says over target means Risks says why the slice is one concern, with no stop', () => {
    const step = numbered(section(read('.claude/skills/open-pr/SKILL.md'), 'Steps'))[0] ?? '';
    const overTarget = /over target[\s\S]*?(?=If it exits 1|(?![\s\S]))/i.exec(step)?.[0] ?? '';
    expect(overTarget, 'step 1 covers over target').not.toBe('');
    expect.soft(overTarget).toMatch(/\bRisks\b/);
    expect.soft(overTarget).toMatch(/\bone concern\b/i);
    expect.soft(overTarget).toMatch(/\bno stop\b/i);
  });

  it('AC-5: open-pr and the PR template have a Slice size line under Risks', () => {
    const steps = numbered(section(read('.claude/skills/open-pr/SKILL.md'), 'Steps'));
    expect
      .soft(
        steps.some((s) => /\bRisks\b[\s\S]*`Slice size:/.test(s)),
        'an open-pr step puts a `Slice size:` line under Risks',
      )
      .toBe(true);
    const risks = section(read('.github/pull_request_template.md'), 'Risks');
    expect(risks, 'the template has a Risks section').not.toBe('');
    expect.soft(risks, 'template Risks has a Slice size line').toMatch(/^- Slice size:/m);
  });

  it('AC-5: the implement-spec stop list names the hard cap for core lines, not the target', () => {
    const stops = section(read('.claude/skills/implement-spec/SKILL.md'), 'Stop and report if');
    expect(stops, 'implement-spec has a stop list').not.toBe('');
    expect.soft(stops, 'stops over the hard cap').toContain(CAP_ROW);
    expect.soft(stops, 'does not stop over the target').not.toContain(TARGET_ROW);
  });
});
