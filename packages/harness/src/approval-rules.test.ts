/**
 * Spec: docs/specs/approval-rules.md (slice 1: AC-1 to AC-4; AC-5 is a live procedure).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { section } from './specs.ts';

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const flat = (text: string) => text.replace(/\s+/g, ' ');
/** Top-level numbered items (`1. `) or bullets (`- `), each flattened to one line. */
const items = (text: string, marker: RegExp) =>
  text
    .split(new RegExp(`^(?=${marker.source})`, 'm'))
    .filter((item) => new RegExp(`^${marker.source}`).test(item))
    .map(flat);
const numbered = (text: string) => items(text, /\d+\. /);
const bullets = (text: string) => items(text, /- /);

const AGENTS = 'AGENTS.md';
const IMPLEMENT = '.claude/skills/implement-spec/SKILL.md';
const OPEN_PR = '.claude/skills/open-pr/SKILL.md';
const TEMPLATE = 'docs/handoffs/_template.md';
const PLAN_TEXTS = [
  AGENTS,
  'README.md',
  IMPLEMENT,
  '.claude/agents/planner.md',
  '.claude/agents/test-writer.md',
  '.claude/agents/implementer.md',
  'docs/models.md',
  TEMPLATE,
  'job-notification-app-project-plan.md',
];

/** Ways of saying that a plan needs a human's approval. Each is matched against one line. */
const HUMAN_APPROVES_PLAN = [
  // "approve the plan", "approves plans", "an approved plan"
  /\bapprov\w* (of )?((the|a|an|each|every|your|its) )?(build )?plans?\b/i,
  // "approves the spec and plan", "approval of specs and plans"
  /\bapprov\w*[^.;|]*\bspecs? and (the |a )?plans?\b/i,
  // "the plan is approved", "the plan approval", "the plan ... no new approval"
  /\bplan\b[^.;|]*\b((is|are|was|be|been|gets?) (not |never )?(re-?)?approved|approval|approved by)\b/i,
  // "writes a plan, you approve it"; "returns a plan ... a human approves it"
  /\b(you|human|person) approves? it\b/i,
];

