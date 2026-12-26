// Agent queueing (`docs/specs/agent-queue.md`): `pnpm pr:queue <n> [--repo owner/name]` reads a PR
// through `gh api` and, only if it meets every condition, turns on auto-merge for it, which adds it
// to the merge queue. The call is GraphQL, pinned to the head commit it checked; when cloud
// sessions refuse that (HTTP 403), it reads the head commit again and uses `ccr/auto_merge`.
// Its `review` and `review-verdicts` checks must have passed, not only been skipped
// (`docs/specs/review-verdicts.md`), except on a Dependabot PR that has neither.
// Exit 0: queued, or already queued. Exit 1: one `pr-queue: not queued:` line per failed condition,
// or for a head commit that changed. Exit 2: bad arguments, a `gh` error, an unexpected response or
// unknown mergeability. Node built-ins only.
import { resolveRepo, type SyncDeps, type SyncResult } from './template-sync.ts';

const PAGE_SIZE = 100;
/** Conclusions of a finished check run that do not block. */
const PASSED = new Set(['success', 'neutral', 'skipped']);
/** The app id of GitHub Actions. */
const ACTIONS = 15368;
/** Checks that need a `success` run from GitHub Actions, and how to start one. */
const MUST_PASS = new Map([
  ['review', 'mark the PR draft and ready again'],
  ['review-verdicts', 'edit the PR description'],
]);
const MUTATION = `mutation($id: ID!, $oid: GitObjectID!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $id, expectedHeadOid: $oid }) {
    pullRequest { number }
  }
}`;

type Repo = { full_name: string; default_branch: string };
export type Pull = {
  node_id: string;
  state: string;
  draft: boolean;
  mergeable: boolean | null;
  auto_merge?: object | null;
  user?: { login: string } | null;
  head: { sha: string; repo: Repo | null };
  base: { ref: string; repo: Repo };
};
export type Rule = {
  type: string;
  parameters?: {
    required_approving_review_count?: number;
    require_code_owner_review?: boolean;
    require_last_push_approval?: boolean;
    required_reviewers?: { minimum_approvals: number }[];
    required_status_checks?: { context: string; integration_id?: number | null }[];
    code_scanning_tools?: { tool: string }[];
    merge_method?: string;
  };
};
export type CheckRun = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  app: { id: number } | null;
};
export type Status = { context: string; state: string };
export type PullState = { pr: Pull; rules: Rule[]; runs: CheckRun[]; statuses: Status[] };

function mustPass({ name, app }: CheckRun): boolean {
  return app?.id === ACTIONS && MUST_PASS.has(name);
}

/** True if the rule makes a PR wait for an approving review. */
function needsApproval({ type, parameters: p }: Rule): boolean {
  if (type !== 'pull_request') return false;
  return Boolean(
    p?.required_approving_review_count ||
    p?.require_code_owner_review ||
    p?.require_last_push_approval ||
    p?.required_reviewers?.some((reviewer) => reviewer.minimum_approvals > 0),
  );
}

/** Checks and commit statuses that have not passed, and required ones that are missing. */
function checkReasons({ pr, rules, runs, statuses }: PullState): string[] {
  // Only the newest run (highest id) of the same name and app counts.
  const newest = new Map<string, CheckRun>();
  // A skipped run of these checks says nothing, and must not hide an older red one.
  const counted = runs.filter((run) => !(mustPass(run) && run.conclusion === 'skipped'));
  for (const run of counted) {
    const key = JSON.stringify([run.app?.id, run.name]);
    if (run.id > (newest.get(key)?.id ?? -1)) newest.set(key, run);
  }
  const reasons: string[] = [];
  for (const run of newest.values()) {
    const { name, status, conclusion } = run;
    const passed = mustPass(run) ? conclusion === 'success' : PASSED.has(conclusion ?? '');
    if (status !== 'completed') reasons.push(`check "${name}" has not finished`);
    else if (!passed) reasons.push(`check "${name}" finished as ${conclusion}`);
  }
  // Dependabot PRs get no secrets, and `review-verdicts` skips them.
  if (pr.user?.login !== 'dependabot[bot]') {
    for (const [name, start] of MUST_PASS) {
      if (!counted.some((run) => mustPass(run) && run.name === name)) {
        reasons.push(`check "${name}" has no run that was not skipped; ${start}`);
      }
    }
  }
  for (const { context, state } of statuses) {
    if (state !== 'success') reasons.push(`commit status "${context}" is ${state}`);
  }
  const required = rules
    .filter((rule) => rule.type === 'required_status_checks')
    .flatMap((rule) => rule.parameters?.required_status_checks ?? []);
  for (const { context, integration_id: app } of required) {
    // With no app named, any app's check or a commit status will do.
    const anyApp = app === null || app === undefined;
    const ran = runs.some((run) => run.name === context && (anyApp || run.app?.id === app));
    if (!ran && !(anyApp && statuses.some((s) => s.context === context))) {
      reasons.push(`required check "${context}" is missing`);
    }
  }
  // A code scanning tool reports as a check named after it.
  const tools = rules
    .filter((rule) => rule.type === 'code_scanning')
    .flatMap((rule) => rule.parameters?.code_scanning_tools ?? []);
  for (const { tool } of tools) {
    if (!runs.some((run) => run.name === tool)) reasons.push(`check "${tool}" is missing`);
  }
  return reasons;
}

