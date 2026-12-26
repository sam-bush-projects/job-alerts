// `pnpm setup:check` (docs/specs/setup-check.md): compares GitHub's settings with what the repo
// expects; docs/setup.md says how to fix each `fail`. Read-only: `gh api` GET calls only. Run by
// `src/bin/setup-check.ts`. Exit 0: nothing fails. 1: a `fail` line. 2: bad arguments, or any other
// failed call or odd answer (a denied call that a check can `skip` isn't one). Node built-ins only.
import { readdirSync, readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { section, table } from './specs.ts';
import { resolveRepo, type SyncDeps, type SyncResult } from './template-sync.ts';

const RULESET = '.github/rulesets/main.json';
const WORKFLOWS = '.github/workflows';
const LABELS = [
  'migration-reviewed',
  'template-sync',
  'conflict-autofix-failed',
  'no-conflict-autofix',
];
/** What `gh` puts after an answer the token may not see. */
const DENIED = /\(HTTP 40[34]\)/;

type Line = [kind: 'ok' | 'fail' | 'skip' | 'info', name: string, detail?: string];
type Rule = { type: string; parameters?: Record<string, unknown> };
type Actor = { actor_type?: string; actor_id?: number | null; bypass_mode?: string };
type Ruleset = {
  name: string;
  conditions?: { ref_name?: { include?: string[]; exclude?: string[] } };
  rules: Rule[];
  bypass_actors?: Actor[];
};
type Summary = { id: number; enforcement: string; target: string };
type Environment = {
  name: string;
  protection_rules: { type: string; reviewers?: unknown[] }[];
  deployment_branch_policy: { custom_branch_policies?: boolean } | null;
};
type Repository = {
  default_branch: string;
  allow_auto_merge?: boolean;
  security_and_analysis?: Record<string, { status?: string } | undefined>;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function expectShape(ok: boolean, path: string): void {
  if (!ok) throw new Error(`gh api ${path} returned an unexpected shape`);
}

/** One GET. Every failure names the call. */
async function get(gh: SyncDeps['gh'], path: string): Promise<unknown> {
  let text: string;
  try {
    text = await gh(['api', path]);
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      throw new Error(`gh not found, cannot call ${path}`, { cause: error });
    }
    throw new Error(`gh api ${path} failed: ${(error as Error).message}`, { cause: error });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`gh api ${path} did not return JSON`);
  }
}

/** `undefined` for HTTP 403 or 404. Only for calls that a cloud thread's token can't make. */
async function unlessDenied<T>(call: Promise<T>): Promise<T | undefined> {
  try {
    return await call;
  } catch (error) {
    if (DENIED.test((error as Error).message)) return undefined;
    throw error;
  }
}

/**
 * Every item of a list, page by page: `--paginate` can stop early in cloud sessions. `key` is where
 * the items are when GitHub answers with an object.
 */
async function list<T>(gh: SyncDeps['gh'], path: string, key?: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const body = await get(gh, `${path}?per_page=100&page=${page}`);
    const batch = key ? (body as Record<string, unknown> | null)?.[key] : body;
    expectShape(Array.isArray(batch) && batch.every(isObject), path);
    items.push(...(batch as T[]));
    if ((batch as T[]).length < 100) return items;
  }
}

/** Does GitHub's value hold everything expected? Extra keys and list order don't matter. */
function matches(want: unknown, got: unknown): boolean {
  if (Array.isArray(want)) {
    if (!Array.isArray(got) || got.length !== want.length) return false;
    const left: unknown[] = [...got];
    return want.every((item) => {
      const i = left.findIndex((other) => matches(item, other));
      return i >= 0 && left.splice(i, 1).length > 0;
    });
  }
  if (!isObject(want)) return want === got;
  return isObject(got) && Object.keys(want).every((key) => matches(want[key], got[key]));
}

/** Whether a ruleset's branch patterns cover the default branch. GitHub allows globs in them. */
function covers({ conditions }: Ruleset, branch: string): boolean {
  const names = ['~DEFAULT_BRANCH', '~ALL'];
  const hit = (patterns?: string[]) =>
    patterns?.some((p) => names.includes(p) || matchesGlob(`refs/heads/${branch}`, p)) ?? false;
  return hit(conditions?.ref_name?.include) && !hit(conditions?.ref_name?.exclude);
}

function problems(want: Ruleset, got: Ruleset): string[] {
  const found: string[] = [];
  for (const { type, parameters = {} } of want.rules) {
    const rule = got.rules.find((r) => r.type === type);
    if (!rule) found.push(`missing rule ${type}`);
    else
      for (const [key, value] of Object.entries(parameters)) {
        if (!matches(value, rule.parameters?.[key])) found.push(`${type} differs in ${key}`);
      }
  }
  for (const actor of got.bypass_actors ?? []) {
    const { actor_type, actor_id, bypass_mode } = actor;
    const listed = want.bypass_actors?.some((other) => matches(other, actor));
    if (!listed) found.push(`unlisted bypass actor ${actor_type} ${actor_id} (${bypass_mode})`);
  }
  return found;
}

