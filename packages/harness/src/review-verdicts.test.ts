/** Spec: docs/specs/review-verdicts.md (slice 1: AC-1 to AC-4; AC-5 is a live procedure). */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const SCRIPT = join(REPO_ROOT, 'packages/harness/src/bin/review-verdicts.ts');
const LIST = '.github/security-paths.txt';
const PATTERNS = '# sensitive\n\nscripts/**\n**/auth/**\nsecret/**\n';
const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');

/** Parent env without GIT_* variables, so the temp repos never point at the real one. */
function cleanEnv(): NodeJS.ProcessEnv {
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  return env;
}

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temp repo on branch `work`, whose base commit is `main` and `origin/main`. */
function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'review-verdicts-'));
  temps.push(dir);
  const git = (...args: string[]) => {
    const config = ['user.name=t', 'user.email=t@example.com', 'commit.gpgsign=false'];
    const res = spawnSync('git', [...config.flatMap((c) => ['-c', c]), ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: cleanEnv(),
    });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  };
  const commit = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    git('add', '-A');
    git('commit', '-q', '--no-verify', '--allow-empty', '-m', 'change');
  };
  git('init', '-q', '-b', 'main', '--object-format=sha256');
  commit({ 'scripts/tool.ts': 'export const tool = 1;\n', [LIST]: PATTERNS });
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('switch', '-q', '--no-track', '-c', 'work');
  return { dir, git, commit };
}
type Repo = ReturnType<typeof makeRepo>;

function run(dir: string, ...args: string[]) {
  expect(existsSync(SCRIPT), 'bin/review-verdicts.ts exists').toBe(true);
  const options = { cwd: dir, env: cleanEnv(), encoding: 'utf8' } as const;
  return spawnSync(process.execPath, [SCRIPT, ...args], options);
}

const required = (path: string) => `review-verdicts: security review required: ${path}\n`;
const NOT_NEEDED = 'review-verdicts: security review not needed\n';

/** Harness modules that the `bin/` scripts import, directly or through another module. */
function scriptModules(): string[] {
  const src = join(REPO_ROOT, 'packages/harness/src');
  const queue = readdirSync(join(src, 'bin')).map((name) => join(src, 'bin', name));
  const seen = new Set(queue);
  for (const file of queue) {
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(
      /(?:from\s+|import\s*\(?\s*)['"](\.[^'"]+)['"]/g,
    )) {
      const next = join(dirname(file), spec ?? '');
      if (!seen.has(next)) queue.push(next);
      seen.add(next);
    }
  }
  return queue.map((file) => relative(REPO_ROOT, file));
}

/** Expects each pattern to be found after the one before it. */
function inOrder(text: string, ...patterns: RegExp[]) {
  let rest = text;
  for (const pattern of patterns) {
    const found = pattern.exec(rest);
    expect(found, `${pattern} missing or out of order`).not.toBeNull();
    rest = rest.slice((found?.index ?? 0) + (found?.[0].length ?? 0));
  }
}

