/** Spec: docs/specs/setup-check.md (AC-1 to AC-8). `gh` is a fake: no network. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { section } from './specs.ts';

const REPO = 'sam-bush-projects/job-alerts';
const ID = 28761361;
const FIXTURE = join(REPO_ROOT, 'packages/harness/test-fixtures/setup-check/ruleset.json');
const LABELS = [
  'migration-reviewed',
  'template-sync',
  'conflict-autofix-failed',
  'no-conflict-autofix',
];
const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const workflowFiles = readdirSync(join(REPO_ROOT, '.github/workflows'));
const active = (file: string) => ({ path: `.github/workflows/${file}`, state: 'active' });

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
type World = {
  repo: Repository;
  ruleset: Ruleset & { target?: string };
  listed: boolean;
  others: number;
  cwd: string;
  codeql: string;
  labels: string[];
  workflows: { path: string; state: string }[];
  environments: {
    name: string;
    protection_rules: { type: string; reviewers?: object[] }[];
    deployment_branch_policy: Record<string, boolean> | null;
  }[];
  /** The branch patterns that may deploy to production. */
  branches: { name: string; type: string }[];
  secrets: { production: string[]; actions: string[] };
  /** Unrelated items ahead of the real ones in each list below. */
  filler: number;
};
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
    cwd: REPO_ROOT,
    codeql: 'configured',
    labels: [...LABELS],
    workflows: workflowFiles.map(active),
    environments: [
      {
        name: 'production',
        protection_rules: [
          { type: 'required_reviewers', reviewers: [{ type: 'User' }] },
          { type: 'branch_policy' },
        ],
        deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
      },
    ],
    branches: [
      { name: 'main', type: 'branch' },
      { name: '*', type: 'tag' },
    ],
    secrets: { production: ['KUBECONFIG'], actions: ['CLAUDE_CODE_OAUTH_TOKEN'] },
    filler: 0,
  };
  edit(state);
  return state;
}