async function checkRuleset({ gh, cwd }: SyncDeps, repo: string, branch: string): Promise<Line[]> {
  let want: Ruleset;
  try {
    want = JSON.parse(readFileSync(join(cwd, RULESET), 'utf8')) as Ruleset;
  } catch (error) {
    throw new Error(`cannot read ${RULESET}: ${(error as Error).message}`, { cause: error });
  }
  const sets: { set: Ruleset; found: string[] }[] = [];
  for (const { id, enforcement, target } of await list<Summary>(gh, `${repo}/rulesets`)) {
    if (enforcement !== 'active' || target !== 'branch') continue;
    const path = `${repo}/rulesets/${id}`;
    const set = (await get(gh, path)) as Ruleset;
    const bypass: unknown = set?.bypass_actors ?? [];
    expectShape(Array.isArray(set?.rules) && set.rules.every(isObject), path);
    expectShape(Array.isArray(bypass) && bypass.every(isObject), path);
    if (covers(set, branch)) sets.push({ set, found: problems(want, set) });
  }
  const known = new Set(want.rules.map((r) => r.type));
  const extra = new Set(sets.flatMap(({ set }) => set.rules.map((r) => r.type)));
  const info = [...extra]
    .filter((type) => !known.has(type))
    .map((type): Line => ['info', 'ruleset', `GitHub also has the ${type} rule`]);
  const clean = sets.filter(({ found }) => !found.length);
  if (clean.some(({ set }) => set.bypass_actors)) return [['ok', 'ruleset'], ...info];
  if (clean.length) return [['skip', 'ruleset', 'GitHub did not show bypass_actors'], ...info];
  const why = sets.map(({ set, found }) => `${set.name}: ${found.join(', ')}`).join('; ');
  return [['fail', 'ruleset', why || 'no active ruleset on the default branch'], ...info];
}

function checkSecurity({ security_and_analysis }: Repository): Line[] {
  const checks = [
    ['secret-scanning', 'secret_scanning'],
    ['push-protection', 'secret_scanning_push_protection'],
  ] as const;
  return checks.map(([name, key]): Line => {
    const status = security_and_analysis?.[key]?.status;
    if (status === undefined) return ['skip', name, `GitHub did not show ${key}`];
    return status === 'enabled' ? ['ok', name] : ['fail', name, `is ${status}`];
  });
}

function checkAutoMerge({ allow_auto_merge }: Repository): Line {
  if (allow_auto_merge === undefined) {
    return ['skip', 'auto-merge', 'GitHub did not show allow_auto_merge'];
  }
  return allow_auto_merge ? ['ok', 'auto-merge'] : ['fail', 'auto-merge', 'is off'];
}

/** `fail` naming every problem, else `ok`. */
const verdict = (name: string, found: string[]): Line =>
  found.length ? ['fail', name, found.join(', ')] : ['ok', name];

const unseen = (name: string, what: string): Line => [
  'skip',
  name,
  `the token may not see ${what}`,
];

async function checkCodeql(gh: SyncDeps['gh'], repo: string): Promise<Line> {
  const path = `${repo}/code-scanning/default-setup`;
  const setup = await unlessDenied(get(gh, path));
  if (setup === undefined) return unseen('codeql', 'CodeQL default setup');
  const state = (setup as { state?: unknown } | null)?.state;
  expectShape(typeof state === 'string', path);
  return verdict('codeql', state === 'configured' ? [] : [`default setup is ${state}`]);
}

async function checkLabels(gh: SyncDeps['gh'], repo: string): Promise<Line> {
  const names = (await list<{ name: string }>(gh, `${repo}/labels`)).map((label) => label.name);
  const missing = LABELS.filter((label) => !names.includes(label));
  return verdict(
    'labels',
    missing.map((label) => `no ${label} label`),
  );
}

async function checkWorkflows(gh: SyncDeps['gh'], repo: string, files: string[]): Promise<Line> {
  type Workflow = { path: string; state: string };
  const known = await list<Workflow>(gh, `${repo}/actions/workflows`, 'workflows');
  const found = files.flatMap((file) => {
    const state = known.find(({ path }) => path === `${WORKFLOWS}/${file}`)?.state;
    if (state === 'active') return [];
    return [`${file} is ${state ?? 'unknown to GitHub'}`];
  });
  return verdict('workflows', found);
}

/** The secret names these workflow files read: sorted, unique, without `GITHUB_TOKEN`. */
function secretNames(cwd: string, files: string[]): string[] {
  const text = files.map((file) => readFileSync(join(cwd, WORKFLOWS, file), 'utf8')).join('\n');
  const names = new Set([...text.matchAll(/secrets\.(\w+)/g)].map((match) => match[1]!));
  names.delete('GITHUB_TOKEN');
  return [...names].sort();
}

