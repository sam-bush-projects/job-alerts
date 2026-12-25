import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { parseFrontmatter } from './frontmatter.ts';
import { section } from './specs.ts';

const GRILL_ME = '.claude/skills/grill-me/SKILL.md';
const WRITE_SPEC = '.claude/skills/write-spec/SKILL.md';
const TEMPLATE = 'docs/briefs/_template.md';
const BRIEF_SECTIONS = [
  'Goal',
  'Who it is for',
  'Success looks like',
  'In',
  'Out',
  'How it works',
  'Decisions',
  'Assumptions',
  'Specs to write',
];

/** A repo file's text; fails with the file's name when it does not exist. */
function read(path: string): string {
  const full = join(REPO_ROOT, path);
  expect(existsSync(full), `${path} exists`).toBe(true);
  return readFileSync(full, 'utf8');
}

/** True when one sentence (or line) of `text` matches every pattern. */
function sentenceWith(text: string, ...patterns: RegExp[]): boolean {
  return text.split(/(?<=[.!?;])\s+|\n/).some((s) => patterns.every((p) => p.test(s)));
}

describe('grill-me', () => {
  it('AC-1: the AGENTS.md Skills section names grill-me', () => {
    expect(section(read('AGENTS.md'), 'Skills')).toContain('`grill-me`');
  });

  it('AC-2: Steps look up facts, ask in numbered rounds with recommendations, and keep assumptions', () => {
    const steps = section(read(GRILL_ME), 'Steps');
    const rules: [string, RegExp[]][] = [
      ['look up facts', [/\blooks?\b.*\bup\b/i, /\bfacts?\b/i]],
      ['ask only for decisions', [/\bask/i, /\bonly\b/i, /\bdecisions?\b/i]],
      ['ask in rounds', [/\bask/i, /\brounds?\b/i]],
      ['number the questions', [/\bnumber(s|ed)?\b/i, /\bquestions?\b/i]],
      [
        'a recommended answer and a reason with each',
        [/\b(each|every)\b/i, /\brecommend(ed|s)?\b/i, /\banswer\b/i, /\breason\b/i],
      ],
      [
        'hold back a question that depends on an open one',
        [/\bdepends?\b/i, /\b(open|unanswered)\b/i, /\b(waits?|later|holds?|held)\b/i],
      ],
      ['unanswered questions become assumptions', [/\b(open|unanswered)\b/i, /\bassumptions?\b/i]],
    ];
    for (const [rule, patterns] of rules) {
      expect.soft(sentenceWith(steps, ...patterns), `Steps say: ${rule}`).toBe(true);
    }
  });

  it('AC-2: Steps ask before going on with an idea outside the plan', () => {
    const steps = section(read(GRILL_ME), 'Steps');
    expect(
      sentenceWith(steps, /\b(outside|beyond|not in)\b/i, /\b(plan|MVP)\b/i, /\bask/i),
      'Steps say to ask before going on with an idea outside the plan',
    ).toBe(true);
  });

  it('AC-2: Never forbids code, tests or a spec during the interview, and agreed without a yes', () => {
    const never = section(read(GRILL_ME), 'Never');
    expect
      .soft(
        sentenceWith(never, /\bwrit/i, /\bcode\b/i, /\btests?\b/i, /\bspec\b/i, /\binterview/i),
        'Never forbids writing code, tests or a spec during the interview',
      )
      .toBe(true);
    expect
      .soft(
        sentenceWith(never, /status: agreed/, /\b(without|before|until|unless)\b/i, /\byes\b/i),
        "Never forbids status: agreed without the person's yes",
      )
      .toBe(true);
  });

  it('AC-3: the brief template is a draft with the nine sections in order', () => {
    const { frontmatter, body } = parseFrontmatter(TEMPLATE, read(TEMPLATE));
    expect(frontmatter['status']?.split('#')[0]?.trim()).toBe('draft');
    const headings = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]?.trim());
    expect(headings).toEqual(BRIEF_SECTIONS);
  });

  it('AC-3: Steps name the template and the brief path', () => {
    const steps = section(read(GRILL_ME), 'Steps');
    expect(steps, 'Steps name the template').toContain(TEMPLATE);
    expect(steps, "Steps name the brief's path").toContain('docs/briefs/<slug>.md');
  });

  it("AC-3: Steps say the brief is uncommitted until the first spec's PR", () => {
    const steps = section(read(GRILL_ME), 'Steps');
    expect
      .soft(
        sentenceWith(steps, /\b(uncommitted|not (yet )?(been )?committed)\b/i),
        'Steps say the brief is uncommitted',
      )
      .toBe(true);
    expect
      .soft(
        sentenceWith(steps, /\bcommit/i, /\bfirst spec\b/i, /\bPR\b/),
        "Steps say the brief is committed with the first spec's PR",
      )
      .toBe(true);
  });

  it('AC-4: write-spec uses only an agreed brief and still works without one', () => {
    const checklist = section(read(WRITE_SPEC), 'Checklist');
    const rules: [string, RegExp[]][] = [
      [
        'a brief is used only when it says status: agreed',
        [/\bbrief\b/i, /status: agreed/, /\b(only|agreed brief|when|if)\b/i],
      ],
      [
        "the brief's assumptions become open questions",
        [/\bassumptions?\b/i, /\bopen questions?\b/i],
      ],
      ['the brief is committed with the spec', [/\bbrief\b/i, /\bcommit/i, /\bspec\b/i]],
      ['it works without a brief', [/\b(no|without)( an?| such)?( agreed)? brief\b/i]],
    ];
    for (const [rule, patterns] of rules) {
      expect.soft(sentenceWith(checklist, ...patterns), `Checklist says: ${rule}`).toBe(true);
    }
  });

  it('AC-4: the README "Spec first" step names /grill-me', () => {
    const step = /^\d+\. \*\*Spec first\b.*$/m.exec(read('README.md'))?.[0] ?? '';
    expect(step, 'README has a "Spec first" step').not.toBe('');
    expect(step).toContain('/grill-me');
  });
});
