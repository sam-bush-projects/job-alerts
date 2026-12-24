/** Spec: docs/specs/merge-main-before-push.md (AC-4; AC-1 to AC-3 are in review-gate.test.ts). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const flat = (text: string) => text.replace(/\s+/g, ' ');

/** A `##` section. Not `section()` from specs.ts: that stops at a `#` comment in a code block. */
const part = (text: string, name: string) =>
  text.split(/^## /m).find((p) => p.startsWith(`${name}\n`)) ?? '';

/** Expects each pattern to be found after the one before it. */
function inOrder(text: string, ...patterns: RegExp[]) {
  let rest = text;
  for (const pattern of patterns) {
    const found = pattern.exec(rest);
    expect(found, `${pattern} missing or out of order`).not.toBeNull();
    rest = rest.slice((found?.index ?? 0) + (found?.[0].length ?? 0));
  }
}

const FETCH = /git fetch origin main/;
const MERGE = /git merge --no-edit origin\/main/;

describe('merge-main-before-push', () => {
  it('AC-4: open-pr merges main before every push, and AGENTS.md says the gate requires it', () => {
    const skill = read('.claude/skills/open-pr/SKILL.md');
    const step2 = flat(
      part(skill, 'Steps')
        .split(/^(?=\d+\. )/m)
        .find((item) => item.startsWith('2. ')) ?? '',
    );
    inOrder(step2, /git commit --author/, FETCH, MERGE, /git push origin <branch>/);
    expect(step2).toContain('git merge --abort');
    expect(step2).toContain('packages/db/migrations');
    expect(step2).toMatch(/git merge --no-edit <(parent|previous)[^>]*>/);

    inOrder(flat(part(skill, 'Fixing an open PR')), /commit/i, FETCH, MERGE, /\bpush\b/i);

    const stops = part(skill, 'Stop and report if').split('\n');
    expect(stops.filter((l) => /^- /.test(l) && /merge/i.test(l) && /resolv/i.test(l))).not.toEqual(
      [],
    );

    const gateLine = read('AGENTS.md')
      .split('\n')
      .find((l) => l.startsWith('- `review-gate.ts`'));
    expect(gateLine).toMatch(/behind (the )?local `origin\/main`/);
  });
});