/** Why the PR may not be queued; empty when nothing known stands in the way. */
export function notReadyReasons(state: PullState): string[] {
  const { pr, rules } = state;
  const reasons: string[] = [];
  if (pr.state !== 'open') reasons.push('the PR is closed');
  if (pr.draft) reasons.push('the PR is a draft');
  // `head.repo` is null when the fork was deleted.
  if (pr.head.repo?.full_name !== pr.base.repo.full_name) reasons.push('the PR is from a fork');
  if (pr.base.ref !== pr.base.repo.default_branch) {
    reasons.push(`the PR targets ${pr.base.ref}, not the default branch`);
  }
  // Without a queue, the same call could merge the PR directly.
  if (!rules.some((rule) => rule.type === 'merge_queue')) {
    reasons.push('the default branch has no merge_queue rule');
  }
  if (rules.some(needsApproval)) {
    reasons.push('the branch rules require an approving review, which pr:queue cannot count');
  }
  if (pr.state === 'open' && pr.mergeable === false) {
    reasons.push('the PR has a conflict with its base');
  }
  return [...reasons, ...checkReasons(state)];
}

/** Throws unless the response has the shape the rule relies on. */
function expectShape(ok: boolean, path: string): void {
  if (!ok) throw new Error(`unexpected response from ${path}`);
}

async function read(gh: SyncDeps['gh'], path: string): Promise<unknown> {
  return JSON.parse(await gh(['api', path]));
}

async function readPull(gh: SyncDeps['gh'], path: string): Promise<Pull> {
  const pr = (await read(gh, path)) as Pull;
  expectShape(
    typeof pr.node_id === 'string' &&
      typeof pr.state === 'string' &&
      typeof pr.draft === 'boolean' &&
      typeof pr.head.sha === 'string' &&
      typeof pr.base.ref === 'string' &&
      typeof pr.base.repo.full_name === 'string' &&
      typeof pr.base.repo.default_branch === 'string',
    path,
  );
  return pr;
}

/**
 * Every item of a list, page by page until a short one. Not `gh --paginate`, which can stop early
 * in cloud sessions. `field` is the list's key when the response is an object.
 */