/** The `production` and `secrets` lines. Only secret names are read. */
async function checkProduction(
  { gh, cwd }: SyncDeps,
  repo: string,
  files: string[],
): Promise<Line[]> {
  const path = `${repo}/environments`;
  const all = await unlessDenied(list<Environment>(gh, path, 'environments'));
  const production = all?.find(({ name }) => name === 'production');
  let environment: Line = unseen('production', 'environments');
  if (production) {
    const { protection_rules: rules, deployment_branch_policy: policy } = production;
    expectShape(Array.isArray(rules), path);
    const found: string[] = [];
    if (!rules.some((r) => r.type === 'required_reviewers' && r.reviewers?.length)) {
      found.push('has no required reviewer');
    }
    // Patterns such as `*` let every branch deploy, as no policy does.
    const patterns = policy?.custom_branch_policies
      ? await unlessDenied(
          list<{ name: string; type?: string }>(
            gh,
            `${path}/production/deployment-branch-policies`,
            'branch_policies',
          ),
        )
      : [];
    const open = patterns?.some(({ name, type }) => type !== 'tag' && /^[*/]+$/.test(name));
    if (!policy || open) found.push('every branch may deploy');
    // GitHub then lets every branch deploy if none has a branch protection rule, and its docs don't
    // say that a ruleset counts as one. The runbook names the branch instead.
    else if (!policy.custom_branch_policies) {
      found.push('is set to protected branches only, which may let every branch deploy');
    }
    environment =
      patterns || found.length
        ? verdict('production', found)
        : unseen('production', 'which branches may deploy');
  } else if (all) {
    environment = ['fail', 'production', 'the environment does not exist'];
  }

  const scopes = [
    {
      scope: 'production',
      secrets: `${path}/production/secrets`,
      from: files.filter((file) => file === 'images.yml'),
      absent: all !== undefined && !production,
    },
    {
      scope: 'the repository',
      secrets: `${repo}/actions/secrets`,
      from: files.filter((file) => file !== 'images.yml'),
      absent: false,
    },
  ];
  const missing: string[] = [];
  const denied: string[] = [];
  for (const { scope, secrets, from, absent } of scopes) {
    const have = absent ? [] : await unlessDenied(list<{ name: string }>(gh, secrets, 'secrets'));
    if (!have) denied.push(scope);
    else
      for (const name of secretNames(cwd, from)) {
        if (!have.some((s) => s.name === name)) missing.push(`${scope} has no ${name}`);
      }
  }
  const secrets =
    !missing.length && denied.length
      ? unseen('secrets', `the secrets of ${denied.join(' and ')}`)
      : verdict('secrets', missing);
  return [environment, secrets];
}

/** One line per row under "Pending live procedures" in the ledger. */
function pendingProcedures(cwd: string): Line[] {
  const ledger = readFileSync(join(cwd, 'docs/setup.md'), 'utf8');
  return table(section(ledger, 'Pending live procedures')).map((row): Line => {
    const spec = row['Spec']?.replaceAll('`', '');
    return ['info', 'live-procedures', `${spec} ${row['Criterion']}`];
  });
}

async function check(argv: string[], deps: SyncDeps): Promise<Line[]> {
  const [flag, value, ...rest] = argv;
  if (flag !== undefined && flag !== '--repo') throw new Error(`unknown argument "${flag}"`);
  if (rest.length) throw new Error(`unknown argument "${rest[0]}"`);
  if (flag && (!value || value.startsWith('--'))) {
    throw new Error('--repo needs one value, owner/name');
  }
  const repo = `repos/${resolveRepo(value, deps)}`;
  const repository = (await get(deps.gh, repo)) as Repository;
  expectShape(typeof repository?.default_branch === 'string', repo);
  const files = readdirSync(join(deps.cwd, WORKFLOWS)).filter((file) => /\.ya?ml$/.test(file));
  return [
    ...(await checkRuleset(deps, repo, repository.default_branch)),
    ...checkSecurity(repository),
    checkAutoMerge(repository),
    await checkCodeql(deps.gh, repo),
    await checkLabels(deps.gh, repo),
    await checkWorkflows(deps.gh, repo, files.sort()),
    ...(await checkProduction(deps, repo, files)),
    ...pendingProcedures(deps.cwd),
  ];
}

/** Runs the command. Any error is one `setup-check:` line on stderr, no stdout, and exit 2. */
export async function run(argv: string[], deps: SyncDeps): Promise<SyncResult> {
  try {
    // Built only once every call has answered, so a failed call leaves stdout empty.
    const lines = await check(argv, deps);
    const count = (kind: Line[0]) => lines.filter(([k]) => k === kind).length;
    const summary = (['ok', 'fail', 'skip', 'info'] as const).map((k) => `${count(k)} ${k}`);
    const stdout = lines
      .map(([kind, name, detail]) => `${kind} ${name}${detail ? `: ${detail}` : ''}\n`)
      .join('');
    return {
      code: count('fail') ? 1 : 0,
      stdout: `${stdout}setup-check: ${summary.join(', ')}\n`,
      stderr: '',
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: 2, stdout: '', stderr: `setup-check: ${message.split('\n')[0]}\n` };
  }
}
