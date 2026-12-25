/** Spec: docs/specs/cross-pr-conflicts.md (AC-3; AC-1 and AC-2 are in pr-conflicts.test.ts). */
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

const MERGE = /git merge --no-edit origin\/main/;
const CHECK = /pnpm pr:conflicts/;

describe('cross-pr-conflicts', () => {
  it('AC-3: open-pr runs pr:conflicts before each push, and package.json and AGENTS.md have it', () => {
    const skill = read('.claude/skills/open-pr/SKILL.md');
    const step2 =
      part(skill, 'Steps')
        .split(/^(?=\d+\. )/m)
        .find((item) => item.startsWith('2. ')) ?? '';
    inOrder(
      flat(step2),
      MERGE,
      /gh api 'repos\/\{owner\}\/\{repo\}\/pulls\?state=open&base=main&per_page=100' --jq '\.\[\]\.number'/,
      /git fetch origin \+refs\/pull\/<n>\/head:refs\/remotes\/origin\/pr\/<n> \.\.\./,
      /pnpm pr:conflicts origin\/pr\/<n> \.\.\./,
      /git push origin <branch>/,
    );
    const line = (pattern: RegExp) => step2.split('\n').find((l) => pattern.test(l)) ?? '';
    const conflict = line(/\bexits? 1\b/i);
    expect(conflict).toMatch(/push anyway|does not stop the push/i);
    expect(conflict).toMatch(/Risks/);
    const failed = line(/\bexits? 2\b/i);
    for (const word of [/\bgh\b/, /git fetch/, /\bpush\b/i, /Risks/, /skipped check/i]) {
      expect(failed).toMatch(word);
    }

    const fixing = flat(part(skill, 'Fixing an open PR'));
    inOrder(fixing, MERGE, CHECK, /\bpush\b/i, /CI runs on drafts/);

    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(scripts['pr:conflicts']).toMatch(/packages\/harness\/src\/bin\/pr-conflicts\.ts/);
    expect(part(read('AGENTS.md'), 'Commands')).toMatch(/^pnpm pr:conflicts\b/m);
  });
});