function answer(state: World, path: string): unknown {
  const { pathname, searchParams } = new URL(path, 'https://api.github.com/');
  const size = Number(searchParams.get('per_page') ?? 30);
  const start = (Number(searchParams.get('page') ?? 1) - 1) * size;
  const page = (items: object[]) => items.slice(start, start + size);
  // One filler item that reads as a label, a workflow, an environment or a secret.
  const filled = (items: object[]) => [
    ...Array.from({ length: state.filler }, (_, i) => ({
      ...active(`filler-${i}`),
      name: `filler-${i}`,
      protection_rules: [],
      deployment_branch_policy: null,
    })),
    ...items,
  ];
  const wrap = (key: string, items: object[]) => {
    const all = filled(items);
    return { total_count: all.length, [key]: page(all) };
  };
  const names = (list: string[]) => list.map((name) => ({ name }));
  const secrets = (list: string[]) => wrap('secrets', names(list));
  const under = pathname.replace(`/repos/${REPO}/`, '');
  if (under === 'labels') return page(filled(names(state.labels)));
  if (under === 'actions/workflows') return wrap('workflows', state.workflows);
  if (under === 'code-scanning/default-setup') return { state: state.codeql };
  if (under === 'environments') return wrap('environments', state.environments);
  if (under === 'environments/production/deployment-branch-policies') {
    return wrap('branch_policies', state.branches);
  }
  if (under === 'environments/production/secrets') {
    if (state.environments.some((e) => e.name === 'production')) {
      return secrets(state.secrets.production);
    }
    throw new Error('gh: Not Found (HTTP 404)');
  }
  if (under === 'actions/secrets') return secrets(state.secrets.actions);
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
    return page(all);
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
  const result = await run(argv, { gh, cwd: state.cwd, env });
  // A method or a field would make a call a write.
  for (const call of calls) expect(call, 'GET only').toEqual(['api', expect.any(String)]);
  const lines = result.stdout.trimEnd().split('\n');
  return { ...result, lines, calls: calls.map((call) => call[1] ?? '') };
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
    [
      'an extra required check on GitHub',
      (w) =>
        params<{ required_status_checks: Check[] }>(
          w,
          'required_status_checks',
        ).required_status_checks.push({ context: 'extra' }),
      { ruleset: /required_status_checks/ },
    ],
    ['a tag ruleset only', (w) => (w.ruleset.target = 'tag'), { ruleset: /./ }],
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
    ['an argument after --repo', ['--repo', 'a/b', '--x'], /--x/],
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

  const temps: string[] = [];
  afterAll(() => temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  /** A world whose files are a temp project's: two workflows with their own secret names. */
  function project(edit: Edit = () => {}, files: Record<string, string> = {}): World {
    const cwd = mkdtempSync(join(tmpdir(), 'setup-check-'));
    temps.push(cwd);
    const all = {
      '.github/rulesets/main.json': read('.github/rulesets/main.json'),
      '.github/workflows/images.yml':
        'a: ${{ secrets.DEPLOY_KEY }}\nb: ${{ secrets.GITHUB_TOKEN }}\n',
      '.github/workflows/other.yml': 'a: ${{ secrets.API_TOKEN }}\n',
      'docs/setup.md': '# Ledger\n',
      ...files,
    };
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), text);
    }
    return world((w) => {
      w.cwd = cwd;
      w.workflows = ['images.yml', 'other.yml'].map(active);
      w.workflows.push({ path: 'dynamic/github-code-scanning/codeql', state: 'active' });
      w.secrets = { production: ['DEPLOY_KEY'], actions: ['API_TOKEN'] };
      edit(w);
    });
  }

  it.each<[string, string | undefined]>([
    ['missing', undefined],
    ['not JSON', '{'],
  ])('AC-3: a main.json that is %s is named in the error', async (_name, text) => {
    const state = project(() => {}, { '.github/rulesets/main.json': text ?? '' });
    if (text === undefined) rmSync(join(state.cwd, '.github/rulesets/main.json'));
    expectError(await check(state), /\.github\/rulesets\/main\.json/);
  });

  /** A `reply` that makes `gh` fail with `status` on the calls that match. */
  const failing =
    (status: number, ...calls: RegExp[]) =>
    (path: string) => {
      if (calls.some((call) => call.test(path))) throw new Error(`gh: No (HTTP ${status})`);
      return undefined;
    };
  const CODEQL = /code-scanning\/default-setup/;
  const LABEL_LIST = /\/labels(\?|$)/;
  const WORKFLOWS = /\/actions\/workflows(\?|$)/;
  const ENVIRONMENTS = /\/environments(\?|$)/;
  const BRANCHES = /\/deployment-branch-policies/;
  const PROD_SECRETS = /\/environments\/production\/secrets/;
  const REPO_SECRETS = /\/actions\/secrets/;

  /** Exactly these checks fail, each line matching its pattern, with exit 1. */
  function expectFails(r: Result, expected: Record<string, RegExp>) {
    expect(r).toMatchObject({ code: 1, stderr: '' });
    expect(named(r, 'fail').sort()).toEqual(Object.keys(expected).sort());
    for (const [name, pattern] of Object.entries(expected)) {
      expect(r.lines.find((l) => l.startsWith(`fail ${name}: `))).toMatch(pattern);
    }
    expectSummary(r);
  }

  it.each<[string, Edit]>([
    ['on page 1', () => {}],
    ['past page 1', (w) => (w.filler = 100)],
  ])('AC-5: CodeQL, labels and workflows %s are ok', async (_name, edit) => {
    const r = await check(project(edit));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(named(r, 'ok')).toEqual(expect.arrayContaining(['codeql', 'labels', 'workflows']));
  });

  it.each<[string, Edit, Record<string, RegExp>]>([
    ['CodeQL not configured', (w) => (w.codeql = 'not-configured'), { codeql: /not-configured/ }],
    ...LABELS.map((label): [string, Edit, Record<string, RegExp>] => [
      `no ${label} label`,
      (w) => (w.labels = w.labels.filter((l) => l !== label)),
      { labels: new RegExp(label) },
    ]),
    [
      'a disabled workflow',
      (w) => (w.workflows[1]!.state = 'disabled_inactivity'),
      { workflows: /other\.yml/ },
    ],
    ['an unknown workflow', (w) => w.workflows.shift(), { workflows: /images\.yml/ }],
  ])('AC-5: %s is a fail line and exit 1', async (_name, edit, expected) => {
    expectFails(await check(project(edit)), expected);
  });

  it.each<[string, Edit]>([
    ['on page 1', () => {}],
    ['past page 1', (w) => (w.filler = 100)],
  ])('AC-6: production and secrets %s are ok, by name only', async (_name, edit) => {
    const r = await check(project(edit));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(named(r, 'ok')).toEqual(expect.arrayContaining(['production', 'secrets']));
    for (const call of r.calls.filter((c) => c.includes('secrets'))) {
      expect(call).toMatch(/\/(production|actions)\/secrets\?per_page=100&page=\d+$/);
    }
    expect(r.calls.join()).not.toContain('GITHUB_TOKEN');
  });

  const noProduction: Edit = (w) => (w.environments[0]!.name = 'staging');

  it.each<[string, Edit, Record<string, RegExp>, RegExp[]?]>([
    ['no production', noProduction, { production: /./, secrets: /DEPLOY_KEY/ }],
    [
      'no required reviewer rule',
      (w) => w.environments[0]!.protection_rules.shift(),
      { production: /review/i },
    ],
    [
      'an empty reviewers list',
      (w) => (w.environments[0]!.protection_rules[0]!.reviewers = []),
      { production: /review/i },
    ],
    [
      'every branch may deploy',
      (w) => (w.environments[0]!.deployment_branch_policy = null),
      { production: /branch/i },
    ],
    [
      'only protected branches, which may be every branch',
      (w) =>
        (w.environments[0]!.deployment_branch_policy = {
          protected_branches: true,
          custom_branch_policies: false,
        }),
      { production: /protected branches/i },
    ],
    ...['*', '**/*'].map((name): [string, Edit, Record<string, RegExp>] => [
      `a ${name} branch pattern`,
      (w) => w.branches.push({ name, type: 'branch' }),
      { production: /branch/i },
    ]),
    [
      'no reviewer beside denied branch patterns',
      (w) => w.environments[0]!.protection_rules.shift(),
      { production: /review/i },
      [BRANCHES],
    ],
    [
      'an images.yml secret only on the repository',
      (w) => (w.secrets = { production: [], actions: ['API_TOKEN', 'DEPLOY_KEY'] }),
      { secrets: /DEPLOY_KEY/ },
    ],
    ['a repository secret missing', (w) => (w.secrets.actions = []), { secrets: /API_TOKEN/ }],
    [
      'a missing secret beside a denied repository call',
      (w) => (w.secrets.production = []),
      { secrets: /DEPLOY_KEY/ },
      [REPO_SECRETS],
    ],
    [
      'a missing secret beside a denied production call',
      (w) => (w.secrets.actions = []),
      { secrets: /API_TOKEN/ },
      [PROD_SECRETS],
    ],
  ])('AC-6: %s is a fail line and exit 1', async (_name, edit, expected, denied = []) => {
    expectFails(await check(project(edit), [], failing(403, ...denied)), expected);
  });

  it.each<[string, RegExp[], string[]]>([
    ['CodeQL', [CODEQL], ['codeql']],
    ['the environments', [ENVIRONMENTS], ['production']],
    ['the branch patterns', [BRANCHES], ['production']],
    ['the production secrets', [PROD_SECRETS], ['secrets']],
    ['the repository secrets', [REPO_SECRETS], ['secrets']],
    ['a cloud thread', [ENVIRONMENTS, PROD_SECRETS, REPO_SECRETS], ['production', 'secrets']],
  ])('AC-6: HTTP 403 or 404 for %s is a skip, and exit 0', async (_name, denied, skipped) => {
    for (const status of [403, 404]) {
      const r = await check(project(), [], failing(status, ...denied));
      expect(r).toMatchObject({ code: 0, stderr: '' });
      expect(named(r, 'skip').sort()).toEqual(skipped);
      expectSummary(r);
    }
  });

  it.each<[number, string, RegExp]>([
    [500, 'CodeQL', CODEQL],
    [500, 'the environments', ENVIRONMENTS],
    [500, 'the branch patterns', BRANCHES],
    [500, 'the production secrets', PROD_SECRETS],
    [500, 'the repository secrets', REPO_SECRETS],
    [403, 'the labels', LABEL_LIST],
    [403, 'the workflows', WORKFLOWS],
  ])('AC-6: HTTP %i on %s names the call and exits 2', async (status, _name, call) => {
    const r = await check(project(), [], failing(status, call));
    // The call's own path, as it appears in the pattern.
    expectError(r, new RegExp(call.source.replace('(\\?|$)', '')));
  });

  it.each<[number, Edit]>([
    [0, () => {}],
    [1, (w) => (w.codeql = 'not-configured')],
  ])('AC-7: each pending live procedure is an info line, exit %i', async (code, edit) => {
    const ledger = `## Repository settings\n\n| Step | State |\n| --- | --- |\n| A | done |\n
## Pending live procedures\n\nText.\n\n| Spec | Criterion |\n| --- | --- |
| \`first-spec\` | AC-5 |\n| \`second-spec\` | AC-11 |\n\n## Later\n`;
    const r = await check(project(edit, { 'docs/setup.md': ledger }));
    expect(r).toMatchObject({ code, stderr: '' });
    expect(r.lines.filter((l) => l.startsWith('info live-procedures: '))).toEqual([
      expect.stringMatching(/first-spec.*AC-5\b/),
      expect.stringMatching(/second-spec.*AC-11\b/),
    ]);
    expectSummary(r);
  });

  it('AC-8: the docs list the command, a row per check and secret, and the retro step', () => {
    expect(section(read('AGENTS.md'), 'Commands')).toContain('pnpm setup:check');
    const ledger = read('docs/setup.md');
    expect(ledger).toContain('pnpm setup:check');
    const rows = ledger.split('## Pending live procedures')[0]!.match(/^\|.*$/gm) ?? [];
    const steps = rows.map((row) => row.split('|')[1] ?? '');
    const checks = [/ruleset/i, /secret scanning/i, /push protection/i, /auto-merge/i, /codeql/i];
    checks.push(
      ...LABELS.map((l) => new RegExp(l)),
      /workflow/i,
      /production.*review|review.*production/i,
    );
    for (const check of checks) {
      expect(steps, `a row for ${check}`).toContainEqual(expect.stringMatching(check));
    }
    const text = workflowFiles.map((file) => read(`.github/workflows/${file}`)).join('\n');
    const secrets = new Set([...text.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]!));
    secrets.delete('GITHUB_TOKEN');
    for (const secret of secrets) {
      expect(rows, `a row for ${secret}`).toContainEqual(expect.stringContaining(secret));
    }
    const retro = section(read('.claude/skills/retro/SKILL.md'), 'Steps');
    expect(retro).toMatch(/pnpm setup:check.*`fail`.*finding/);
  });
});
