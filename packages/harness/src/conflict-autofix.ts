// `node packages/harness/src/bin/conflict-autofix.ts --list [--only <n>] < prs.json`
// (docs/specs/conflict-autofix.md): the open PRs that conflict with origin/main and may be fixed,
// as JSON on stdout. Stdin is GitHub's list of open PRs, each head fetched as origin/pr/<n>.
// Changes no file or ref. Node built-ins only.
import { MergeTreeError, conflictPaths, failure, git, requireMergeTree } from './merge-tree.ts';

export interface ConflictAutofixResult {
  stdout: string;
  stderr: string;
  code: 0 | 2;
}

interface PullRequest {
  number: number;
  draft: boolean;
  auto_merge: object | null;
  user: { login: string } | null;
  labels: { name: string }[];
  head: { ref: string; repo: { full_name: string } | null };
  base: { repo: { full_name: string } };
}

const USAGE = 'usage: conflict-autofix --list [--only <n>] < prs.json';
const MAX_PRS = 5;
const BASE = 'refs/remotes/origin/main';
const SKIP_LABELS = ['conflict-autofix-failed', 'no-conflict-autofix'];
const SAFE_BRANCH = /^(?!refs\/|-)[A-Za-z0-9._/-]+$/;

/** Runs `conflict-autofix` with `args` in `cwd`; `input` is what came on stdin. */
export function conflictAutofix(args: string[], cwd: string, input: string): ConflictAutofixResult {
  try {
    return list(args, cwd, input);
  } catch (error) {
    if (!(error instanceof MergeTreeError)) throw error;
    const reason = error.message.replace(/\s*\n\s*/g, ' ');
    return { stdout: '', stderr: `conflict-autofix: ${reason}\n`, code: 2 };
  }
}

const hasRef = (cwd: string, ref: string) =>
  git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status === 0;

/** Do `ref` and main have a commit in common? */
function related(cwd: string, ref: string): boolean {
  const res = git(cwd, ['merge-base', BASE, ref]);
  if (res.status > 1) throw failure('merge-base', res);
  return res.status === 0;
}

function isPullRequest(value: unknown): boolean {
  const pr = value as Partial<PullRequest> | null;
  return (
    Number.isSafeInteger(pr?.number) &&
    Number(pr?.number) > 0 &&
    typeof pr?.head?.ref === 'string' &&
    typeof pr.base?.repo?.full_name === 'string' &&
    typeof pr.draft === 'boolean' &&
    typeof pr.auto_merge === 'object' &&
    Array.isArray(pr.labels) &&
    pr.labels.every((label: { name?: unknown } | null) => typeof label?.name === 'string')
  );
}

/** GitHub's list of pull requests, oldest first. */
function parsePrs(input: string): PullRequest[] {
  let prs: unknown;
  try {
    prs = JSON.parse(input);
  } catch {
    // Reported below, like any other input of the wrong shape.
  }
  if (!Array.isArray(prs) || !prs.every(isPullRequest)) {
    throw new MergeTreeError("stdin is not GitHub's list of pull requests");
  }
  return (prs as PullRequest[]).sort((a, b) => a.number - b.number);
}

function skipReason(pr: PullRequest, only: number | undefined): string | null {
  if (only !== undefined && pr.number !== only) return `not PR ${only}`;
  // head.repo is null when the fork is deleted.
  if (pr.head.repo?.full_name !== pr.base.repo.full_name) return 'from a fork';
  if (pr.user?.login === 'dependabot[bot]') return 'by Dependabot';
  if (pr.draft && only === undefined) return 'draft';
  if (pr.auto_merge) return 'auto-merge is on';
  const label = pr.labels.find(({ name }) => SKIP_LABELS.includes(name));
  if (label) return `labelled ${label.name}`;
  if (!SAFE_BRANCH.test(pr.head.ref)) return 'unsafe branch name';
  return null;
}

function list(args: string[], cwd: string, input: string): ConflictAutofixResult {
  const [mode, flag, value, ...rest] = args;
  const onlyGiven = flag === '--only' && /^[1-9]\d*$/.test(value ?? '');
  if (mode !== '--list' || (flag !== undefined && !onlyGiven) || rest.length > 0) {
    throw new MergeTreeError(USAGE);
  }
  const only = onlyGiven ? Number(value) : undefined;
  requireMergeTree(cwd);
  if (!hasRef(cwd, BASE)) throw new MergeTreeError(`missing ref ${BASE}`);

  const prs = parsePrs(input);
  // Held back until the end, so an error prints exactly one line.
  const notes: string[] = [];
  if (only !== undefined && !prs.some((pr) => pr.number === only)) {
    notes.push(`PR ${only} skipped: not in the list of open PRs`);
  }
  const found: { number: number; branch: string; files: string[] }[] = [];
  for (const pr of prs) {
    const { number } = pr;
    const reason = skipReason(pr, only);
    if (reason) {
      notes.push(`PR ${number} skipped: ${reason}`);
      continue;
    }
    // merge-tree also exits 1, "conflicts", for an unknown ref, so check it first.
    const ref = `refs/remotes/origin/pr/${number}`;
    if (!hasRef(cwd, ref)) throw new MergeTreeError(`missing ref ${ref}`);
    if (!related(cwd, ref)) {
      notes.push(`PR ${number} skipped: no history in common with main`);
      continue;
    }
    const files = conflictPaths(cwd, BASE, ref);
    if (files) found.push({ number, branch: pr.head.ref, files });
  }
  const left = found.length - MAX_PRS;
  if (left > 0) notes.push(`${left} more conflicting PRs left for the next run`);
  return {
    stdout: `${JSON.stringify(found.slice(0, MAX_PRS))}\n`,
    stderr: notes.map((note) => `conflict-autofix: ${note}\n`).join(''),
    code: 0,
  };
}
