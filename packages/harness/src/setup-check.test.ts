/** Spec: docs/specs/setup-check.md (AC-1 to AC-4). `gh` is a fake: no network. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const REPO = 'sam-bush-projects/job-alerts';
const ID = 28761361;
const FIXTURE = join(REPO_ROOT, 'packages/harness/test-fixtures/setup-check/ruleset.json');

type Check = { context: string };
type Rule = { type: string; parameters?: Record<string, unknown> };
type Ruleset = {
  id: number;
  enforcement: string;
  conditions: { ref_name: { include: string[]; exclude: string[] } };
  rules: Rule[];
  bypass_actors?: object[];
};
type Repository = {
  default_branch: string;
  allow_auto_merge?: boolean;
  security_and_analysis?: Record<string, { status: string }>;
};
/** What the fake GitHub holds. `others` fill the rulesets list ahead of the real one. */
type World = { repo: Repository; ruleset: Ruleset; listed: boolean; others: number };
type Edit = (world: World) => void;

function world(edit: Edit = () => {}): World {
  const state: World = {
    repo: {
      default_branch: 'main',
      allow_auto_merge: true,
      security_and_analysis: {
        secret_scanning: { status: 'enabled' },
        secret_scanning_push_protection: { status: 'enabled' },
      },
    },
    ruleset: JSON.parse(readFileSync(FIXTURE, 'utf8')) as Ruleset,
    listed: true,
    others: 0,
  };
  edit(state);
  return state;
}

function answer(state: World, path: string): unknown {
  const { pathname, searchParams } = new URL(path, 'https://api.github.com/');
  if (pathname === `/repos/${REPO}`) return state.repo;
  if (pathname === `/repos/${REPO}/rulesets`) {
    // A list entry has no rules, conditions or bypass actors.
    const hidden = { rules: undefined, conditions: undefined, bypass_actors: undefined };
    const summary = { ...state.ruleset, ...hidden };
    const others = Array.from({ length: state.others }, (_, i) => ({
      ...summary,
      id: i + 1,
      enforcement: 'disabled',
    }));
    const all = [...others, ...(state.listed ? [summary] : [])];
    const size = Number(searchParams.get('per_page') ?? 30);
    const start = (Number(searchParams.get('page') ?? 1) - 1) * size;
    return all.slice(start, start + size);
  }
  const id = Number(new RegExp(`^/repos/${REPO}/rulesets/(\\d+)$`).exec(pathname)?.[1]);
  if (id === state.ruleset.id) return state.ruleset;
  if (id <= state.others) return { ...state.ruleset, id, enforcement: 'disabled', rules: [] };
  throw new Error(`unexpected gh call: ${path}`);
}

/** Runs the command. `reply` can replace an answer with other text, or throw as `gh` would. */
async function check(
  state: World = world(),
  argv: string[] = [],
  reply: (path: string) => string | undefined = () => undefined,
  env = { GITHUB_REPOSITORY: REPO },
) {
  const { run } = await import('./setup-check.ts');
  const calls: string[][] = [];
  const gh = async (args: string[]) => {
    calls.push(args);
    const path = args[1] ?? '';
    return reply(path) ?? JSON.stringify(answer(state, path));
  };
  const result = await run(argv, { gh, cwd: REPO_ROOT, env });
  // A method or a field would make a call a write.
  for (const call of calls) expect(call, 'GET only').toEqual(['api', expect.any(String)]);
  const lines = result.stdout.trimEnd().split('\n');
  return { ...result, lines };
}
type Result = Awaited<ReturnType<typeof check>>;

/** The check names on the lines of one kind. */
const named = (r: Result, kind: 'ok' | 'fail' | 'skip') =>
  r.lines.flatMap((l) => new RegExp(`^${kind} ([\\w-]+)`).exec(l)?.[1] ?? []);

/** The last line counts the lines of each kind above it. */
function expectSummary(r: Result) {
  const count = (kind: string) => r.lines.filter((l) => l.startsWith(`${kind} `)).length;
  const [ok, fail, skip, info] = ['ok', 'fail', 'skip', 'info'].map(count);
  expect(r.lines.at(-1)).toBe(`setup-check: ${ok} ok, ${fail} fail, ${skip} skip, ${info} info`);
}

