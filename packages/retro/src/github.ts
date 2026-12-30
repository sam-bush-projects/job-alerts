import type { Gh } from './cli.ts';
import { isOwnCiRun, type PrData } from './collect.ts';

interface RestPull {
  number: number;
  title: string;
  html_url: string;
  merged_at: string | null;
  head: { ref: string };
}
interface RestCommit {
  sha: string;
  commit: { message: string; author: { name?: string; email: string } | null };
  parents: unknown[];
}
interface RestComment {
  user: { login: string } | null;
  body: string;
}
interface RestFile {
  filename: string;
  additions: number;
  deletions: number;
}
interface RestRun {
  id: number;
  run_attempt?: number;
  name: string;
  conclusion: string | null;
  head_sha?: string;
}

const PAGE_SIZE = 100;

/**
 * Every item of a REST list, one GET per page. No `--paginate`: it can stop after the first page
 * in a cloud thread. `key` names the array in a response that wraps it in an object.
 */
async function list<T>(gh: Gh, path: string, key?: string): Promise<T[]> {
  const items: T[] = [];
  const query = path.includes('?') ? '&' : '?';
  for (let page = 1; ; page++) {
    const url = `repos/{owner}/{repo}/${path}${query}per_page=${PAGE_SIZE}&page=${page}`;
    const body: unknown = JSON.parse(await gh(['api', url]));
    const batch = (key ? (body as Record<string, unknown>)[key] : body) as T[];
    items.push(...batch);
    if (batch.length < PAGE_SIZE) return items;
  }
}

const toRun = (r: RestRun): PrData['runs'][number] => ({
  workflowName: r.name,
  conclusion: r.conclusion ?? '',
  ...(r.head_sha ? { headSha: r.head_sha } : {}),
});

/**
 * The attempts that later ones replaced: the run list holds only the last. Read only for runs that
 * count, because each attempt is one more request.
 */
async function earlierAttempts(gh: Gh, runs: RestRun[], oids: Set<string>): Promise<RestRun[]> {
  const attempts: RestRun[] = [];
  for (const run of runs.filter((r) => isOwnCiRun(toRun(r), oids))) {
    for (let attempt = 1; attempt < (run.run_attempt ?? 1); attempt++) {
      const url = `repos/{owner}/{repo}/actions/runs/${run.id}/attempts/${attempt}`;
      attempts.push(JSON.parse(await gh(['api', url])) as RestRun);
    }
  }
  return attempts;
}

/** The PRs merged from `since` to `until` (UTC dates, both included). */
export async function readMergedPrs(gh: Gh, since: string, until: string): Promise<PrData[]> {
  const prs: PrData[] = [];
  for (const pull of await list<RestPull>(gh, 'pulls?state=closed')) {
    const mergedAt = pull.merged_at;
    if (!mergedAt || mergedAt.slice(0, 10) < since || mergedAt.slice(0, 10) > until) continue;

    const commits = await list<RestCommit>(gh, `pulls/${pull.number}/commits`);
    const comments = await list<RestComment>(gh, `issues/${pull.number}/comments`);
    const files = await list<RestFile>(gh, `pulls/${pull.number}/files`);
    const branch = encodeURIComponent(pull.head.ref);
    const runs = await list<RestRun>(gh, `actions/runs?branch=${branch}`, 'workflow_runs');

    const oids = new Set(commits.map((c) => c.sha));
    const earlier = await earlierAttempts(gh, runs, oids);

    prs.push({
      number: pull.number,
      title: pull.title,
      url: pull.html_url,
      mergedAt,
      headRefName: pull.head.ref,
      commits: commits.map(({ sha, commit, parents }) => {
        const [headline = '', ...body] = commit.message.split('\n');
        return {
          oid: sha,
          messageHeadline: headline,
          messageBody: body.join('\n').trim(),
          parents: parents.length,
          authors: commit.author ? [commit.author] : [],
        };
      }),
      comments: comments.map((c) => ({ author: c.user?.login ?? '', body: c.body })),
      runs: [...runs, ...earlier].map(toRun),
      files: files.map((f) => ({
        path: f.filename,
        additions: f.additions,
        deletions: f.deletions,
      })),
    });
  }
  return prs;
}
