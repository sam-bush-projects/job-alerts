// docs/specs/conflict-autofix.md, slice 4: the spec index is in slug order and not padded, so two
// branches that add rows rarely conflict.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT as root } from './agents.ts';
import { env, makeRepo, removeTemps, temp } from './conflict-autofix-fixture.ts';
import { checkSpecIndex } from './spec-index.ts';
import { section } from './specs.ts';

const read = (path: string) => readFileSync(join(root, path), 'utf8');

const row = (slug: string, status = 'implemented') =>
  `| [\`${slug}\`](${slug}.md) | MVP | web | ${status} |`;
const HEADER = '| Spec | Phase | Packages | Status |';
const [alpha, delta, golf, kilo] = [row('alpha'), row('delta'), row('golf'), row('kilo')];
const index = (rows: string[], header = HEADER, comment = '<!-- prettier-ignore -->') =>
  ['# Specs', '', '## Index', '', 'MVP specs, in slug order.', '', comment, header]
    .concat('| --- | --- | --- | --- |', rows, '')
    .join('\n');

afterEach(removeTemps);

describe('conflict-autofix', () => {
  it('AC-11: the real spec index passes', () => {
    expect(checkSpecIndex(read('docs/specs/README.md'))).toEqual([]);
  });

  it.each([
    ['two rows swapped', index([alpha, golf, delta, kilo]), [/order|sort/i, /delta|golf/]],
    [
      'a padded row',
      index([alpha, delta.replace('| MVP |', '| MVP         |'), golf, kilo]),
      [/pad|space/i, /delta/],
    ],
    ['no prettier-ignore line', index([alpha, delta, golf, kilo], HEADER, ''), [/prettier-ignore/]],
    [
      'a padded header',
      index([alpha, delta, golf, kilo], HEADER.replace('Spec |', 'Spec          |')),
      [/pad|space/i],
    ],
    [
      'two rows for one spec',
      index([alpha, delta, row('delta', 'draft'), golf, kilo]),
      [/duplicate|twice|more than one|two rows|already/i, /delta/],
    ],
  ])('AC-11: a copy with %s fails and names the problem', (_name, copy, patterns) => {
    expect(checkSpecIndex(index([alpha, delta, golf, kilo]))).toEqual([]);
    const problems = checkSpecIndex(copy);
    expect(problems).toHaveLength(1);
    for (const pattern of patterns) expect(problems[0]).toMatch(pattern);
  });

  it('AC-12: rows added apart from each other merge without a conflict', () => {
    const dir = temp();
    const file = join(dir, 'README.md');
    const git = makeRepo(dir, (git, commit) => {
      commit('README.md', index([alpha, delta, golf, kilo]));
      // Each new row is wider than the others, so a re-padding Prettier would touch every row.
      const branch = (name: string, rows: string[]) => {
        git('switch', '-q', '-c', name, 'main');
        writeFileSync(file, index(rows));
        execFileSync(
          join(root, 'node_modules/.bin/prettier'),
          ['--config', join(root, '.prettierrc.json'), '--write', 'README.md'],
          { cwd: dir, env },
        );
        commit('README.md', readFileSync(file, 'utf8'));
        expect(checkSpecIndex(readFileSync(file, 'utf8'))).toEqual([]);
        git('switch', '-q', 'main');
      };
      const long = 'approved (slice 1 of 4 done)';
      branch('bravo', [alpha, row('bravo-with-a-long-name', long), delta, golf, kilo]);
      branch('hotel', [alpha, delta, golf, row('hotel-with-a-long-name', long), kilo]);
      branch('charlie', [alpha, row('charlie', long), delta, golf, kilo]);
    });
    expect(() => git('merge-tree', '--write-tree', 'bravo', 'hotel')).not.toThrow();
    // Control: two rows in the same gap still conflict, so the merge above proves something.
    expect(() => git('merge-tree', '--write-tree', 'bravo', 'charlie')).toThrow(/merge-tree/);
  });

  it('AC-12: the README Workflow and write-spec say "in slug order"', () => {
    const step = (text: string, n: number) =>
      text.split('\n').find((line) => line.startsWith(`${n}. `));
    expect(step(section(read('docs/specs/README.md'), 'Workflow'), 1)).toContain('in slug order');
    expect(
      step(read('.claude/skills/write-spec/SKILL.md').split('## Checklist')[1] ?? '', 11),
    ).toContain('in slug order');
  });
});
