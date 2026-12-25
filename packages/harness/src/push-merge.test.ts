/** Spec: docs/specs/conflict-autofix.md (AC-4, AC-5). Real git, a bare SHA-256 origin, a stub gh. */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { env, makeRepo, REPO, removeTemps, temp } from './conflict-autofix-fixture.ts';

const SCRIPT = join(REPO_ROOT, '.github/scripts/push-merge.sh');
const STUB = join(REPO_ROOT, 'packages/harness/test-fixtures/conflict-autofix/gh.js');
const BRANCH = 'claude/pr-1';
const CI = '.github/workflows/ci.yml';
afterEach(removeTemps);

type Gone = 'edit' | 'delete' | 'rename' | 'add' | 'other'; // a new moved.md, or one renamed from other.md
interface Setup {
  both?: string[]; // changed on both sides, so they conflict
  gone?: [Gone, Gone]; // what the PR, then main, does to gone.md
  splitCi?: boolean; // each side changes its own end of ci.yml, so it merges cleanly
  mainOnly?: string[]; // only main changes these (and always f.md), so they merge cleanly
}
// Only gone.md is this long, so git pairs no other file with it as a rename.
const LINES = '\nb\nc\nd\ne\nf\ng\nh';

/** A checkout of a PR with `git merge origin/main` in progress and conflicted. */
function merging({ both = ['index.md'], gone, splitCi, mainOnly = [] }: Setup = {}) {
  const [origin, dir, bin] = [temp(), temp(), temp()];
  const write = (name: string, text: string) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    const nul = name.endsWith('.bin') ? '\0' : '';
    const tail = name === 'gone.md' || name === 'moved.md' ? LINES : '';
    writeFileSync(join(dir, name), `${nul}${text}${tail}\n`);
  };
  const git = makeRepo(dir, (git) => {
    const commit = (names: string[], text: string) => {
      names.forEach((name) => write(name, text));
      git('add', '-A');
      git('commit', '-q', '--no-verify', '-m', text);
    };
    const change = (side: string, how?: Gone) => {
      if (how === 'delete') git('rm', '-q', 'gone.md');
      if (how === 'rename') {
        git('mv', 'gone.md', 'moved.md');
        write('moved.md', `by ${side}`); // clashes with the other side's change
      }
      if (how === 'edit') write('gone.md', 'edited');
      if (how === 'other') git('mv', 'other.md', 'moved.md');
      if (how === 'add') write('moved.md', `added by ${side}`);
    };
    const ci = (top: string, end: string) => splitCi && write(CI, `${top}${LINES}\n${end}`);
    ci('a', 'z');
    write('other.md', '1\n2\n3\n4\n5\n6');
    commit([...both, ...mainOnly, 'gone.md', 'keep.md'], 'base');
    git('switch', '-q', '-c', BRANCH);
    change('pr', gone?.[0]);
    ci('pr', 'z');
    commit([...both, 'pr.md'], 'pr');
    git('switch', '-q', 'main');
    change('main', gone?.[1]);
    ci('a', 'main');
    commit([...both, ...mainOnly], 'main');
  });
  const sha = (...args: string[]) => git(...args).trim();
  git('init', '-q', '--bare', '--object-format=sha256', origin);
  const hook = (name: string, text: string) =>
    writeFileSync(join(origin, 'hooks', name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  git('remote', 'add', 'origin', origin);
  git('push', '-q', 'origin', 'main', BRANCH);
  git('switch', '-q', BRANCH);
  hook('post-receive', `cat >> "${bin}/pushed"`);
  expect(() => git('merge', '--no-commit', '--no-ff', 'origin/main')).toThrow();

  writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec "${process.execPath}" "${STUB}" "$@"\n`, {
    mode: 0o755,
  });
  // A copy, as in the workflow, so what it writes next to itself stays here.
  const copy = join(bin, 'push-merge.sh');
  const lines = (file: string) => readFileSync(join(bin, file), 'utf8').trim().split('\n');
  return {
    git,
    sha,
    origin,
    write,
    hook,
    reason: () => readFileSync(`${copy}.reason`, 'utf8'),
    resolve: () => {
      const unmerged = sha('diff', '--name-only', '--diff-filter=U').split('\n');
      const left = ['gone.md', 'moved.md'].filter(
        (name) => unmerged.includes(name) && existsSync(join(dir, name)),
      );
      [...both, ...left].forEach((name) => write(name, 'resolved'));
      git('add', '-A');
    },
    tip: () => sha('-C', origin, 'rev-parse', `refs/heads/${BRANCH}`),
    temporary: () => sha('-C', origin, 'for-each-ref', 'refs/conflict-autofix'),
    pushed: () => lines('pushed'),
    requests: () => (existsSync(join(bin, 'gh.log')) ? lines('gh.log') : []),
    push: (extra: Record<string, string> = {}, from = '.') => {
      expect(existsSync(SCRIPT), '.github/scripts/push-merge.sh is missing').toBe(true);
      copyFileSync(SCRIPT, copy);
      rmSync(join(bin, 'pushed'), { force: true });
      return spawnSync('bash', [copy], {
        cwd: join(dir, from),
        encoding: 'utf8',
        env: {
          ...env,
          PATH: `${bin}${delimiter}${env.PATH}`,
          BRANCH,
          GITHUB_REPOSITORY: REPO,
          GH_TOKEN: 'stub',
          STUB_ORIGIN: origin,
          STUB_LOG: join(bin, 'gh.log'),
          ...extra,
        },
      });
    },
  };
}
type Merge = ReturnType<typeof merging>;

const resolved = (m: Merge) => m.resolve();
const staged = (name: string, text: string) => (m: Merge) => {
  m.resolve();
  m.write(name, text);
  m.git('add', name);
};
const unstaged = (m: Merge) => {
  m.resolve();
  m.write('index.md', 'later');
};
const marked = staged('index.md', '<<<<<<< HEAD\na\n=======\nb\n>>>>>>> main');
const moved = (m: Merge) => {
  const next = m.sha('commit-tree', '-p', 'HEAD', '-m', 'moved', 'HEAD^{tree}');
  m.git('push', '-q', 'origin', `${next}:${BRANCH}`);
  m.resolve();
};
const noUpload = (m: Merge) => {
  m.resolve();
  m.hook('pre-receive', 'exit 1');
};

interface Refusal {
  name: string;
  reason: RegExp;
  prepare?: (m: Merge) => void;
  setup?: Setup;
  env?: Record<string, string>;
  github?: boolean; // GitHub refused, which `.reason` marks
}
const file = (name: string, reason: RegExp): Refusal => ({
  name,
  reason,
  setup: { both: [name] },
});
const gone = (pr: Gone, main: Gone, setup: Setup = {}): Refusal => ({
  name: `a file with ${pr} in the PR and ${main} in main`,
  reason: /(gone|moved)\.md.*(deleted|renamed)/,
  setup: { ...setup, gone: [pr, main] },
});
const github = (name: string, reason: RegExp, over: Partial<Refusal>): Refusal => ({
  ...{ name, reason, github: true },
  ...over,
});
/** Git pairs the rename, so moved.md is an add/add conflict: stages 2 and 3 only. */
const renameAdd = (pr: Gone, main: Gone): Refusal => ({
  ...gone(pr, main, { both: [] }),
  reason: /moved\.md.*deleted or renamed on one side/,
  prepare: (m) => {
    const renamer = pr === 'rename' ? 'MERGE_HEAD...HEAD' : 'HEAD...MERGE_HEAD';
    expect(m.sha('diff', '--name-status', '-M', renamer)).toMatch(/^R\d+\tgone\.md\tmoved\.md$/m);
    expect(m.sha('ls-files', '-u').match(/ [123]\t\S+/g)).toEqual([' 2\tmoved.md', ' 3\tmoved.md']);
    expect(m.sha('ls-files', 'gone.md')).toBe('');
    m.resolve();
  },
});
const REFUSED: Refusal[] = [
  { name: 'an unmerged file', reason: /index\.md.*unmerged/, prepare: () => {} },
  { name: 'an unstaged edit', reason: /index\.md.*unstaged/, prepare: unstaged },
  { name: 'a leftover conflict marker', reason: /marker.*index\.md/, prepare: marked },
  {
    name: 'a changed untouched file',
    reason: /keep\.md.*conflict/,
    prepare: staged('keep.md', 'x'),
  },
  {
    name: 'a changed cleanly merged file',
    reason: /f\.md.*conflict/,
    prepare: staged('f.md', 'x'),
  },
  file('packages/db/migrations/0001_x.sql', /packages\/db\/migrations/),
  file('pnpm-lock.yaml', /pnpm-lock\.yaml/),
  file('img.bin', /img\.bin.*binary/),
  { ...file(CI, /ci\.yml.*workflow/), name: 'a workflow changed on both sides' },
  {
    ...file(CI, /ci\.yml.*workflow/),
    name: "a workflow resolved to the PR's version",
    prepare: staged(CI, 'pr'),
  },
  {
    ...file(CI, /ci\.yml.*workflow/),
    name: "a workflow resolved to main's version",
    prepare: staged(CI, 'main'),
  },
  {
    name: 'a workflow changed on both sides that merges cleanly',
    reason: /ci\.yml.*workflow/,
    setup: { splitCi: true },
  },
  gone('edit', 'delete'),
  gone('delete', 'edit'),
  gone('rename', 'delete'),
  gone('delete', 'rename'),
  gone('rename', 'edit', { both: [] }),
  gone('edit', 'rename', { both: [] }),
  renameAdd('rename', 'add'),
  renameAdd('add', 'rename'),
  renameAdd('rename', 'other'),
  github('an upload git refuses', /upload/, { prepare: noUpload }),
  github('a refused commit', /commit.*422/, { env: { GITHUB_REPOSITORY: 'o/x' } }),
  github('an unverified commit', /verif|sign/, { env: { STUB_VERIFIED: 'false' } }),
  github('a refused update', /branch.*422/, { env: { STUB_PATCH: 'refuse' } }),
  github('a branch that moved meanwhile', /branch.*422/, { prepare: moved }),
];

describe('conflict-autofix', () => {
  it('AC-4: commits the staged tree on the PR head and main, moves the branch and drops the temporary ref', () => {
    const m = merging({ both: ['index.md', 'notes é 1.md'] });
    m.resolve();
    const tree = m.sha('write-tree');
    const parents = [m.sha('rev-parse', 'HEAD'), m.sha('rev-parse', 'origin/main')];
    const result = m.push();
    expect(result.status, result.stderr).toBe(0);
    const [post, patch, ...more] = m.requests().map((line) => JSON.parse(line));
    expect(more).toEqual([]);
    const { message, ...sent } = post.body; // So no author or committer.
    expect(message).toBeTruthy();
    expect(sent).toEqual({ tree, parents });
    expect(patch.url).toBe(`repos/${REPO}/git/refs/heads/${BRANCH}`);
    expect(patch.body).toEqual({ sha: m.tip(), force: false });
    expect(m.sha('-C', m.origin, 'log', '-1', '--format=%T %P', m.tip())).toBe(
      [tree, ...parents].join(' '),
    );
    // Uploaded outside refs/heads, so no workflow starts, then deleted.
    for (const line of m.pushed()) expect(line).toMatch(/ refs\/conflict-autofix\/[0-9a-f]{64}$/);
    expect(m.temporary()).toBe('');
  });

  it('AC-4: pushes a workflow file that only main changed', () => {
    const m = merging({ mainOnly: [CI] });
    m.resolve();
    const before = m.tip();
    expect([m.push().status, m.tip() === before]).toEqual([0, false]);
  });

  it('AC-4: works when it is run from a subdirectory', () => {
    const m = merging({ mainOnly: ['docs/a.md'] });
    m.resolve();
    const result = m.push({}, 'docs');
    expect(result.status, result.stderr).toBe(0);
  });

  it.each<[string, [Gone, Gone]]>([
    ['both sides add', ['add', 'add']],
    ['both sides rename to and edit differently', ['rename', 'rename']],
  ])('AC-5: accepts a file that %s', (_, gone) => {
    const m = merging({ both: [], gone });
    m.resolve();
    const before = m.tip();
    const result = m.push();
    expect(result.status, result.stderr).toBe(0);
    expect(m.tip()).not.toBe(before);
  });

  it.each([true, false])(
    'AC-4: still succeeds, and says so, when the temporary ref stays (step summary: %s)',
    (withSummary) => {
      const m = merging();
      m.resolve();
      // Rejects only the deletion: the new object ID is all zeros.
      m.hook(
        'update',
        'case "$1" in refs/conflict-autofix/*) [ -n "$(echo "$3" | tr -d 0)" ];; esac',
      );
      const summary = join(temp(), 'summary');
      writeFileSync(summary, 'before\n');
      const result = m.push(withSummary ? { GITHUB_STEP_SUMMARY: summary } : {});
      expect([result.status, result.stderr]).toEqual([0, '']);
      const ref = m.temporary().split('\t')[1];
      const line = `push-merge: could not delete ${ref}`;
      expect(ref).toMatch(/^refs\/conflict-autofix\/[0-9a-f]{64}$/);
      expect(result.stdout.split('\n').filter((text) => text.includes('delete'))).toEqual([line]);
      if (withSummary) expect(readFileSync(summary, 'utf8')).toBe(`before\n${line}\n`);
    },
  );

  it.each(REFUSED)(
    'AC-5: refuses $name, with one line, its .reason, and nothing moved or left behind',
    ({ reason, prepare = resolved, setup, env: extra, github = false }) => {
      const m = merging(setup);
      prepare(m);
      const before = m.tip();
      const result = m.push(extra);
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toMatch(/^push-merge: [^\n]+\n$/);
      expect(result.stderr).toMatch(reason);
      expect(m.tip()).toBe(before);
      expect(m.temporary()).toBe('');
      const line = result.stderr.slice('push-merge: '.length);
      expect(m.reason()).toBe(`${github ? 'GitHub: ' : ''}${line}`);
    },
  );
});
