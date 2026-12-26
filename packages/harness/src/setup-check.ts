// `pnpm setup:check` (docs/specs/setup-check.md): compares GitHub's settings with what the repo
// expects; docs/setup.md says how to fix each `fail`. Read-only: `gh api` GET calls only. Run by
// `src/bin/setup-check.ts`. Exit 0: nothing fails. 1: a `fail` line. 2: bad arguments, or any
// failed call or odd answer. Node built-ins only.
import { readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { resolveRepo, type SyncDeps, type SyncResult } from './template-sync.ts';

const RULESET = '.github/rulesets/main.json';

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

/** Every item of a list, page by page: `--paginate` can stop early in cloud sessions. */
async function list<T>(gh: SyncDeps['gh'], path: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const batch = await get(gh, `${path}?per_page=100&page=${page}`);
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
  const want = JSON.parse(readFileSync(join(cwd, RULESET), 'utf8')) as Ruleset;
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

async function check(argv: string[], deps: SyncDeps): Promise<Line[]> {
  const [flag, value, ...rest] = argv;
  if (flag !== undefined && flag !== '--repo') throw new Error(`unknown argument "${flag}"`);
  if (flag && (!value || value.startsWith('--') || rest.length)) {
    throw new Error('--repo needs one value, owner/name');
  }
  const repo = `repos/${resolveRepo(value, deps)}`;
  const repository = (await get(deps.gh, repo)) as Repository;
  expectShape(typeof repository?.default_branch === 'string', repo);
  return [
    ...(await checkRuleset(deps, repo, repository.default_branch)),
    ...checkSecurity(repository),
    checkAutoMerge(repository),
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