async function list<T>(
  gh: SyncDeps['gh'],
  path: string,
  isItem: (item: T) => boolean,
  field?: string,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const body = await read(gh, `${path}?per_page=${PAGE_SIZE}&page=${page}`);
    const batch = field ? (body as Record<string, unknown>)[field] : body;
    expectShape(Array.isArray(batch) && (batch as T[]).every(isItem), path);
    items.push(...(batch as T[]));
    if ((batch as T[]).length < PAGE_SIZE) {
      // A cut-off list could hide a failed check.
      expectShape(!field || items.length >= (body as { total_count: number }).total_count, path);
      return items;
    }
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** No queue call was made, so the PR page has nothing to show. */
class NotSentError extends Error {}

/** Turns on auto-merge. Throws unless the call is known to have worked. */
async function turnOnAutoMerge(
  gh: SyncDeps['gh'],
  path: string,
  pr: Pull,
  method: string | undefined,
): Promise<void> {
  // No merge method: the queue sets it.
  const fields = [`query=${MUTATION}`, `id=${pr.node_id}`, `oid=${pr.head.sha}`];
  let response: string;
  try {
    response = await gh(['api', 'graphql', ...fields.flatMap((f) => ['-f', f])]);
  } catch (refused) {
    // Cloud sessions refuse GraphQL. Only `gh` failing counts, not text in a response body.
    if (!errorText(refused).includes('(HTTP 403)')) throw refused;
    // This route takes no head commit, so read it again first.
    const now = await readPull(gh, path).catch(() => null);
    if (now?.head.sha !== pr.head.sha) throw refused;
    if (!method)
      throw new NotSentError('the merge_queue rule names no merge method', { cause: refused });
    const field = `merge_method=${method.toLowerCase()}`;
    await gh(['api', '-X', 'PUT', `${path}/ccr/auto_merge`, '-f', field]);
    return;
  }
  const body = JSON.parse(response) as {
    data?: { enablePullRequestAutoMerge?: { pullRequest?: { number?: number } } };
    errors?: { message: string }[];
  };
  // GraphQL can report errors in a response that exits 0.
  if (body.errors?.length) throw new Error(body.errors[0]?.message);
  const queued = body.data?.enablePullRequestAutoMerge?.pullRequest?.number;
  expectShape(path.endsWith(`/${queued}`), 'graphql');
}

function alreadyQueued(number: string): { code: number; stdout: string } {
  return { code: 0, stdout: `pr-queue: #${number} is already queued or set to queue\n` };
}

/** The one write, and what to say when it fails. */
async function enqueue(
  gh: SyncDeps['gh'],
  path: string,
  number: string,
  pr: Pull,
  method: string | undefined,
): Promise<{ code: number; stdout: string }> {
  try {
    await turnOnAutoMerge(gh, path, pr, method);
  } catch (error) {
    if (error instanceof NotSentError) throw error;
    const message = errorText(error);
    if (/already.*queue/is.test(message)) return alreadyQueued(number);
    // After a 5xx the call may have worked, so "not queued" could be false.
    const moved =
      !/\(HTTP 5\d\d\)/.test(message) &&
      (await readPull(gh, path).then(
        (now) => now.head.sha !== pr.head.sha,
        () => false,
      ));
    if (moved) {
      return { code: 1, stdout: 'pr-queue: not queued: head commit changed while checking\n' };
    }
    throw new Error(`queueing #${number} failed, check the PR page: ${message}`, { cause: error });
  }
  return { code: 0, stdout: `pr-queue: queued #${number} at ${pr.head.sha.slice(0, 7)}\n` };
}

async function queue(argv: string[], deps: SyncDeps): Promise<{ code: number; stdout: string }> {
  const [number = '', flag, value, ...rest] = argv;
  if (!/^[1-9]\d*$/.test(number) || rest.length || (flag !== undefined && flag !== '--repo')) {
    throw new Error('usage: pr:queue <n> [--repo owner/name]');
  }
  if (flag && !value) throw new Error('--repo needs a value');
  const repo = `repos/${resolveRepo(value, deps)}`;

  const { gh } = deps;
  const path = `${repo}/pulls/${number}`;
  const pr = await readPull(gh, path);
  const branch = pr.base.repo.default_branch.split('/').map(encodeURIComponent).join('/');
  const commit = `${repo}/commits/${pr.head.sha}`;
  const rules = await list<Rule>(gh, `${repo}/rules/branches/${branch}`, (r) => !!r.type);
  const reasons = notReadyReasons({
    pr,
    rules,
    runs: await list<CheckRun>(
      gh,
      `${commit}/check-runs`,
      (r) => typeof r.id === 'number' && !!r.name && !!r.status,
      'check_runs',
    ),
    statuses: await list<Status>(
      gh,
      `${commit}/status`,
      (s) => !!s.context && !!s.state,
      'statuses',
    ),
  });
  if (reasons.length) {
    const lines = reasons.map((reason) => `pr-queue: not queued: ${reason}\n`);
    if (pr.auto_merge) lines.push('pr-queue: auto-merge is already on; a human must turn it off\n');
    return { code: 1, stdout: lines.join('') };
  }
  if (pr.mergeable !== true) {
    throw new Error('GitHub has not worked out yet whether the PR conflicts; try again');
  }
  if (pr.auto_merge) return alreadyQueued(number);
  const method = rules.find((rule) => rule.type === 'merge_queue')?.parameters?.merge_method;
  return enqueue(gh, path, number, pr, method);
}

/** Runs the command. Any error is one `pr-queue:` line on stderr and exit 2. */
export async function run(argv: string[], deps: SyncDeps): Promise<SyncResult> {
  try {
    return { ...(await queue(argv, deps)), stderr: '' };
  } catch (error) {
    const message = errorText(error);
    return { code: 2, stdout: '', stderr: `pr-queue: ${message.replace(/\s+/g, ' ').trim()}\n` };
  }
}
