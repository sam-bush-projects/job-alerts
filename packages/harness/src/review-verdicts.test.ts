/** Spec: docs/specs/review-verdicts.md (AC-5, AC-10 and AC-13 are live procedures; AC-14 is in pr-queue). */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from './agents.ts';

const SCRIPT = join(REPO_ROOT, 'packages/harness/src/bin/review-verdicts.ts');
const LIST = '.github/security-paths.txt';
const PATTERNS = '# sensitive\n\nscripts/**\n**/auth/**\nsecret/**\n';
const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');

/** Parent env without GIT_* variables, so the temp repos never point at the real one. */
function cleanEnv(): NodeJS.ProcessEnv {
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env))
    if (key.startsWith('GIT_') || key === 'PR_BODY') delete env[key];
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

function runWith(body: string | undefined, dir: string, ...args: string[]) {
  expect(existsSync(SCRIPT), 'bin/review-verdicts.ts exists').toBe(true);
  const options = {
    cwd: dir,
    env: { ...cleanEnv(), ...(body !== undefined && { PR_BODY: body }) },
    encoding: 'utf8',
  } as const;
  return spawnSync(process.execPath, [SCRIPT, ...args], options);
}
const run = (dir: string, ...args: string[]) => runWith(undefined, dir, ...args);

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

type Step = {
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
  'continue-on-error'?: boolean;
};

const REVIEWER = '- Reviewer (in session): ';
const SECURITY = '- Security review: ';
const section = (...lines: string[]) =>
  ['## Commands run', '', '- `pnpm check` → passed', ...lines, '', '## Risks', '', 'None.'].join(
    '\n',
  );
const body = (reviewer = 'pass, round 1 of 2', security = 'not needed') =>
  section(REVIEWER + reviewer, SECURITY + security);
const both = [REVIEWER + 'pass', SECURITY + 'pass'];
const BLOCKED = `${REVIEWER}blocked MARKER`;
const REV = /reviewer/i;
const SEC = /security review/i;

/** `--check` on a branch that changes `files`. */
function check(text: string, files = ['src/a.ts']) {
  const { dir, commit } = makeRepo();
  commit(Object.fromEntries(files.map((file) => [file, 'x\n'])));
  const res = runWith(text, dir, '--check');
  return { ...res, problems: res.stdout.split('\n').filter(Boolean) };
}

/** Exit 1, with one `review-verdicts:` line on stdout for each expected problem. */
function expectProblems(res: ReturnType<typeof check>, ...expected: RegExp[]) {
  expect(res.status, res.stdout + res.stderr).toBe(1);
  expect(res.stderr).toBe('');
  expect(res.problems, res.stdout).toHaveLength(expected.length);
  for (const line of res.problems) expect(line).toMatch(/^review-verdicts: /);
  for (const name of expected) expect(res.stdout).toMatch(name);
  expect(res.stdout, 'no text from the description').not.toContain('MARKER');
}