const part = (text: string, name: string) =>
  text.split(/^## /m).find((p) => p.startsWith(name)) ?? '';
const items = (text: string) => text.split(/^(?=\d+\. )/m);
const openPr = () => read('.claude/skills/open-pr/SKILL.md');
const step2 = () => items(part(openPr(), 'Steps')).find((s) => s.startsWith('2. ')) ?? '';

describe('review-verdicts', () => {
  it('AC-1: package.json has the review:verdicts script', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(scripts['review:verdicts']).toMatch(/packages\/harness\/src\/bin\/review-verdicts\.ts/);
  });

  it.each<[string, (repo: Repo) => void, string]>([
    ['a listed path', (r) => r.commit({ 'src/auth/in.ts': 'x\n' }), required('src/auth/in.ts')],
    [
      'a rename out of a listed path',
      (r) => {
        mkdirSync(join(r.dir, 'lib'));
        r.git('mv', 'scripts/tool.ts', 'lib/tool.ts');
        r.commit({});
      },
      required('scripts/tool.ts'),
    ],
    ['only other files', (r) => r.commit({ 'src/a.ts': 'x\n' }), NOT_NEEDED],
    [
      'only Markdown and tests',
      (r) =>
        r.commit({
          'scripts/README.md': 'x\n',
          'src/auth/in.test.ts': 'x\n',
          'src/auth/in.spec.ts': 'x\n',
        }),
      NOT_NEEDED,
    ],
  ])('AC-1: %s; exit 0', (_name, change, stdout) => {
    const repo = makeRepo();
    change(repo);
    // Once with the default base (origin/main), once with --base.
    for (const args of [[], ['--base', 'main']]) {
      const res = run(repo.dir, ...args);
      expect(res.stdout, res.stderr).toBe(stdout);
      expect(res.status).toBe(0);
    }
  });

  it.each<[string, string[]]>([
    ['the default base', []],
    ['a later commit of the branch as --base', ['--base', 'HEAD~1']],
  ])('AC-2: a pattern the branch removes still counts, with %s', (_name, args) => {
    const { dir, commit } = makeRepo();
    commit({ [LIST]: 'scripts/**\n' });
    commit({ 'secret/key.ts': 'x\n' });
    const res = run(dir, ...args);
    expect(res.stdout, res.stderr).toBe(required('secret/key.ts'));
    expect(res.status).toBe(0);
  });

  it.each<[string, (repo: Repo) => void, string[]]>([
    [
      'a missing list',
      (r) => {
        r.git('rm', '-q', LIST);
        r.commit({});
      },
      [],
    ],
    ['a list with only comments', (r) => r.commit({ [LIST]: '# nothing\n\n# here\n' }), []],
    ['an unknown base', (r) => r.commit({ 'src/a.ts': 'x\n' }), ['--base', 'no-such-ref']],
  ])('AC-2: %s gives one review-verdicts: line on stderr; exit 2', (_name, change, args) => {
    const repo = makeRepo();
    change(repo);
    const res = run(repo.dir, ...args);
    expect(res.stderr).toMatch(/^review-verdicts: [^\n]+\n$/);
    expect(res.stdout).toBe('');
    expect(res.status).toBe(2);
  });

  it.each<[string, boolean]>([
    ['.github/workflows/ci.yml', true],
    ['.github/workflows/x.test.yml', true],
    ['.claude/hooks/guard-merge.ts', true],
    ['packages/harness/src/pr-queue.ts', true],
    ['apps/api/src/watches/routes.ts', true],
    ['apps/api/src/auth/store.ts', true],
    ['packages/shared/src/unsubscribe-token.ts', true],
    ['apps/worker/src/fetch/url-guard.ts', true],
    ['apps/worker/src/extract/rules.ts', true],
    ['deploy/k8s/web.yaml', true],
    ['Dockerfile', true],
    ['docs/specs/README.md', false],
    ['packages/harness/src/specs.ts', false],
    ['packages/shared/src/keywords.ts', false],
    ['apps/worker/src/fetch/url-guard.test.ts', false],
  ])("AC-3: with the repo's own list, %s is sensitive: %s", async (path, sensitive) => {
    const { parsePatterns, sensitivePaths } = await import('./security-paths.ts');
    expect(sensitivePaths([path], parsePatterns(read(LIST)))).toEqual(sensitive ? [path] : []);
  });

  it('AC-3: every listed path without a wildcard exists', async () => {
    const { LIST: list, parsePatterns } = await import('./security-paths.ts');
    expect(list).toBe(LIST);
    const literal = parsePatterns(read(LIST)).filter((p: string) => !/[*?]/.test(p));
    expect(literal).not.toEqual([]);
    expect(literal.filter((p: string) => !existsSync(join(REPO_ROOT, p)))).toEqual([]);
  });

  it('AC-3: every harness module a bin/ script imports is sensitive, except two', async () => {
    const { parsePatterns, sensitivePaths } = await import('./security-paths.ts');
    const exempt = ['slice-size', 'specs'].map((name) => `packages/harness/src/${name}.ts`);
    const modules = scriptModules();
    // The walk goes past direct imports: merge-tree.ts is reached through another module.
    expect(modules).toContain('packages/harness/src/merge-tree.ts');
    const expected = modules.filter((path) => !exempt.includes(path));
    expect(sensitivePaths(modules, parsePatterns(read(LIST)))).toEqual(expected);
  });

  it('AC-4: open-pr step 2 reviews security after merging main and before the push', () => {
    inOrder(
      step2(),
      /git merge --no-edit origin\/main/,
      /pnpm review:verdicts/,
      /\/security-review/,
      /git push origin <branch>/,
    );
  });

  it('AC-4: open-pr "Fixing an open PR" reviews security after merging main and before the push', () => {
    inOrder(
      part(openPr(), 'Fixing an open PR'),
      /git merge --no-edit origin\/main/,
      /pnpm review:verdicts/,
      /\/security-review/,
      /\bpush\b/i,
    );
  });

  it('AC-4: open-pr stops on HIGH and MEDIUM findings and only the human accepts one', () => {
    expect(step2()).toMatch(/HIGH (or|and) MEDIUM finding[^.]*\bstops?\b/i);
    expect(step2()).toMatch(/only the human[^.]*\baccept/i);
  });

  it('AC-4: the PR template has a Security review: line', () => {
    expect(read('.github/pull_request_template.md')).toMatch(/^(- )?`?Security review:/m);
  });

  it('AC-4: reviewer has the rate-limit check', () => {
    const checks = items(part(read('.claude/agents/reviewer.md'), 'What to look for'));
    const rule = checks.filter((item) => /rate.limit/i.test(item)).join('\n');
    for (const word of [/blocking/i, /public/i, /e-?mail/i, /sign(s someone)?[ -]in/i, /IPv6/]) {
      expect(rule).toMatch(word);
    }
  });

  it('AC-4: AGENTS.md names the command', () => {
    expect(read('AGENTS.md')).toMatch(/pnpm review:verdicts/);
  });
});
