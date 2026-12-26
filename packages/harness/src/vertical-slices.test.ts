/**
 * Spec: docs/specs/vertical-slices.md (slice 1: AC-1 to AC-4; AC-5 is in skills.test.ts.
 * Slice 2: AC-6, AC-7; skills AC-1 expects the new implement-spec skill.
 * Slice 3: AC-9, AC-10 here; AC-8 is in slice-size.test.ts.
 * Slice 4: AC-12 here; AC-11 is in packages/retro/src/core-lines.test.ts; AC-13 is live).
 *
 * `src/specs.ts` exports `checkSpecSlices(specsDir, agentsMd): string[]` (one message per problem,
 * each naming the spec file), `LEGACY_UNSLICED`, `readLimit(agentsMd, name): number` and
 * `checkGoldenSlice(root, agentsMd): string[]` (messages start `golden slice:`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { checkGoldenSlice, checkSpecSlices, LEGACY_UNSLICED, readLimit } from './specs.ts';

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const FIXTURES = join(REPO_ROOT, 'packages/harness/test-fixtures/slices');
const GOLDEN = join(REPO_ROOT, 'packages/harness/test-fixtures/golden-slice');
const AGENTS = read('AGENTS.md');

/** The text under `## <name>`, up to the next `## ` heading. */
const section = (text: string, name: string): string =>
  new RegExp(`^## ${name}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(text)?.[1] ?? '';
/** Top-level numbered items, each with its continuation lines. */
const numbered = (text: string): string[] =>
  text.split(/^(?=\d+\. )/m).filter((item) => /^\d+\. /.test(item));
/** Top-level `- ` bullets, each with its continuation lines. */
const bullets = (text: string): string[] =>
  text.split(/^(?=- )/m).filter((item) => item.startsWith('- '));

describe('vertical-slices', () => {
  it('AC-1: the template has a Slices table and the README has slice rules', () => {
    const template = read('docs/specs/_template.md');
    const criteria = template.indexOf('## Acceptance criteria');
    const slices = template.indexOf('## Slices');
    expect(criteria).toBeGreaterThan(-1);
    expect(slices).toBeGreaterThan(criteria);
    expect(template.slice(slices)).toMatch(
      /\|\s*#\s*\|\s*ACs\s*\|\s*What ships\s*\|\s*Est\. core lines\s*\|/,
    );
    const readme = read('docs/specs/README.md');
    const rules = /^## Slice rules\s*\n([\s\S]*?)(?=^## )/m.exec(readme)?.[1] ?? '';
    expect(rules).toMatch(/walking skeleton/i);
    expect(rules).toContain('Core lines per slice');
    expect(rules).toContain('Acceptance criteria per slice');
  });

  it('AC-2: the good fixture passes and each bad fixture gives one message naming the problem', () => {
    expect(checkSpecSlices(join(FIXTURES, 'good'), AGENTS)).toEqual([]);
    const cases: [string, RegExp][] = [
      ['no-table', /no-table\.md: no Slices table/],
      ['unsliced-ac', /unsliced-ac\.md: AC-2 is in no slice/],
      ['duplicate-ac', /duplicate-ac\.md: AC-2 is in more than one slice/],
      ['unknown-ac', /unknown-ac\.md: slice 1: unknown criterion AC-9/],
      ['too-many-acs', /too-many-acs\.md: slice 1: 6 criteria \(budget 5\)/],
      ['too-many-lines', /too-many-lines\.md: slice 1: 450 core lines \(budget 400\)/],
      ['no-skeleton', /no-skeleton\.md: slice 1: .*Walking skeleton/],
    ];
    for (const [dir, want] of cases) {
      const messages = checkSpecSlices(join(FIXTURES, dir), AGENTS);
      expect(messages, dir).toHaveLength(1);
      expect(messages[0], dir).toMatch(want);
    }
    expect(LEGACY_UNSLICED).toContain('hooks');
    expect(checkSpecSlices(join(FIXTURES, 'legacy'), AGENTS)).toEqual([]);
  });

  it('AC-3: every non-legacy spec in docs/specs passes, this one included', () => {
    expect(LEGACY_UNSLICED).not.toContain('vertical-slices');
    expect(checkSpecSlices(join(REPO_ROOT, 'docs/specs'), AGENTS)).toEqual([]);
  });

  it('AC-4: Limits has the slice budgets, Conventions says one slice per PR, budgets come from Limits', () => {
    expect(readLimit(AGENTS, 'Core lines per slice')).toBe(400);
    expect(readLimit(AGENTS, 'Acceptance criteria per slice')).toBe(5);
    const limits = /^## Limits\s*\n([\s\S]*?)(?=^## )/m.exec(AGENTS)?.[1] ?? '';
    for (const name of ['Core lines per slice', 'Acceptance criteria per slice']) {
      const row = limits.split('\n').find((l) => l.includes(name)) ?? '';
      expect(row, name).toContain('packages/harness/src/specs.ts');
    }
    const conventions = /^## Conventions\s*\n([\s\S]*?)(?=^## )/m.exec(AGENTS)?.[1] ?? '';
    expect(conventions).toMatch(/One slice per PR/);
    const lowBudget = AGENTS.replace(
      /(\|\s*Core lines per slice\s*\|[^|]*\|\s*)400(\s*\|)/,
      '$1100$2',
    );
    expect(readLimit(lowBudget, 'Core lines per slice')).toBe(100);
    const messages = checkSpecSlices(join(FIXTURES, 'good'), lowBudget);
    expect(messages).toContainEqual(
      expect.stringMatching(/good\.md: slice 1: 380 core lines \(budget 100\)/),
    );
  });

  it('AC-6: the planner plans per slice (red, green, docs) with Slice and Invariants output; test-writer and implementer take the slice', () => {
    const planner = read('.claude/agents/planner.md');
    const rules = bullets(section(planner, 'Planning rules'));
    const ordered = rules.find((rule) => {
      const lower = rule.toLowerCase();
      const at = (w: string) => lower.search(new RegExp(`\\b${w}\\b`));
      const [red, green, docs] = [at('red'), at('green'), at('docs')] as const;
      return /\bslices?\b/.test(lower) && red >= 0 && green > red && docs > green;
    });
    expect(
      ordered,
      'a planner rule plans files per slice: red, then green, then docs',
    ).toBeDefined();
    const output = planner.slice(planner.indexOf('## Output')); // the format is a fenced block with its own headings
    expect(output).toMatch(/^### Slice\b/m);
    const invariants = /^### Invariants\s*\n+(\|[^\n]*)/m.exec(output)?.[1] ?? '';
    for (const column of ['Invariant', 'Domain module', 'Slices']) {
      expect(invariants, `Invariants table has ${column}`).toContain(column);
    }
    for (const agent of ['test-writer', 'implementer']) {
      const inputs = section(read(`.claude/agents/${agent}.md`), 'Inputs');
      expect(inputs, `${agent} has ## Inputs`).not.toBe('');
      expect(inputs, `${agent} Inputs name the slice`).toMatch(/\bslice\b/i);
    }
  });

  it('AC-6: implement-spec loops over slices, runs the five agents in order, gives the reviewer only the spec path and base ref, and stops without asking about the next slice', () => {
    const steps = section(read('.claude/skills/implement-spec/SKILL.md'), 'Steps');
    const items = numbered(steps);
    expect(items.length, 'implement-spec has numbered Steps').toBeGreaterThan(0);
    expect(items.some((s) => /for each slice/i.test(s))).toBe(true);
    const positions = ['planner', 'test-writer', 'implementer', 'refactorer', 'reviewer'].map((a) =>
      steps.indexOf(`\`${a}\``),
    );
    expect(
      positions.every((p) => p >= 0),
      'all five agents named',
    ).toBe(true);
    expect(positions, 'agents in order').toEqual([...positions].sort((a, b) => a - b));
    expect(steps).toMatch(/only the spec path and the base ref/i);
    expect(steps).toContain('2 review rounds');
    expect(
      items.some(
        (s) =>
          /\bslice\b/i.test(s) &&
          /\bcommit/i.test(s) &&
          /without asking/i.test(s) &&
          s.includes('`open-pr`'),
      ),
      'a step commits the slice and opens its PR through `open-pr` without asking',
    ).toBe(true);
    expect(steps).not.toMatch(/ask the human whether to commit/i);
    const boundaries = AGENTS.slice(AGENTS.indexOf('## Boundaries'));
    expect(boundaries, 'approval of the spec covers the push').toMatch(
      /commit, push its branch and open its PR without asking/i,
    );
    expect(boundaries).not.toMatch(/don't push[^\n]*unless asked/i);
    expect(
      items.some(
        (s) => /\b(stop|end)\b/i.test(s) && /\bwithout asking\b/i.test(s) && /next slice/i.test(s),
      ),
      'a step ends the session without asking about the next slice',
    ).toBe(true);
    const reviewer = read('.claude/agents/reviewer.md');
    expect(section(reviewer, 'Inputs')).toMatch(/You get a spec path and a base ref/);
  });

  it('AC-7: a Dependency rule keeps shared invariants in packages/* domain modules, and the reviewer flags a re-implementation under should-fix', () => {
    const rules = bullets(
      /^Dependency rules:\s*\n([\s\S]*?)(?=\n\n[^-\s])/m.exec(AGENTS)?.[1] ?? '',
    );
    expect(
      rules.some(
        (r) =>
          /\binvariants?\b/i.test(r) &&
          /domain modules?/i.test(r) &&
          r.includes('packages/') &&
          /\bhandlers?\b/i.test(r) &&
          /never re-implement/i.test(r),
      ),
      'a Dependency rule: invariants live in packages/* domain modules; handlers never re-implement them',
    ).toBe(true);
    const lookFor = numbered(
      section(read('.claude/agents/reviewer.md'), 'What to look for, in order'),
    );
    expect(
      lookFor.some((s) => /invariant/i.test(s) && /handler/i.test(s) && /\bshould-fix\b/.test(s)),
      'a reviewer item flags a re-implemented invariant under should-fix',
    ).toBe(true);
  });

  it('AC-9: open-pr runs pnpm slice:size before committing and stops on exit 1; the PR template has a Slice line under Spec; Commands list slice:size', () => {
    const openPr = read('.claude/skills/open-pr/SKILL.md');
    const steps = numbered(section(openPr, 'Steps'));
    const sizeStep = steps.findIndex((s) => s.includes('pnpm slice:size'));
    const commitStep = steps.findIndex((s) => /git commit/.test(s));
    expect(sizeStep, 'a step runs pnpm slice:size').toBeGreaterThanOrEqual(0);
    expect(commitStep, 'a step commits').toBeGreaterThanOrEqual(0);
    expect(sizeStep, 'slice:size runs before the commit').toBeLessThanOrEqual(commitStep);
    const size = steps[sizeStep] ?? '';
    expect(size, 'exit 1 stops and asks').toMatch(/exits? 1[\s\S]*stop and ask/i);
    expect(size, 'over target goes under Risks').toMatch(/over target[\s\S]*Risks/i);
    expect(section(openPr, 'Stop and report if')).toContain('pnpm slice:size');

    const template = read('.github/pull_request_template.md').split('\n');
    const spec = template.findIndex((l) => l.startsWith('Spec:'));
    const slice = template.findIndex((l) => /^Slice: <n> of <m>\s*$/.test(l));
    expect(spec, 'template has a Spec: line').toBeGreaterThanOrEqual(0);
    expect(slice, 'Slice line comes after the Spec line').toBeGreaterThan(spec);
    expect(
      template.findIndex((l) => /^[*_]*Spec/.test(l)),
      'the Spec: line is the first body line starting with Spec (pr-review.yml)',
    ).toBe(spec);

    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['slice:size']).toBe('node packages/harness/src/bin/slice-size.ts');
    expect(section(AGENTS, 'Commands')).toMatch(/^pnpm slice:size\b/m);
  });

  it('AC-10: the reviewer finds the slice, reports out-of-slice changes, a second concern and core lines over the cap under should-fix, measured with git diff -w --numstat', () => {
    const lookFor = numbered(
      section(read('.claude/agents/reviewer.md'), 'What to look for, in order'),
    );
    const item = lookFor.find((s) => /Slices table/.test(s)) ?? '';
    expect(item, 'a reviewer item finds the slice from the Slices table').not.toBe('');
    expect(item).toMatch(/outside (?:that|the) slice/i);
    expect(item).toMatch(/second concern/i);
    expect(item).toContain('Core lines per slice, hard cap');
    expect(item).toMatch(/\bshould-fix\b/);
    expect(item).toContain('git diff -w --numstat');
    expect(item).toMatch(/\bCI\b/);
  });

  it("AC-12: the repo's golden slice passes checkGoldenSlice(); keyword-matching has a Slices table and is not legacy", () => {
    expect(checkGoldenSlice(REPO_ROOT, AGENTS)).toEqual([]);
    const golden = section(AGENTS, 'Golden slice');
    const roles = new Map(
      bullets(golden).flatMap((line) => {
        const m = /^- `([^`]+)` — (\w+)/.exec(line);
        return m ? [[m[2], m[1]] as const] : [];
      }),
    );
    expect(roles.get('spec')).toBe('docs/specs/keyword-matching.md');
    expect(roles.get('domain')).toBe('packages/shared/src/keywords.ts');
    expect(roles.get('handler')).toBe('apps/worker/src/processors.ts');
    expect(roles.get('test')).toBe('packages/shared/src/keywords.test.ts');
    expect(LEGACY_UNSLICED).not.toContain('keyword-matching');
    expect(section(read('docs/specs/keyword-matching.md'), 'Slices')).toMatch(
      /\|\s*#\s*\|\s*ACs\s*\|\s*What ships\s*\|\s*Est\. core lines\s*\|/,
    );
  });

  it('AC-12: golden-slice fixtures give one message each: missing path, no domain role, spec with no walking skeleton, handler not importing the domain', () => {
    const agentsOf = (dir: string) => readFileSync(join(GOLDEN, dir, 'AGENTS.md'), 'utf8');
    expect(checkGoldenSlice(join(GOLDEN, 'good'), agentsOf('good'))).toEqual([]);
    const cases: [string, RegExp][] = [
      ['missing-path', /src\/domain\.check\.ts/],
      ['missing-domain', /\bdomain\b/],
      ['no-skeleton', /example\.md.*Walking skeleton/],
      ['no-import', /handler/],
    ];
    for (const [dir, want] of cases) {
      const messages = checkGoldenSlice(join(GOLDEN, dir), agentsOf(dir));
      expect(messages, dir).toHaveLength(1);
      expect(messages[0], dir).toMatch(/^golden slice:/);
      expect(messages[0], dir).toMatch(want);
    }
  });

  it('AC-12: write-spec and the planner name the golden slice', () => {
    for (const path of ['.claude/skills/write-spec/SKILL.md', '.claude/agents/planner.md']) {
      const text = read(path);
      expect(text, `${path} names the golden slice`).toMatch(/golden slice/i);
      expect(
        text.split('\n').some((l) => l.includes('AGENTS.md') && /golden slice/i.test(l)),
        `${path} points at the AGENTS.md Golden slice section`,
      ).toBe(true);
    }
  });
});