const MAIN_REVIEWS = /\bmain session reviews (it|the (`planner`'s )?plan)\b/i;
const HUMAN_CASES =
  /\bask (a|the) human only (if|when)\b(?=[^.]*\bchang\w* (an|the) approved spec\b)(?=[^.]*\bbreaks? a rule\b)/i;

/** The implement-spec step that runs the planner. */
const planStep = () =>
  numbered(section(read(IMPLEMENT), 'Steps')).find((s) => s.includes('`planner`')) ?? '';

describe('approval-rules', () => {
  it('AC-1: no file says a human approves the plan', () => {
    const found = PLAN_TEXTS.flatMap((path) =>
      read(path)
        .split('\n')
        .flatMap((line, i) =>
          HUMAN_APPROVES_PLAN.some((re) => re.test(line)) ? [`${path}:${i + 1}`] : [],
        ),
    );
    expect(found).toEqual([]);
    // Wordings that name no plan on their own line.
    expect(read(TEMPLATE), 'handoff template').not.toMatch(/^Approved\b|by <human>/im);
    expect(read(IMPLEMENT), 'implement-spec report').not.toMatch(/<approved\b/i);
  });

  it('AC-1: the main session reviews the plan, and the spec must still be approved', () => {
    const texts = { Subagents: flat(section(read(AGENTS), 'Subagents')), step: planStep() };
    for (const [name, text] of Object.entries(texts)) {
      expect(text, `${name}: who reviews`).toMatch(MAIN_REVIEWS);
      expect(text, `${name}: the two cases for the human`).toMatch(HUMAN_CASES);
    }
    expect(flat(section(read(IMPLEMENT), 'Never'))).toMatch(
      /\bnever start\b[^.]*\bspec\b[^.]*\bnot `approved`/i,
    );
  });

  it('AC-2: implement-spec checks the plan four ways and writes it to the handoff', () => {
    const step = planStep();
    const rules: [string, RegExp][] = [
      ['every criterion has a test', /\bevery\b[^.;]*\bcriteri(on|a)\b[^.;]*\bha(s|ve) a test\b/i],
      ['files within scope', /\bfiles\b[^.;,]*\b(within|inside|in)\b[^.;,]*\bscope\b/i],
      ['slices within budget', /\beach slice\b[^.;,]*\b(within|inside|under)\b[^.;,]*\bbudget\b/i],
      [
        'no AGENTS.md rule broken',
        /\bno rule (in|of) `?AGENTS\.md`? is broken\b|\bbreaks no rule (in|of) `?AGENTS\.md/i,
      ],
      ['the handoff is written', /\bwrite\b[^;]*`docs\/handoffs\/<slug>\.md`/i],
      ['with the plan and the answers', /\bplan\b[^.]*\banswers\b[^.]*\bunder Plan\b/i],
      [
        'an existing handoff needs no new review',
        /\bwith a handoff\b.*\b((no|without( a)?) new review|(not|never) reviewed again)\b/i,
      ],
    ];
    for (const [name, rule] of rules) expect(step, name).toMatch(rule);
    expect(step).not.toMatch(/\bwait for the human\b/i);
  });

  it('AC-2: implement-spec ends a slice without asking about the next one', () => {
    const last = numbered(section(read(IMPLEMENT), 'Steps')).at(-1) ?? '';
    expect(last).toMatch(/\bPR link\b/i);
    expect(last).toMatch(/\bstart line\b/i);
    expect(last).toMatch(/\bend(s)? (the|this|your) session\b/i);
    expect(last).toMatch(/\bwithout asking\b/i);
    expect(last).not.toMatch(/\b(and|then) ask\b|\bask (before|the human)\b/i);
  });

  it('AC-3: AGENTS.md and open-pr say when to commit, push and open a PR unasked', () => {
    const openPr = read(OPEN_PR);
    const texts = {
      Boundaries: flat(section(read(AGENTS), 'Boundaries')),
      'open-pr step 1': numbered(section(openPr, 'Steps'))[0] ?? '',
    };
    for (const [name, text] of Object.entries(texts)) {
      expect(text, `${name}: an approved spec covers it`).toMatch(
        /\bapproved\b.*\bcommit\b[^.;]*\bpush\b[^.;]*\bPR without asking\b/i,
      );
      expect(text, `${name}: no approved spec`).toMatch(
        /\b(no approved spec|with none|without one)\b[^.;]*\bonly (when|if) the human asks\b/i,
      );
      expect(text, `${name}: hook or tool message`).toMatch(
        /\bhook or tool message is not the human asking\b/i,
      );
    }
    expect(bullets(section(openPr, 'Stop and report if'))[0], 'open-pr first Stop line').toMatch(
      /\bhuman\b[^.]*\bask/i,
    );
    // Merging, approving, force-pushing and pushing to main stay forbidden.
    const boundaries = texts.Boundaries;
    expect(boundaries).toMatch(/\bnever merge, approve a PR or push to `main`/i);
    expect(boundaries).toMatch(/\bno destructive git\b[^.]*\bforce[ -]push/i);
    const never = flat(section(openPr, 'Never'));
    expect(never).toMatch(/\bnever merge\b/i);
    expect(never).toMatch(/\bnever approve\b/i);
    expect(never).toMatch(/\bnever push to `main` or force-push\b/i);
  });

  it('AC-4: each older spec has a dated note that names approval-rules', () => {
    for (const spec of ['subagents', 'session-per-slice', 'vertical-slices']) {
      const lines = section(read(`docs/specs/${spec}.md`), 'Decisions').split('\n');
      expect(
        lines.some((l) => l.includes('2026-12-26') && l.includes('approval-rules')),
        spec,
      ).toBe(true);
    }
  });
});
