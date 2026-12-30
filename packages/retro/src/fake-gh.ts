/**
 * A fake `gh` for the collector's tests. It answers `gh api <path>` with REST-shaped JSON, one page
 * at a time. Anything else throws: another command, any flag (so no write, field or `--paginate`),
 * or a list request without `per_page=100` and a page number. One attempt of a run
 * (`actions/runs/<id>/attempts/<k>`) is a single object, so it takes no query.
 */
export interface RestPull {
  number: number;
  title: string;
  html_url: string;
  merged_at: string | null;
  head: { ref: string };
}
export interface RestCommit {
  sha: string;
  commit: { message: string; author: { name: string; email: string } };
  parents: { sha: string }[];
}
export interface RestComment {
  user: { login: string };
  body: string;
}
export interface RestFile {
  filename: string;
  additions: number;
  deletions: number;
}
export interface RestRun {
  name: string;
  conclusion: string;
  head_branch: string;
  head_sha?: string | undefined;
  /** Defaulted in the run list, as GitHub always sends both. */
  id?: number;
  run_attempt?: number;
}

export interface FakeData {
  pulls: RestPull[];
  /** Keyed by PR number; a PR without an entry has an empty list. */
  commits?: Record<number, RestCommit[]>;
  comments?: Record<number, RestComment[]>;
  files?: Record<number, RestFile[]>;
  /** The run list: each run once, as its last attempt. */
  runs?: RestRun[];
  /** Earlier attempts of runs, found by `id` and `run_attempt`. */
  attempts?: RestRun[];
}

export type ListName = 'pulls' | 'commits' | 'comments' | 'files' | 'runs' | 'attempts';
export interface FakeRequest {
  list: ListName;
  /** The PR number, for commits, comments and files (otherwise NaN). */
  pr: number;
  params: URLSearchParams;
  /** The run and the attempt number, for attempts only. */
  runId?: number;
  attempt?: number;
}

export const restPull = (
  number: number,
  overrides: { title?: string; mergedAt?: string | null; ref?: string } = {},
): RestPull => {
  return {
    number,
    title: overrides.title ?? `feat: change ${number}`,
    html_url: `https://github.com/o/r/pull/${number}`,
    merged_at: overrides.mergedAt === undefined ? '2026-12-23T10:00:00Z' : overrides.mergedAt,
    head: { ref: overrides.ref ?? `feat/pr-${number}` },
  };
};

export const restCommit = (
  sha: string,
  message = `feat: ${sha}`,
  email = 'noreply@anthropic.com',
): RestCommit => ({
  sha,
  commit: { message, author: { name: 'Someone', email } },
  parents: [{ sha: `parent-of-${sha}` }],
});

const LISTS: [RegExp, ListName][] = [
  [/^pulls$/, 'pulls'],
  [/^pulls\/(\d+)\/commits$/, 'commits'],
  [/^issues\/(\d+)\/comments$/, 'comments'],
  [/^pulls\/(\d+)\/files$/, 'files'],
  [/^actions\/runs$/, 'runs'],
];

function parse(args: string[]): FakeRequest {
  const [command, url = '', ...flags] = args;
  const [path = '', query] = url.split('?');
  const params = new URLSearchParams(query);
  const one = /^repos\/\{owner\}\/\{repo\}\/actions\/runs\/(\d+)\/attempts\/([1-9]\d*)$/.exec(url);
  if (command === 'api' && flags.length === 0 && one) {
    return { list: 'attempts', pr: NaN, params, runId: Number(one[1]), attempt: Number(one[2]) };
  }
  const paged = params.get('per_page') === '100' && /^[1-9]\d*$/.test(params.get('page') ?? '');
  if (command === 'api' && flags.length === 0 && paged) {
    for (const [pattern, list] of LISTS) {
      const match = pattern.exec(path.replace('repos/{owner}/{repo}/', ''));
      if (match) return { list, pr: Number(match[1]), params };
    }
  }
  throw new Error(`unexpected gh call: ${args.join(' ')}`);
}

const runList = (data: FakeData): RestRun[] =>
  (data.runs ?? []).map((r, i) => ({ id: 1_000_000 + i, run_attempt: 1, ...r }));

/** GitHub serves every attempt of a run by number, the last one included. */
function oneAttempt(data: FakeData, { runId, attempt }: FakeRequest): RestRun {
  const found = [...(data.attempts ?? []), ...runList(data)].find(
    (r) => r.id === runId && r.run_attempt === attempt,
  );
  if (!found) throw new Error(`HTTP 404 from the fake (run ${runId}, attempt ${attempt})`);
  return found;
}

function items(data: FakeData, { list, pr, params }: FakeRequest): unknown[] {
  if (list === 'runs') {
    return runList(data).filter((r) => r.head_branch === params.get('branch'));
  }
  // GitHub lists only open PRs unless asked otherwise.
  if (list === 'pulls') return params.get('state') === 'closed' ? data.pulls : [];
  if (list === 'attempts') return []; // One object, not a list: see oneAttempt.
  return data[list]?.[pr] ?? [];
}

/** `fail` picks the requests that error, as a refused or broken `gh api` call would. */
export function fakeGh(data: FakeData, fail: (request: FakeRequest) => boolean = () => false) {
  const calls: string[][] = [];
  const requests: FakeRequest[] = [];
  const gh = async (args: string[]): Promise<string> => {
    calls.push(args);
    const request = parse(args);
    requests.push(request);
    if (fail(request)) throw new Error(`HTTP 502 from the fake (${request.list})`);
    if (request.list === 'attempts') return JSON.stringify(oneAttempt(data, request));
    const page = Number(request.params.get('page'));
    const slice = items(data, request).slice((page - 1) * 100, page * 100);
    return JSON.stringify(request.list === 'runs' ? { workflow_runs: slice } : slice);
  };
  return { gh, calls, requests };
}