describe('review-verdicts', () => {
  const docs = ['docs/a.md', 'docs/specs/b.md'];
  const notRun = body('not run: only docs changed');

  it.each<[string, string, string[]?]>([
    ['both lines pass', body()],
    ['text follows the verdicts', body('pass. More text', 'pass; more text')],
    ['the body has CRLF line ends', body().replaceAll('\n', '\r\n')],
    ['a comment repeats a line', `${body()}\n<!--\n${REVIEWER}blocked\n-->`],
    ['a code block repeats a line', section(...both, '```sh', '## x', `${SECURITY}blocked`, '```')],
    ['a ~~~ block repeats a line', section(...both, '~~~', `${SECURITY}blocked`, '~~~')],
    ['a line starts with inline code', section('```pnpm check``` ok', ...both)],
    ['a code block opens on a list item', section('- ```sh', '  pnpm check', '  ```', ...both)],
    ['inline code holds a comment start', section("- `grep '<!--' x` → ok", ...both)],
    ['a code block holds a comment start', section('```', '<!--', '```', ...both)],
    ['an unclosed code block ends with its list item', section('- ```', '  x', ...both)],
    [
      'a code block on a list item holds a line that starts with >',
      section('- ```', '  > job-alerts@ check', '  ```', ...both),
    ],
    ['a code block in a quote ends with the quote', section('> ```', '> x', ...both)],
    ['a verdict has an HTML tag', body('pass, round 1 of 2. Fixed <details> parsing')],
    ['a comment follows each verdict', section(...both.map((line) => `${line} <!-- <n> -->`))],
    [
      'a tab-indented code block on a list item repeats a line',
      section('-\t```', `\t${REVIEWER}blocked`, '\t```', ...both),
    ],
    [
      'a comment on a list item repeats a line',
      section('- <!--', `  ${REVIEWER}blocked`, '  -->', ...both),
    ],
    ['a --!> ends a comment before the verdicts', section('<!-- a --!>', ...both)],
    [
      "a tag's title is left open below the verdicts",
      section(...both, '', '<div title="', '', 'x'),
    ],
    ['a verdict has the word NAME or FINDING', body('pass, round 1 of 2. NAME is now FINDING_ID')],
    ['a verdict ends in the word FINDING', body('pass. Renamed NAME to FINDING')],
    ['another section has a verdict line', `${body()}\n${REVIEWER}blocked`],
    ['only docs Markdown changed and the review did not run', notRun, docs],
  ])('AC-6: exits 0 when %s', (_name, text, files) => {
    const res = check(text, files);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stderr).toBe('');
  });

  it.each<[string, string, RegExp[], string[]?]>([
    ['an empty description', '', [REV, SEC]],
    ['the unfilled template', read('.github/pull_request_template.md'), [REV, SEC]],
    ['no Reviewer line', section(`${SECURITY}pass`), [REV]],
    ['no Security line', section(`${REVIEWER}pass`), [SEC]],
    ['lines only in a comment', section('<!--', ...both, '-->'), [REV, SEC]],
    ['lines only in a code block', section('```', ...both, '```'), [REV, SEC]],
    ['lines only in a ~~~ block', section('~~~', ...both, '~~~'), [REV, SEC]],
    ['lines only in a nested code block', section('````', '```', ...both, '````'), [REV, SEC]],
    ['lines after an unclosed comment', section('<!--', ...both), [REV, SEC]],
    ['lines in a comment on a bullet', section('- <!--', ...both, '-->'), [REV, SEC]],
    ['lines in a comment in a list item', section('1. x', '   <!--', ...both), [REV, SEC]],
    [
      'lines in a comment in a quote',
      section('> <!--', ...both.map((line) => `> ${line}`)),
      [REV, SEC],
    ],
    ['lines after an unclosed quoted <!--', section('> <!--', ...both), [REV, SEC]],
    ['lines after a quoted <!-- in a list item', section('- > <!--', ...both), [REV, SEC]],
    ['lines after 2. <!-- that starts a list', section('x', '', '2. <!--', ...both), [REV, SEC]],
    ['lines after 2. <!-- in a list', section('1. x', '2. <!--', ...both), [REV, SEC]],
    ['lines after 2. <!-- under a rule', section('---', '2. <!--', ...both), [REV, SEC]],
    ['lines after 1. <!-- under a paragraph', section('x', '1. <!--', ...both), [REV, SEC]],
    ['lines after <!-- on a nested bullet', section('- x', '    - <!--', ...both), [REV, SEC]],
    ['lines after a bullet, four spaces, <!--', section('-    <!--', ...both), [REV, SEC]],
    [
      'lines in a code block after a blank line in <div>',
      section('<div>', '', '```', ...both),
      [REV, SEC],
    ],
    [
      'lines in a code block after <pre> ends',
      section('<pre>', '</pre>', '```', ...both),
      [REV, SEC],
    ],
    [
      'lines in a code block after <b> in a paragraph',
      section('', 'x', '<b>', '```', ...both),
      [REV, SEC],
    ],
    [
      'lines after an unclosed <!-- in <details>',
      section('<details>', '<!--', '', ...both),
      [REV, SEC],
    ],
    [
      'lines in a comment in <div align>',
      section('<div align="center">', '<!--', ...both, '-->', '</div>'),
      [REV, SEC],
    ],
    [
      'lines in a comment after an apostrophe in <details>',
      section('<details>', "<summary>Sam's</summary>", '<!--', ...both, '-->'),
      [REV, SEC],
    ],
    [
      'lines in a comment after a tag with odd quotes',
      section('<div a=b" c\'>', '<!--', ...both, '-->'),
      [REV, SEC],
    ],
    ['lines after a > in a comment in <div>', section('<div>', '<!-- >', ...both), [REV, SEC]],
    ['lines in a comment that starts with !>', section('<!--!>', ...both, '-->'), [REV, SEC]],
    [
      'lines after a --> that is text, as the comment outlived <details>',
      section('<details>', '<!--', '', 'x -->', '', ...both),
      [REV, SEC],
    ],
    [
      'lines after a tag and a --> that is text, as the comment outlived <details>',
      section('<details>', '<!--', '', '<b>x</b> y -->', '', ...both),
      [REV, SEC],
    ],
    [
      'lines after a --> that is text, as the comment outlived its bullet',
      section('- <!--', '', 'x --!>', '', ...both),
      [REV, SEC],
    ],
    [
      'lines after a --> in code, as the comment outlived <details>',
      section('<details>', '<!--', '', '```', '<b> -->', '```', ...both),
      [REV, SEC],
    ],
    [
      'lines in a comment after a title left open',
      section('<div title="', '', 'x', '', '<!--', ...both, '-->'),
      [REV, SEC],
    ],
    ['lines in <!X', section('<!X', '', ...both), [REV, SEC]],
    ['lines in a tag that stays open', section('<div', ...both), [REV, SEC]],
    ["lines after an empty bullet's <!--", section('-', '  <!--', ...both), [REV, SEC]],
    ["lines after a nine-digit mark's <!--", section('123456789. <!--', ...both), [REV, SEC]],
    [
      "the template's choices, uncommented",
      body('pass, or not run: <reason>', 'pass, not needed, or accepted by <name>: <finding>'),
      [REV, SEC],
    ],
    [
      'not needed with a placeholder left',
      body('pass', 'not needed, or accepted by <name>: <finding>'),
      [SEC],
    ],
    [
      "open-pr's choices, unfilled",
      body('"pass, round <n> of 2"', 'not needed, or accepted by NAME: FINDING'),
      [REV, SEC],
    ],
    ['lines outside Commands run', `## Risks\n\n${both.join('\n')}`, [REV, SEC]],
    ['blocked verdicts', body('blocked MARKER', 'blocked MARKER'), [REV, SEC]],
    ['passed and approve', body('passed', 'approve'), [REV, SEC]],
    ['an unfilled round', body('pass, round <n> of 2'), [REV]],
    [
      'template text after not needed',
      body('pass', 'not needed, or accepted by NAME: FINDING'),
      [SEC],
    ],
    ['not run with no reason', body('not run:'), [REV], docs],
    ['not run with the placeholder reason', body('not run: <reason>'), [REV], docs],
    ['not run with a reworded placeholder', body('not run: <why>'), [REV], docs],
    ['not run with a quoted placeholder', body('not run: `<why>`'), [REV], docs],
    ['not run with code changed', notRun, [REV], ['docs/a.md', 'src/a.ts']],
    ['not run with Markdown outside docs/', notRun, [REV], ['README.md']],
    ['not run with a non-Markdown file in docs/', notRun, [REV], ['docs/a.json']],
  ])('AC-6: exits 1 on %s', (_name, text, expected, files) => {
    expectProblems(check(text, files), ...expected);
  });

  const forms = '- |* |+ |1. |  - |> - |- **|- [x] '.split('|');

  it.each(forms)('AC-6: a second line for each review after "%s" counts too', (mark) => {
    const second = ['Reviewer (in session)', 'SECURITY REVIEW'].map(
      (name) => `${mark}${name}${mark.endsWith('**') ? '**' : ''}: MARKER`,
    );
    expectProblems(check(section(...both, ...second)), REV, SEC);
  });

  it.each<[string, string[]]>([
    ['with a space before the colon', ['- Security  review : MARKER']],
    ['with HTML tags', ['- <b>Security review</b>: MARKER']],
    ['with bold inside its name', ['- Secur**ity** review: MARKER']],
    ['with a tag inside its name', ['- Security re<b>view</b>: MARKER']],
    ['with an escaped colon', ['- Security review\\: MARKER']],
    ['after a < that starts no tag', ['- <Security review: 2 MARKER>']],
    ['with <?x?> inside its name', ['- Security <?x?>review: MARKER']],
    ['with CDATA inside its name', ['- Security <![CDATA[x]]>review: MARKER']],
    ['with <!X> inside its name', ['- Security <!X y>review: MARKER']],
    ['with an odd quote in a tag inside its name', ["- Security <b a=x'>review</b>: MARKER"]],
    ['after a --!> inside a line', ['x <!-- a --!> Security review: MARKER -->']],
    ['after an escaped <!--', ['x \\<!-- Security review: MARKER -->']],
    [
      "after a <!-- in a tag's title in text",
      ['x <b title="<!--">Security review: MARKER</b> -->'],
    ],
    [
      'after a backtick in text that only looks like a tag',
      ['x <b `y> <!-- Security review: MARKER -->`'],
    ],
    [
      'after a backtick in text that only looks like an end tag',
      ['x </b `> <!-- Security review: MARKER -->`'],
    ],
    ["after a backtick in a tag's value", ['x <b "`"> <!-- Security review: MARKER -->`']],
    ['after a backtick in <? ?>', ['x <?`> <!-- Security review: MARKER --> `']],
    ['after a backtick in a lower-case <!x >', ['x <!x `y> <!-- Security review: MARKER --> `']],
    ['after a <!-- in <? ?>', ['x <? <!-- ?> Security review: MARKER -->']],
    ['after a <!-- in <!X >', ['x <!X <!-- > Security review: MARKER -->']],
    ['after a <!-- in CDATA', ['x <![CDATA[ <!-- ]]> Security review: MARKER -->']],
    ['in a comment that ends in --->', ['x <!-- Security review: MARKER --->']],
    ['after a backtick in a comment', ['x <!-- it`s --> `<!--` Security review: MARKER and `-->`']],
    [
      'after a comment that holds the start of a tag',
      ['x <!-- <b a=" --> ` "> <!-- Security review: MARKER -->`'],
    ],
    [
      'after a link that holds a backtick',
      ['x <https://a.b/`c> `<!-- Security review: MARKER -->`'],
    ],
    [
      'after an email link that holds a backtick',
      ['x <a`b@c.de> `<!-- Security review: MARKER -->`'],
    ],
    ['after an escaped backtick', ['x \\``<!-- Security review: MARKER -->`']],
    ['with its name struck through', ['- ~~Security review~~: MARKER']],
    ['struck through as a whole', ['- ~~Security review: MARKER~~']],
    ['after a comment indented like code', ['', 'x', '', '    <!--', '- Security review: MARKER']],
    ['after a code block on a list item', ['- ```sh', '  x', '  ```', '- Security review: MARKER']],
    ['after an unclosed code block on a list item', ['- ```', '  x', '- Security review: MARKER']],
    [
      'after an unclosed code block under a list item',
      ['- out:', '', '  ```', '  x', '- Security review: MARKER'],
    ],
    [
      'after a line that starts with > in a code block',
      ['- ```', '  > x', '  ```', '- Security review: MARKER'],
    ],
    [
      'after a fence on the line that ends a comment',
      ['<!-- a', '--> ```', '- Security review: x'],
    ],
    ['after a fence indented like code', ['x', '    ```', '- Security review: MARKER']],
    [
      'after a code block that holds an indented fence',
      ['```', '    ```', '```', '- Security review: MARKER'],
    ],
    ['after an empty comment', ['<!-->', '- Security review: MARKER']],
    ['after an unclosed code block in a quote', ['> ```', '> x', '- Security review: MARKER']],
    ['after a bullet with no space before ```', ['-```', '- Security review: MARKER', '-```']],
    [
      'after a comment start inside a line',
      ['- Strips <!-- x', '- Security review: MARKER', '-->'],
    ],
    ['between comment marks in inline code', ['`<!--`', '- Security review: MARKER', '`-->`']],
  ])('AC-6: a second line %s counts too', (_name, lines) => {
    expectProblems(check(section(...both, ...lines)), SEC);
  });

  it.each<[string, string[]]>([
    ['2. <!-- under a paragraph', ['', 'x', '2. <!--']],
    ["2. <!-- under a list item's paragraph", ['- x', '  2. <!--']],
    ['a bullet indented like code with <!--', ['', 'x', '', '    - <!--']],
    ['a bullet, five spaces and <!--', ['-     <!--']],
    ['a ten-digit mark and <!--', ['', '1234567890. <!--']],
    ['a list item that ends a comment, then a fence', ['- <!--', '- <!-- a -->', '  ```']],
    ["a quote's code block in a list item", ['- > ```', '  > x']],
    ['an indented fence after a quote that ends a list', ['- x', '> y', '', '  ```', '  ```']],
    ['an unclosed fence under an empty bullet', ['-', '  ```']],
    ['2. and a fence under a paragraph', ['', 'x', '2. ```']],
    ['an empty bullet, a blank line and an indented <!--', ['-', '', '    <!--']],
    ['an empty bullet, a blank line and an indented fence', ['-', '', '  ```', '```']],
    ['a quoted empty bullet, a blank line and <!--', ['> -', '>', '>     <!--']],
    ['a fence right under <div>', ['<div>', '```']],
    ['a fence right under </DIV>', ['</DIV>', '```']],
    ['a fence in <details> with a summary', ['<details><summary>x</summary>', '```']],
    ['a fence after a blank line in <pre>', ['<pre>', '', '```']],
    ['a fence after a blank line in <?', ['<? >', '', '```']],
    ['a fence after a blank line in <![CDATA[', ['<![CDATA[ >', '', '```']],
    ['a fence right under another tag on its own line', ['', '<a href="x" id=y>', '```']],
    ['a fence right under a tag that ends a quote', ['> x', '<b>', '```']],
    ['an inline <!-- under <search> in a paragraph', ['', 'x', '<search>', 'x <!--']],
    ['an empty bullet, a line of spaces and a fence', ['-', '  ', '  ```']],
    ['an empty 1., a line of spaces and a fence', ['1.', '   ', '   ```']],
    ['an empty bullet, two lines of spaces and a fence', ['-', '  ', '  ', '  ```']],
    ['a bullet with a no-break space and a fence', ['- \u00a0', '', '  ```', '```', '```']],
    ["<!-- in a tag's title", ['<div title="<!--">', '</div>', '']],
    ['<!-- in a title with a >', ['<div title="> <!--">', '</div>', '']],
    ['<!-- in a tag that spans lines', ['<div', 'title="<!--">', '</div>', '']],
    ['<!-- in a title, closed later on the line', ['<div title="<!--">', '', 'x -->', '']],
    ['<!-- in a tag after a comment', ['<!--', '--> <i title="<!--">', '']],
    ['<!-- in a tag that follows a comment', ['<div>', '<!--', '--> <i', 'title="<!--">', '']],
    ['a fence after a blank line in <![cdata[', ['<![cdata[ >', '', '```']],
    ['<!-- in a tag that spans a blank line', ['<div', '', '<!-- >']],
    ['<!-- in a title that spans a blank line', ['<div title="', '', '<p> <!-- ">', '']],
    ['<!-- in a tag after an odd quote', ['<div a=b" > <i t="> <!--">', '']],
    ["<!-- in an end tag's title", ['</div title="<!--">', '']],
    ['a tag left open in a list item, then <!-- in a tag', ['- <!X', '> <i t="> <!--">', '']],
    // GitHub may hide this one. It counts on purpose: once a title stays open, nothing is hidden.
    ['a title left open before a list', ['<div title="', '2. x', '</div>', '']],
    ['a tag that GitHub shows as text', ['<title x']],
    ['a comment that ends at --!>', ['<!-- a --!>']],
    ['a comment that ends at --!> on a later line', ['<div>', '<!--', 'a --!>']],
    ['<!-- in <? ?>', ['<? <!-- ?>', '']],
    ['<div and a no-break space', ['', '<div\u00a0>', 'x <!--']],
    ['<!x in lower case', ['', '<!x', 'x <!--']],
    ['a comment that --!> ends, then a fence', ['<!-- a --!>', '```']],
    ['a comment mark and --!> with no -->', ['', 'x <!-- a --!>']],
    ['a comment that outlived <details>, then <div>', ['<details>', '<!--', '', '<div>', '-->']],
    [
      'a comment that outlived <details>, then --> in a tag',
      ['<details>', '<!--', '', 'x <b title="-->">', ''],
    ],
    [
      'a comment that outlived <details>, then --> in a tag that spans lines',
      ['<details>', '<!--', '', 'x <b title="', '-->">', ''],
    ],
    [
      'a comment that outlived <details>, then a second mark',
      ['<details>', '<!--', '', 'x <!-- a --> <!--', ''],
    ],
    ['text like a heading right under <details>', ['<details>', '## Risks']],
    ["a fence under a list item's unindented line", ['- x', 'y', '  ```', 'z']],
  ])('AC-6: a second line after %s counts too', (_name, lines) => {
    expectProblems(check(section(...both, ...lines, BLOCKED)), REV);
  });

  it.each<[string, string[]]>([
    ['in <div align>', ['<div align="center">', '<!--', BLOCKED, '-->', '</div>']],
    ['that starts with <!--!>', ['<!--!>', BLOCKED, '-->']],
    ['in a quote', ['> <!--', BLOCKED, '-->']],
    ['in a quote in a list item', ['- > <!--', BLOCKED, '-->']],
  ])('AC-6: a line repeated in a comment %s does not count', (_name, lines) => {
    const res = check(section(...both, '', ...lines));
    expect(res.status, res.stdout + res.stderr).toBe(0);
  });

  it.each<[string, string | undefined, string[], RegExp]>([
    ['an unset PR_BODY', undefined, [], /PR_BODY/],
    ['--base with --check', body(), ['--base', 'main'], /--base/],
    ['--base origin/main with --check', body(), ['--base', 'origin/main'], /--base/],
  ])('AC-6: %s is a usage error; exit 2', (_name, text, args, reason) => {
    const res = runWith(text, makeRepo().dir, '--check', ...args);
    expect(res.stderr).toMatch(/^review-verdicts: [^\n]+\n$/);
    expect(res.stderr).toMatch(reason);
    expect(res.stderr).not.toMatch(/unknown argument "--check"/);
    expect(res.stdout).toBe('');
    expect(res.status).toBe(2);
  });

  const sensitive = ['scripts/new.ts', 'src/auth/in.ts'];

  it('AC-7: not needed on a sensitive change exits 1 and names the paths', () => {
    const res = check(body('pass', 'not needed'), sensitive);
    expectProblems(res, SEC);
    for (const path of sensitive) expect(res.stdout).toContain(path);
  });

  it.each([
    ['pass', 0],
    ['accepted by Sam: the token is read-only', 0],
    ['accepted by', 1],
    ['accepted by Sam:', 1],
    ['accepted by : the token is read-only', 1],
    ['accepted by <name>: the token is read-only', 1],
    ['accepted by Sam: <finding>', 1],
    ['accepted by Sam: ok, or <finding>', 1],
    ['accepted by NAME: FINDING', 1],
    ['accepted by Sam: FINDING', 1],
    ['accepted by NAME: the token is read-only', 1],
    ['accepted by  NAME: the token is read-only', 1],
    ['accepted by <human>: the token is read-only', 1],
    ['accepted by Sam: <why>', 1],
    ['accepted by Sam: the NAME constant is public', 0],
    ['pass, not needed, or accepted by NAME: FINDING', 1],
    ['pass, not needed, or accepted by <name>: <finding>', 1],
  ])('AC-7: on a sensitive change, "%s" exits %i', (verdict, status) => {
    const res = check(body('pass', String(verdict)), sensitive);
    expect(res.status, res.stdout + res.stderr).toBe(status);
    expect(res.problems, res.stdout).toHaveLength(Number(status));
  });

  type Job = { if?: string; permissions?: unknown; steps: Step[] };
  type Workflow = {
    on: { pull_request: { types: string[]; branches: string[] } };
    permissions?: unknown;
    jobs: Record<string, Job>;
  };
  const workflow = () => {
    const text = read('.github/workflows/review-verdicts.yml');
    const doc = parse(text) as Workflow;
    return { text, doc, jobs: Object.values(doc.jobs) };
  };

  it('AC-8: the workflow runs on the five PR events to main, read-only, with no secret', () => {
    const { text, doc, jobs } = workflow();
    expect(Object.keys(doc.on)).toEqual(['pull_request']);
    const events = ['edited', 'opened', 'ready_for_review', 'reopened', 'synchronize'];
    expect([...doc.on.pull_request.types].sort()).toEqual(events);
    expect(doc.on.pull_request.branches).toEqual(['main']);
    expect(jobs).not.toEqual([]);
    for (const job of jobs) {
      expect(job.permissions ?? doc.permissions).toEqual({ contents: 'read' });
    }
    expect(text).not.toMatch(/secrets\b|github\.token/);
  });

  it('AC-8: the workflow passes the description only through env to --check', () => {
    const { text, jobs } = workflow();
    const steps = jobs.flatMap((job) => job.steps);
    const step = steps.find((s) => s.run?.includes('review-verdicts.ts --check'));
    expect(step?.run?.trim()).toBe('node packages/harness/src/bin/review-verdicts.ts --check');
    expect(step?.env?.PR_BODY).toBe('${{ github.event.pull_request.body }}');
    expect(text.match(/pull_request\.body/g)).toHaveLength(1);
    const checkout = steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with).toMatchObject({ 'fetch-depth': 0, 'persist-credentials': false });
  });

  it('AC-8: the workflow skips drafts, forks and Dependabot', () => {
    for (const { if: condition = '' } of workflow().jobs) {
      expect(condition).toMatch(/!\s*github\.event\.pull_request\.draft|draft == false/);
      expect(condition).toMatch(/pull_request\.head\.repo\.full_name == github\.repository/);
      expect(condition).toMatch(/!= 'dependabot\[bot\]'/);
      expect(condition, 'all three must hold').not.toContain('||');
    }
  });

  it('AC-8: the PR template and open-pr have both review lines', () => {
    const template = part(read('.github/pull_request_template.md'), 'Commands run');
    expect(template).toMatch(/^- Reviewer \(in session\):/m);
    expect(template).toMatch(/^- Security review:/m);
    expect(openPr()).toContain('Reviewer (in session):');
    expect(openPr()).toContain('Security review:');
  });

  it('AC-8: open-pr fixes a red check in the description and never invents a verdict', () => {
    const about = openPr()
      .split('\n')
      .filter((line) => line.includes('`review-verdicts`'));
    expect(about.join('\n')).toMatch(/\bedit(ing)?\b[^.]*\bdescription/i);
    expect(openPr()).toMatch(/never[^.]*\bverdict\b[^.]*(did not|didn't|never) (happen|run|ran)/i);
  });

  it("AC-9: the repo's list has package files and test-like names that are not source", async () => {
    const { parsePatterns, sensitivePaths } = await import('./security-paths.ts');
    const listed =
      'package.json apps/web/package.json .npmrc pnpm-workspace.yaml deploy/k8s/worker.test.yaml';
    const others = 'pnpm-lock.yaml apps/api/src/auth/store.test.ts apps/web/app/api/route.spec.tsx';
    const paths = `${listed} ${others}`.split(' ');
    expect(sensitivePaths(paths, parsePatterns(read(LIST)))).toEqual(listed.split(' '));
  });
});

