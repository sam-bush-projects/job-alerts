/**
 * Spec: docs/specs/commit-conventions.md (slice 1: AC-1 to AC-5; AC-6 is in
 * pr-title-workflow.test.ts).
 *
 * `packages/harness/src/commit-subject.ts` holds the rule. `packages/harness/src/bin/commit-subject.ts`
 * (`--file <path>` or `--title <text>`) exits 0 for a good subject, 1 for a bad one and 2 for wrong
 * arguments or an unreadable file. `.husky/commit-msg` runs it on every commit message.
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { parsePatterns } from './security-paths.ts';
import { section } from './specs.ts';

const MODULE = 'packages/harness/src/commit-subject.ts';
const BIN = 'packages/harness/src/bin/commit-subject.ts';
const HOOK = join(REPO_ROOT, '.husky/commit-msg');

const TYPES = [
  'feat',
  'fix',
  'docs',
  'chore',
  'refactor',
  'test',
  'ci',
  'build',
  'perf',
  'style',
  'revert',
];

/** Imported per test, so each one fails on its own while the module is missing. */
async function check(subject: string, kind: 'commit' | 'title') {
  const { checkSubject } = await import('./commit-subject.ts');
  return checkSubject(subject, kind);
}

async function reasonFor(subject: string, kind: 'commit' | 'title'): Promise<string> {
  const result = await check(subject, kind);
  if (result.ok) throw new Error(`expected a failure for ${JSON.stringify(subject)}`);
  return result.reason;
}

/** A good subject of exactly `length` characters. */
const ofLength = (length: number) => 'feat: '.padEnd(length, 'x');

/**
 * Parent env without GIT_* and GitHub event variables, so the temp repos never point at the real one. The Node that
 * runs the tests comes first on PATH, for the hook.
 */
function cleanEnv(): NodeJS.ProcessEnv {
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  for (const key of ['GITHUB_EVENT_NAME', 'GITHUB_EVENT_PATH', 'GITHUB_OUTPUT']) delete env[key];
  env.PATH = `${dirname(process.execPath)}${delimiter}${env.PATH ?? ''}`;
  return env;
}

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'commit-subject-'));
  temps.push(dir);
  return dir;
}

const run = (...args: string[]) =>
  spawnSync(process.execPath, [join(REPO_ROOT, BIN), ...args], {
    cwd: tempDir(),
    encoding: 'utf8',
    env: cleanEnv(),
  });

/** Runs the script with `--file` on a message file that holds `message`. */
function runFile(message: string) {
  const file = join(tempDir(), 'COMMIT_EDITMSG');
  writeFileSync(file, message);
  return run('--file', file);
}

/** The one stderr line of a rejected subject. */
const rejection = (subject: string) =>
  new RegExp(`^commit-subject: [^\\n]+: "${subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\n$`);

