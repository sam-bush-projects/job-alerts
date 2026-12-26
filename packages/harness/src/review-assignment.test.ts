import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const read = (rel: string): string => readFileSync(join(REPO_ROOT, rel), 'utf8');

describe('review-assignment', () => {
  it('AC-1: CODEOWNERS has one rule, * owned by only @sbush92', () => {
    const file = '.github/CODEOWNERS';
    expect(existsSync(join(REPO_ROOT, file)), file).toBe(true);
    const rules = read(file)
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'));
    expect(rules).toHaveLength(1);
    const [pattern, ...owners] = (rules[0] ?? '').split(/\s+/);
    expect(pattern).toBe('*');
    expect(owners).toEqual(['@sbush92']);
  });

  describe('pull_request_template.md', () => {
    const file = '.github/pull_request_template.md';
    const section = (): string => {
      const text = read(file);
      return (
        /^## Reviewer checklist[ \t]*\n([\s\S]*?)(?=^#{1,6}\s|^---\s*$|(?![\s\S]))/m.exec(
          text,
        )?.[1] ?? ''
      );
    };

    it('AC-2: has a Reviewer checklist section after Risks, before the footer', () => {
      const text = read(file);
      const risks = text.search(/^## Risks\s*$/m);
      const checklist = text.search(/^## Reviewer checklist\s*$/m);
      const footer = text.search(/human merges/i);
      expect(risks, '## Risks').toBeGreaterThan(-1);
      expect(checklist, '## Reviewer checklist').toBeGreaterThan(risks);
      expect(footer, 'footer').toBeGreaterThan(checklist);
    });

    it('AC-2: the checklist has four unticked items for signed commits, secrets, migration label and docs', () => {
      const items = section()
        .split('\n')
        .filter((l) => /^\s*- \[ \]/.test(l));
      expect(items.length).toBeGreaterThanOrEqual(4);
      const has = (re: RegExp) => items.some((i) => re.test(i));
      expect(has(/signed/i), 'signed commits').toBe(true);
      expect(has(/secret/i), 'secrets').toBe(true);
      expect(has(/migration-reviewed/), 'migration-reviewed label').toBe(true);
      expect(has(/docs/i), 'docs').toBe(true);
    });

    it('AC-2: the Spec: line and the pr-loop AC-1 sections are still present', () => {
      const text = read(file);
      expect(text).toMatch(/^Spec:/m);
      const headings = [...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) =>
        (m[1] ?? '').toLowerCase(),
      );
      const has = (re: RegExp) => headings.some((h) => re.test(h));
      expect(has(/what changed|why/), 'what changed / why').toBe(true);
      expect(has(/spec/), 'spec').toBe(true);
      expect(has(/acceptance criteria/), 'acceptance criteria').toBe(true);
      expect(has(/commands/), 'commands run').toBe(true);
      expect(has(/migration/), 'migrations').toBe(true);
      expect(has(/risk/), 'risks').toBe(true);
      expect(text).toMatch(/\|[^\n]*AC[^\n]*\|[^\n]*test[^\n]*\|/i);
      expect(text).toMatch(/human merges/i);
    });
  });

  it('AC-3: AGENTS.md Pull requests names CODEOWNERS and says no approving review is required', () => {
    const agents = read('AGENTS.md');
    const section = /^## Pull requests\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(agents)?.[1] ?? '';
    expect(section).toContain('.github/CODEOWNERS');
    expect(section).toMatch(/no approving review is required/i);
    expect(section).toMatch(/agent PRs request nobody/i);
    expect(section).not.toMatch(/hutchibw|waifupillowz|approved PR/i);
  });

  describe('agents tick the checklist', () => {
    const skill = (): string => read('.claude/skills/open-pr/SKILL.md');
    // Not specs.ts section(): it stops at a `#` comment inside a code block.
    const part = (heading: string): string =>
      skill()
        .split(/^## /m)
        .find((p) => p.startsWith(`${heading}\n`)) ?? '';
    const step3 = (): string => /^3\. [\s\S]*?(?=^4\. )/m.exec(part('Steps'))?.[0] ?? '';
    const sentences = (text: string): string[] => text.split(/(?<=\.)\s+|\n+/);

    const expectRule = (text: string): void => {
      expect(text, 'tick what was checked').toMatch(/\btick[^.]*\bchecked\b/i);
      expect(text, 'the rest stays empty').toMatch(/\bempty\b/i);
      expect(text, 'with a reason').toMatch(/\bempty\b[^.]*\breason\b/i);
    };

    it('AC-6: the template comment says the agent ticks what it has checked', () => {
      const text = read('.github/pull_request_template.md');
      const checklist = text.split(/^## /m).find((p) => p.startsWith('Reviewer checklist')) ?? '';
      const comment = /<!--([\s\S]*?)-->/.exec(checklist)?.[1] ?? '';
      expect(comment, 'comment').toMatch(/\bagent/i);
      expectRule(comment);
      expect(text).not.toMatch(/leave[^.]*\bunticked\b/i);
    });

    it('AC-6: open-pr step 3 ticks signed commits from GitHub and leaves migrations', () => {
      const step = step3();
      expectRule(step);
      const signed = step.split(/\n\s*\n/).find((p) => /commits are signed/i.test(p)) ?? '';
      expect(signed, '"Commits are signed" and GitHub\'s verified state').toMatch(/verified/i);
      expect(
        sentences(signed).some(
          (s) => /\bsign(ed|atures?)\b/i.test(s) && /\b(after|once)\b/i.test(s),
        ),
        'signatures are read first',
      ).toBe(true);
      expect(
        sentences(step).some(
          (s) =>
            /migration/i.test(s) &&
            (/\bonly\b[^.]*\bno migration\b/i.test(s) ||
              /\b(empty|unticked)\b[^.]*\b(has|with) a migration\b/i.test(s) ||
              /\b(has|with) a migration\b[^.]*\b(empty|unticked)\b/i.test(s)),
        ),
        'migration item stays empty when the PR has a migration',
      ).toBe(true);
    });

    it('AC-6: Fixing an open PR goes through the list again before marking it ready', () => {
      const fixing = part('Fixing an open PR');
      const again = fixing.search(/\b(checklist|the list) again\b/i);
      const ready = fixing.search(/mark the PR ready with/i);
      expect(again, 'goes through the list again').toBeGreaterThan(-1);
      expect(ready, 'marks the PR ready').toBeGreaterThan(again);
    });

    it('AC-6: open-pr Never forbids ticking an item the agent has not checked', () => {
      const rules = part('Never')
        .split('\n')
        .filter((l) => l.startsWith('- '));
      expect(
        rules.some((r) =>
          /never tick\b[^.]*\b(item|box)\b[^.]*\b(not|haven't|hasn't) (\w+ )?checked\b/i.test(r),
        ),
        'Never list',
      ).toBe(true);
    });
  });
});