describe('review-verdicts', () => {
  /** The Claude step of pr-review.yml, and the later step that gets its structured output. */
  function ciReview() {
    const text = read('.github/workflows/pr-review.yml');
    const { jobs } = parse(text) as { jobs: { review: { steps: Step[] } } };
    const { steps } = jobs.review;
    const at = steps.findIndex((s) => s.uses?.startsWith('anthropics/claude-code-action@'));
    const review = steps[at];
    const output = `\${{ steps.${review?.id}.outputs.structured_output }}`;
    const verdict = steps.slice(at + 1).find((s) => Object.values(s.env ?? {}).includes(output));
    const name = Object.entries(verdict?.env ?? {}).find(([, value]) => value === output)?.[0];
    return { text, steps, review, verdict, name };
  }

  it('AC-11: claude_args has one --json-schema with only a required verdict', () => {
    const args = ciReview().review?.with?.claude_args ?? '';
    expect(args.match(/--json-schema/g)).toHaveLength(1);
    const schema = JSON.parse(/--json-schema\s+'([^']*)'/.exec(args)?.[1] ?? 'null') as {
      properties: { verdict: { enum: string[] } };
    };
    expect(schema).toMatchObject({ type: 'object', required: ['verdict'] });
    expect(Object.keys(schema.properties)).toEqual(['verdict']);
    expect([...schema.properties.verdict.enum].sort()).toEqual(['blocked', 'partial', 'pass']);
  });

  it.each<[string, RegExp]>([
    ['pass', /\bapprove\b/i],
    ['blocked', /changes requested/i],
    ['partial', /\bincomplete\b/i],
    ['partial', /valid spec/i],
  ])('AC-11: the prompt says to return `%s` for %s', (verdict, when) => {
    // A sentence, bullet or table row that names this verdict and no other.
    const parts = (ciReview().review?.with?.prompt ?? '').split(
      /(?<=[.;])\s+|\n(?=\s*[-*|] )|\n\s*\n/,
    );
    const rules = parts.filter(
      (p) => p.match(/`(pass|blocked|partial)`/g)?.join() === `\`${verdict}\``,
    );
    expect(rules.join('\n')).toMatch(when);
  });

  it('AC-11: the last step gets the output only through env and cannot be skipped', () => {
    const { text, steps, review, verdict } = ciReview();
    expect(review?.id, 'the Claude step has an id').toBeDefined();
    expect(verdict, 'a later step with the output in env').toBeDefined();
    expect(verdict).toBe(steps.at(-1));
    expect(text.match(/outputs\.structured_output/g)).toHaveLength(1);
    expect(verdict?.run).not.toContain('${{');
    expect(verdict?.if).toBeUndefined();
    expect(verdict?.['continue-on-error']).toBeUndefined();
  });

  it.each<[string, number]>([
    ['{"verdict":"pass"}', 0],
    ['{"verdict":"blocked"}', 1],
    ['{"verdict":"partial"}', 1],
    ['{"verdict":"MARKER"}', 1],
    ['', 1],
    ['MARKER is not JSON', 1],
    ['null', 1],
  ])("AC-11: the verdict step's script, given '%s', exits %i", (value, status) => {
    const { verdict, name = '' } = ciReview();
    expect(verdict?.run, 'the verdict step has a script').toBeDefined();
    const env = { ...cleanEnv(), [name]: value };
    const res = spawnSync('bash', ['-e', '-c', verdict?.run ?? ''], { env, encoding: 'utf8' });
    const output = res.stdout + res.stderr;
    expect(res.status, output).toBe(status);
    expect(output).toMatch(/^pr-review: [^\n]*\n$/);
    expect(output, 'an unknown value is not quoted').not.toContain('MARKER');
  });

  it.each(['.claude/skills/open-pr/SKILL.md', '.claude/rules/pr.md'])(
    'AC-12: %s says a blocked or partial CI review turns review red and pr:queue refuses',
    (file) => {
      const about = read(file)
        .split('\n')
        .filter((line) => /`blocked`/.test(line) && /`partial`/.test(line))
        .join('\n');
      expect(about).toMatch(/`review`[^.]*\bred\b/i);
      expect(about).toMatch(/pnpm pr:queue[^.]*\brefuses\b/i);
    },
  );

  it('AC-12: open-pr asks the human about a wrong finding and never re-rolls the review', () => {
    expect(openPr()).toMatch(/\bwrong\b[^\n]*\bask(s)?\b[^.\n]*\bhuman\b/i);
    expect(openPr()).toMatch(/\b(never|don't|do not)\b[^.\n]*\breviews?\b[^.\n]*until one passes/i);
  });
});