const rule = (w: World, type: string): Rule => w.ruleset.rules.find((r) => r.type === type)!;
const params = <T>(w: World, type: string) => rule(w, type).parameters as T;
const drop = (w: World, type: string) => {
  w.ruleset.rules = w.ruleset.rules.filter((r) => r !== rule(w, type));
};
const include = (w: World, ...refs: string[]) => {
  w.ruleset.conditions.ref_name.include = refs;
};
const turnOff = (w: World, key: string) => {
  w.repo.security_and_analysis![key] = { status: 'disabled' };
};

const CHECKS = ['ruleset', 'secret-scanning', 'push-protection', 'auto-merge'];

describe('setup-check', () => {
  it('AC-1: a matching setup is four ok lines and names the extra rule, with exit 0', async () => {
    const state = world((w) => {
      const checks = params<{ required_status_checks: Check[] }>(w, 'required_status_checks');
      checks.required_status_checks.reverse();
      params<Record<string, unknown>>(w, 'merge_queue').added_by_github = true;
      w.ruleset.rules.reverse();
      w.ruleset.rules.push({ type: 'required_linear_history' });
    });
    const r = await check(state);
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(named(r, 'ok')).toEqual(expect.arrayContaining(CHECKS));
    expect([...named(r, 'fail'), ...named(r, 'skip')]).toEqual([]);
    const info = r.lines.filter((l) => l.startsWith('info ruleset:'));
    expect(info).toEqual([expect.stringContaining('required_linear_history')]);
    expectSummary(r);
  });

  it.each<[string, Edit]>([
    ['is on page 2 of the list', (w) => (w.others = 100)],
    ['targets ~ALL', (w) => include(w, '~ALL')],
    ['covers the default branch by pattern', (w) => include(w, 'refs/heads/m*')],
    [
      'names the default branch',
      (w) => {
        w.repo.default_branch = 'trunk';
        include(w, 'refs/heads/trunk');
      },
    ],
  ])('AC-1: a ruleset that %s counts', async (_name, edit) => {
    const r = await check(world(edit));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(named(r, 'ok')).toContain('ruleset');
  });

  it('AC-1: --repo wins over GITHUB_REPOSITORY', async () => {
    const env = { GITHUB_REPOSITORY: 'someone/else' };
    const r = await check(world(), ['--repo', REPO], undefined, env);
    expect(r).toMatchObject({ code: 0, stderr: '' });
  });

  it.each<[string, Edit, Record<string, RegExp>]>([
    ['no ruleset', (w) => (w.listed = false), { ruleset: /./ }],
    ['a disabled ruleset', (w) => (w.ruleset.enforcement = 'disabled'), { ruleset: /./ }],
    ['another branch', (w) => include(w, 'refs/heads/release'), { ruleset: /./ }],
    [
      'the default branch excluded',
      (w) => (w.ruleset.conditions.ref_name.exclude = ['refs/heads/main']),
      { ruleset: /./ },
    ],
    [
      'the default branch excluded by pattern',
      (w) => (w.ruleset.conditions.ref_name.exclude = ['refs/heads/m*']),
      { ruleset: /./ },
    ],
    ['a missing rule', (w) => drop(w, 'required_signatures'), { ruleset: /required_signatures/ }],
    [
      'a changed parameter',
      (w) => (params<{ merge_method: string }>(w, 'merge_queue').merge_method = 'MERGE'),
      { ruleset: /merge_queue/ },
    ],
    [
      'a missing required check',
      (w) => {
        const p = params<{ required_status_checks: Check[] }>(w, 'required_status_checks');
        p.required_status_checks = p.required_status_checks.filter((c) => c.context !== 'e2e');
      },
      { ruleset: /required_status_checks|e2e/ },
    ],
    [
      'an unlisted bypass actor',
      (w) => w.ruleset.bypass_actors!.push({ actor_id: 5, actor_type: 'RepositoryRole' }),
      { ruleset: /bypass|RepositoryRole/i },
    ],
    [
      'a listed bypass actor with another mode',
      (w) =>
        (w.ruleset.bypass_actors = [{ ...w.ruleset.bypass_actors![0], bypass_mode: 'exempt' }]),
      { ruleset: /bypass/i },
    ],
    ['secret scanning off', (w) => turnOff(w, 'secret_scanning'), { 'secret-scanning': /./ }],
    [
      'push protection off',
      (w) => turnOff(w, 'secret_scanning_push_protection'),
      { 'push-protection': /./ },
    ],
    ['auto-merge off', (w) => (w.repo.allow_auto_merge = false), { 'auto-merge': /./ }],
    [
      'two failures at once',
      (w) => {
        drop(w, 'deletion');
        w.repo.allow_auto_merge = false;
      },
      { ruleset: /deletion/, 'auto-merge': /./ },
    ],
  ])('AC-2: %s is a fail line and exit 1', async (_name, edit, expected) => {
    const r = await check(world(edit));
    expect(r).toMatchObject({ code: 1, stderr: '' });
    expect([...new Set(named(r, 'fail'))].sort()).toEqual(Object.keys(expected).sort());
    for (const [name, pattern] of Object.entries(expected)) {
      const text = r.lines
        .filter((l) => l.startsWith(`fail ${name}: `))
        .map((l) => l.slice(`fail ${name}: `.length))
        .join('\n');
      expect(text, name).toMatch(pattern);
      expect(named(r, 'ok')).not.toContain(name);
    }
    expectSummary(r);
  });

  /** One `setup-check:` line on stderr that matches `pattern`, nothing on stdout, exit 2. */
  function expectError(r: Result, pattern: RegExp) {
    expect(r).toMatchObject({ code: 2, stdout: '' });
    expect(r.stderr).toMatch(/^setup-check: [^\n]+\n?$/);
    expect(r.stderr).toMatch(pattern);
  }

  const repoCall = new RegExp(`repos/${REPO}(?![/\\w])`);
  const HTTP_403 = 'gh: Resource not accessible by integration (HTTP 403)\nmore detail';

  it('AC-3: a missing gh is one error line and exit 2', async () => {
    const r = await check(world(), [], () => {
      throw Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' });
    });
    expectError(r, /\bgh\b/);
  });

  it.each<[string, RegExp, RegExp]>([
    ['the repository', new RegExp(`^/?repos/${REPO}$`), repoCall],
    ['the rulesets list', /\/rulesets(\?|$)/, /\/rulesets\b/],
    ['one ruleset', /\/rulesets\/\d+/, new RegExp(`rulesets/${ID}`)],
  ])('AC-3: HTTP 403 on %s names the call and exits 2', async (_name, failing, pattern) => {
    const r = await check(world(), [], (path) => {
      if (failing.test(path)) throw new Error(HTTP_403);
      return undefined;
    });
    expectError(r, pattern);
  });

  it('AC-3: an answer that is not JSON names the call and exits 2', async () => {
    expectError(await check(world(), [], () => '<html>Bad gateway</html>'), repoCall);
  });

  it.each<[string, string[], RegExp]>([
    ['an unknown argument', ['--nope'], /--nope/],
    ['--repo with no value', ['--repo'], /--repo/],
    ['a bad --repo value', ['--repo', 'not-a-repo'], /repo/],
  ])('AC-3: %s is one error line and exit 2', async (_name, argv, pattern) => {
    expectError(await check(world(), argv), pattern);
  });

  it.each<[string, Edit, string[]]>([
    ['bypass_actors', (w) => delete w.ruleset.bypass_actors, ['ruleset']],
    [
      'security_and_analysis',
      (w) => delete w.repo.security_and_analysis,
      ['secret-scanning', 'push-protection'],
    ],
    [
      'the push protection key',
      (w) => delete w.repo.security_and_analysis!.secret_scanning_push_protection,
      ['push-protection'],
    ],
    ['allow_auto_merge', (w) => delete w.repo.allow_auto_merge, ['auto-merge']],
  ])('AC-4: without %s the check is a skip, and exit 0', async (_name, edit, skipped) => {
    const r = await check(world(edit));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(named(r, 'skip').sort()).toEqual([...skipped].sort());
    for (const name of skipped) {
      expect(r.stdout).toMatch(new RegExp(`^skip ${name}: \\S`, 'm'));
      expect(named(r, 'ok')).not.toContain(name);
    }
    expect(named(r, 'ok')).toEqual(
      expect.arrayContaining(CHECKS.filter((name) => !skipped.includes(name))),
    );
    expectSummary(r);
  });

  it('AC-4: a missing rule is still a fail when bypass_actors is hidden', async () => {
    const state = world((w) => {
      delete w.ruleset.bypass_actors;
      drop(w, 'required_signatures');
    });
    const r = await check(state);
    expect(r).toMatchObject({ code: 1, stderr: '' });
    expect(r.stdout).toMatch(/^fail ruleset: .*required_signatures/m);
    expect(named(r, 'ok')).not.toContain('ruleset');
    expectSummary(r);
  });
});