describe('commit-conventions', () => {
  it.each([
    'feat: add x',
    'fix(harness): y',
    'feat!: drop z',
    'docs(specs): w (slug 1/2)',
    'fix(api-v2)!: y',
    "Merge branch 'main' into x",
    'Revert "feat: x"',
    'Reapply "feat: x"',
    'fixup! feat: x',
    'squash! feat: x',
    'amend! feat: x',
    ...TYPES.map((type) => `${type}: x`),
  ])('AC-1: the commit subject %j passes', async (subject) => {
    expect(await check(subject, 'commit')).toEqual({ ok: true });
  });

  it('AC-1: a commit subject of exactly 72 characters passes, counted by character', async () => {
    expect(ofLength(72)).toHaveLength(72);
    expect(await check(ofLength(72), 'commit')).toEqual({ ok: true });
    // 72 characters, 73 UTF-16 code units.
    expect(await check(`${ofLength(71)}\u{1F600}`, 'commit')).toEqual({ ok: true });
  });

  it.each(['Merge ', 'Revert "', 'Reapply "', 'fixup! ', 'squash! ', 'amend! '])(
    'AC-1: a subject that git writes (%j) passes over 72 characters',
    async (prefix) => {
      expect(await check(prefix.padEnd(120, 'x'), 'commit')).toEqual({ ok: true });
    },
  );

  it.each([
    ['Add the spec', /^no type/],
    ['feat:no space', /one space/],
    ['feat: ', /summary is empty/],
    ['feature: x', /unknown type/],
    ['feat(Harness): x', /scope may hold/],
    [ofLength(73), /\b72\b/],
  ])('AC-2: the commit subject %j fails and the reason names the part', async (subject, part) => {
    expect(await reasonFor(subject, 'commit')).toMatch(part);
  });

  it('AC-2: the reason for an unknown type lists every allowed type', async () => {
    const reason = await reasonFor('feature: x', 'commit');
    for (const type of TYPES) expect(reason).toMatch(new RegExp(`\\b${type}\\b`));
  });

  it.each(['Merge my changes', 'fixup! feat: x'])(
    'AC-2: the PR title %j fails, because git exemptions are for commits only',
    async (title) => {
      expect(await check(title, 'title')).toMatchObject({ ok: false });
    },
  );

  it('AC-2: a PR title of 100 characters passes and one of 101 fails', async () => {
    expect(ofLength(101)).toHaveLength(101);
    expect(await check(ofLength(100), 'title')).toEqual({ ok: true });
    expect(await reasonFor(ofLength(101), 'title')).toMatch(/\b100\b/);
  });

  it('AC-3: --file skips blank and # lines and passes a good first real line with no output', () => {
    const res = runFile('\n# a comment\n\n   \n# more\nfeat: add x\n\nAdd a body line\n');
    expect(res.stderr).toBe('');
    expect(res.stdout).toBe('');
    expect(res.status).toBe(0);
  });

  it('AC-3: --file fails a bad first real line with one commit-subject: line on stderr', () => {
    const res = runFile('\n# feat: a comment\n\nAdd x\n\nfeat: in the body\n');
    expect(res.stderr).toMatch(rejection('Add x'));
    expect(res.stdout).toBe('');
    expect(res.status).toBe(1);
  });

  it.each(['', '\n\n', '# only a comment\n\n# another\n'])(
    'AC-3: a message with no subject (%j) exits 1',
    (message) => {
      const res = runFile(message);
      expect(res.stderr).toMatch(/^commit-subject: [^\n]*\n$/);
      expect(res.status).toBe(1);
    },
  );

  it.each([
    ['no argument', () => []],
    ['an unknown option', () => ['--body', 'feat: x']],
    ['--file with no value', () => ['--file']],
    ['--title with no value', () => ['--title']],
    ['a missing file', () => ['--file', join(tempDir(), 'no-such-file')]],
    ['a directory as --file', () => ['--file', tempDir()]],
  ])('AC-3: %s exits 2 with a commit-subject: usage line', (_name, args) => {
    const res = run(...args());
    expect(res.stderr).toMatch(/^commit-subject: [^\n]*usage[^\n]*\n$/i);
    expect(res.stdout).toBe('');
    expect(res.status).toBe(2);
  });

  it('AC-3: --title passes a good title with no output, up to 100 characters', () => {
    for (const title of ['feat(harness): check PR titles', ofLength(100)]) {
      const res = run('--title', title);
      expect(res.stderr).toBe('');
      expect(res.stdout).toBe('');
      expect(res.status).toBe(0);
    }
  });

  it('AC-3: --title fails a bad title with one commit-subject: line on stderr', () => {
    const res = run('--title', 'Merge my changes');
    expect(res.stderr).toMatch(rejection('Merge my changes'));
    expect(res.stdout).toBe('');
    expect(res.status).toBe(1);
  });

  it('AC-4: the commit-msg hook stops `git commit -m "Add x"` and lets `feat: add x` through', () => {
    expect(existsSync(HOOK), '.husky/commit-msg exists').toBe(true);

    const dir = tempDir();
    const env = cleanEnv();
    const git = (...args: string[]) =>
      spawnSync(
        'git',
        [
          '-c',
          'user.name=t',
          '-c',
          'user.email=t@example.com',
          '-c',
          'commit.gpgsign=false',
          '-c',
          `core.hooksPath=${join(dir, 'hooks')}`,
          ...args,
        ],
        { cwd: dir, encoding: 'utf8', env },
      );
    const commits = () => git('rev-list', '--all', '--count').stdout.trim();

    expect(git('init', '-q', '-b', 'main', '--object-format=sha256').status).toBe(0);
    for (const path of [MODULE, BIN]) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      copyFileSync(join(REPO_ROOT, path), join(dir, path));
    }
    writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n');
    // As husky runs it: `sh -e`, from the top of the work tree. `.husky/_` is generated.
    mkdirSync(join(dir, 'hooks'));
    const wrapper = join(dir, 'hooks/commit-msg');
    writeFileSync(wrapper, `#!/bin/sh\nexec sh -e '${HOOK}' "$@"\n`);
    chmodSync(wrapper, 0o755);

    const bad = git('commit', '--allow-empty', '-m', 'Add x');
    expect(bad.stderr).toMatch(/^commit-subject: [^\n]+: "Add x"$/m);
    expect(bad.status).not.toBe(0);
    expect(commits()).toBe('0');

    const good = git('commit', '--allow-empty', '-m', 'feat: add x');
    expect(good.stderr).toBe('');
    expect(good.status).toBe(0);
    expect(commits()).toBe('1');
  });

  const FORMAT = '<type>(<scope>): <summary>';
  const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');

  it('AC-5: one line in AGENTS.md Conventions shows the format and names the module', () => {
    const lines = section(read('AGENTS.md'), 'Conventions').split('\n');
    const both = lines.filter((line) => line.includes(FORMAT) && line.includes(MODULE));
    expect(both).toHaveLength(1);
  });

  it.each([2, 3])('AC-5: open-pr step %i shows the format', (n) => {
    const steps = section(read('.claude/skills/open-pr/SKILL.md'), 'Steps');
    const step = steps.split(/^(?=\d+\. )/m).find((part) => part.startsWith(`${n}. `));
    expect(step, `step ${n}`).toBeDefined();
    expect(step).toContain(FORMAT);
  });

  it('AC-5: the security paths list the module', () => {
    expect(parsePatterns(read('.github/security-paths.txt'))).toContain(MODULE);
  });
});
