/**
 * Spec: docs/specs/vertical-slices.md (slice 1: AC-1 to AC-4; AC-5 is in skills.test.ts).
 *
 * `src/specs.ts` exports `checkSpecSlices(specsDir, agentsMd): string[]` (one message per problem,
 * each naming the spec file), `LEGACY_UNSLICED` and `readLimit(agentsMd, name): number`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { checkSpecSlices, LEGACY_UNSLICED, readLimit } from './specs.ts';

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const FIXTURES = join(REPO_ROOT, 'packages/harness/test-fixtures/slices');
const AGENTS = read('AGENTS.md');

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
});
