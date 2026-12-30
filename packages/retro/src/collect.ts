import { prCoreLines } from './core-lines.ts';

export interface PrCommit {
  oid: string;
  messageHeadline: string;
  messageBody: string;
  /** Parent count. */
  parents?: number;
  /** The commit's git author (the REST commit list gives one). */
  authors?: { name?: string; email: string; login?: string }[];
}

export interface PrData {
  number: number;
  title: string;
  url: string;
  mergedAt: string;
  headRefName: string;
  commits: PrCommit[];
  comments: { author: string; body: string }[];
  runs: { workflowName: string; conclusion: string; headSha?: string }[];
  /** Per-file stats from the PR's file list. */
  files?: { path: string; additions: number; deletions: number }[];
}

export type Flag =
  'human-commits' | 'blocking-review' | 'ci-failures' | 'fix-follow-up' | 'limit-hit';

export interface PrSummary {
  number: number;
  title: string;
  url: string;
  agentCommits: number;
  humanCommits: number;
  reviewRounds: number;
  blockingRounds: number;
  ciFailures: number;
  /** Core lines changed (additions plus deletions), or '?' without file stats. */
  coreLines: number | '?';
  flags: Flag[];
}

/** Author emails that mark an agent commit (docs/specs/agent-commits.md). Compared ignoring case. */
export const AGENT_AUTHORS = ['noreply@anthropic.com'];

/** An agent commit has an agent author email, or the old `Co-Authored-By: Claude` trailer. */
function isAgentCommit(commit: PrCommit): boolean {
  const agents = new Set(AGENT_AUTHORS.map((e) => e.toLowerCase()));
  return (
    (commit.authors ?? []).some((a) => agents.has(a.email.toLowerCase())) ||
    /co-authored-by:\s*claude/i.test(commit.messageBody)
  );
}

const REVIEW_BOT = 'github-actions';
const normalizeLogin = (login: string): string => login.replace(/\[bot\]$/, '');
const CI_WORKFLOWS = new Set(['CI', 'PR review']);

const MERGE_HEADLINES = [
  'Merge branch ',
  'Merge remote-tracking branch ',
  'Merge pull request ',
  'Merge commit ',
];

/** A merge commit has 2 or more parents (missing = 1), or a headline git writes for merges. */
function isMerge(commit: PrCommit): boolean {
  return (
    (commit.parents ?? 1) >= 2 || MERGE_HEADLINES.some((p) => commit.messageHeadline.startsWith(p))
  );
}

/** A branch name can be reused by later PRs, so only CI runs on the PR's own commits count. */
export function isOwnCiRun(run: PrData['runs'][number], oids: ReadonlySet<string>): boolean {
  return CI_WORKFLOWS.has(run.workflowName) && run.headSha !== undefined && oids.has(run.headSha);
}

export function summarizePr(pr: PrData): PrSummary {
  const commits = pr.commits.filter((c) => !isMerge(c));
  const agentCommits = commits.filter(isAgentCommit).length;
  const humanCommits = commits.length - agentCommits;

  const rounds = pr.comments.filter(
    (c) => normalizeLogin(c.author) === REVIEW_BOT && c.body.startsWith('## Review:'),
  );
  const blockingRounds = rounds.filter((c) =>
    c.body.toLowerCase().includes('**verdict:** changes requested'),
  ).length;

  const oids = new Set(pr.commits.map((c) => c.oid));
  const ciFailures = pr.runs.filter(
    (r) => r.conclusion === 'failure' && isOwnCiRun(r, oids),
  ).length;

  const flags: Flag[] = [];
  if (humanCommits > 0) flags.push('human-commits');
  if (blockingRounds > 0) flags.push('blocking-review');
  if (ciFailures > 0) flags.push('ci-failures');
  if (/^fix(\(|!|:)/i.test(pr.title)) flags.push('fix-follow-up');
  if (blockingRounds >= 2 || ciFailures >= 2) flags.push('limit-hit');

  return {
    number: pr.number,
    title: pr.title,
    url: pr.url,
    agentCommits,
    humanCommits,
    reviewRounds: rounds.length,
    blockingRounds,
    ciFailures,
    coreLines: prCoreLines(pr.files),
    flags,
  };
}

// Escape backslashes first, so a title's own `\|` can't end the cell.
const cell = (text: string): string =>
  text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ');

/** Every count column added up. A PR with `?` core lines is left out of that sum. */
function totalsLine(prs: PrSummary[]): string {
  const sum = (count: (p: PrSummary) => number): number => prs.reduce((n, p) => n + count(p), 0);
  return `Totals: ${sum((p) => p.agentCommits)} agent commits, ${sum((p) => p.humanCommits)} human commits, ${sum((p) => p.reviewRounds)} review rounds (${sum((p) => p.blockingRounds)} blocking), ${sum((p) => p.ciFailures)} CI failures, ${sum((p) => (p.coreLines === '?' ? 0 : p.coreLines))} core lines.`;
}

export function renderSummary(prs: PrSummary[], range: { since: string; until: string }): string {
  const flagged = prs.filter((p) => p.flags.length > 0);
  const sorted = [...flagged, ...prs.filter((p) => p.flags.length === 0)];
  const lines = [
    `${prs.length} merged PR${prs.length === 1 ? '' : 's'} from ${range.since} to ${range.until}, ${flagged.length} flagged.`,
    '',
    totalsLine(prs),
    '',
    '| PR | Title | Agent commits | Human commits | Review rounds (blocking) | CI failures | Core lines | Flags |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...sorted.map(
      (p) =>
        `| [#${p.number}](${p.url}) | ${cell(p.title)} | ${p.agentCommits} | ${p.humanCommits} | ${p.reviewRounds} (${p.blockingRounds}) | ${p.ciFailures} | ${p.coreLines} | ${p.flags.join(', ')} |`,
    ),
  ];
  return `${lines.join('\n')}\n`;
}
