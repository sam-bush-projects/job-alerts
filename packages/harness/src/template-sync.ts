// Template sync (`docs/specs/template-sync.md`): lists the template's merged PRs that have no row
// in the ledger and no `template-sync` issue, and with `--open` opens an issue for each. Run by
// `src/bin/template-sync.ts`. Node built-ins only, so the workflow needs no `pnpm install`.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LABEL = 'template-sync';
const DEFAULT_LEDGER = 'docs/template-sync.md';
const STATUSES = ['ported', 'adapted', 'skipped', 'pending'];
const REPO_NAME = /^[\w.-]+\/[\w.-]+$/;
const PAGE_SIZE = 100;

export type LedgerRow = { pr: number; status: string; port: string; notes: string };
export type Ledger = { upstream: string; since: string; rows: LedgerRow[] };
export type SyncResult = { code: number; stdout: string; stderr: string };
export type SyncDeps = {
  /** Runs `gh` with these arguments and returns its stdout. */
  gh: (args: string[]) => Promise<string>;
  cwd: string;
  env: Record<string, string | undefined>;
};
type Pull = { number: number; title: string; merged_at: string | null; updated_at: string };
type MergedPull = Pull & { merged_at: string };

/** True for a real calendar date written YYYY-MM-DD. */
function isDate(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** Parses the ledger: `Upstream:`, `Since:` and the table. `path` is only for error messages. */
export function parseLedger(text: string, path: string): Ledger {
  const upstream = /^Upstream:[ \t]*(\S+)[ \t]*$/m.exec(text)?.[1] ?? '';
  if (!REPO_NAME.test(upstream)) throw new Error(`${path} has no "Upstream: owner/name" line`);
  const since = /^Since:[ \t]*(\S+)[ \t]*$/m.exec(text)?.[1] ?? '';
  if (!isDate(since)) throw new Error(`${path} needs a "Since: YYYY-MM-DD" line with a real date`);
  const rows: LedgerRow[] = [];
  for (const line of text.split('\n')) {
    const [pr = '', status = '', port = '', notes = ''] = line
      .replace(/^\|/, '')
      .split('|')
      .map((cell) => cell.trim());
    if (!line.startsWith('|') || !/^#\d+$/.test(pr)) continue;
    if (!STATUSES.includes(status)) {
      throw new Error(`${path}: ${pr} has unknown status "${status}" (use ${STATUSES.join(', ')})`);
    }
    rows.push({ pr: Number(pr.slice(1)), status, port, notes });
  }
  return { upstream, since, rows };
}

/** The template PRs still to port, oldest first. */
export function pendingPulls(pulls: Pull[], issueTitles: string[], ledger: Ledger): MergedPull[] {
  const recorded = new Set(ledger.rows.map((row) => row.pr));
  return pulls
    .filter((pull): pull is MergedPull => (pull.merged_at ?? '').slice(0, 10) >= ledger.since)
    .filter((pull) => !recorded.has(pull.number))
    .filter((pull) => !issueTitles.some((t) => t.endsWith(`(${ledger.upstream}#${pull.number})`)))
    .sort((a, b) => a.merged_at.localeCompare(b.merged_at));
}

function parseArgs(argv: string[]): { open: boolean; repo?: string; ledger: string } {
  const args: { open: boolean; repo?: string; ledger: string } = {
    open: false,
    ledger: DEFAULT_LEDGER,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--open') {
      args.open = true;
    } else if (flag === '--repo' || flag === '--ledger') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value`);
      args[flag === '--repo' ? 'repo' : 'ledger'] = value;
    } else {
      throw new Error(`unknown argument "${flag}"`);
    }
  }
  return args;
}

/** This project's repository: `--repo`, then `GITHUB_REPOSITORY`, then the `origin` remote. */
export function resolveRepo(flag: string | undefined, { cwd, env }: SyncDeps): string {
  let repo = flag ?? env.GITHUB_REPOSITORY;
  if (!repo) {
    try {
      const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      repo = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1];
    } catch {
      // No git or no remote: reported below.
    }
  }
  if (!repo || !REPO_NAME.test(repo)) {
    throw new Error('cannot find the repository: pass --repo owner/name');
  }
  return repo;
}

/** Every page of a list endpoint, up to the last one or the first where `isLast` is true. */
async function fetchPages<T>(
  gh: SyncDeps['gh'],
  path: string,
  isLast: (batch: T[]) => boolean = () => false,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const url = `${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE_SIZE}&page=${page}`;
    const batch = JSON.parse(await gh(['api', url])) as T[];
    items.push(...batch);
    if (batch.length < PAGE_SIZE || isLast(batch)) return items;
  }
}

/** Opens one issue per PR, in the order given. */
async function openIssues(
  gh: SyncDeps['gh'],
  repo: string,
  upstream: string,
  pulls: MergedPull[],
): Promise<void> {
  // Read every PR's files before the first write, so a failed read creates no issue.
  const issues: { title: string; body: string }[] = [];
  for (const { number, title, merged_at } of pulls) {
    const files = await fetchPages<{ filename: string }>(
      gh,
      `repos/${upstream}/pulls/${number}/files`,
    );
    issues.push({
      title: `Template sync: ${title} (${upstream}#${number})`,
      body: [
        `https://github.com/${upstream}/pull/${number}`,
        `Merged ${merged_at.slice(0, 10)}.`,
        'Changed files:',
        files.map((file) => `- \`${file.filename}\``).join('\n'),
        'Port it with the port-template skill.',
      ].join('\n\n'),
    });
  }
  for (const { title, body } of issues) {
    // -f sends each value as a literal string. -F would read `@path` values from disk.
    const fields = [`title=${title}`, `labels[]=${LABEL}`, `body=${body}`];
    await gh(['api', '-X', 'POST', `repos/${repo}/issues`, ...fields.flatMap((f) => ['-f', f])]);
  }
}

async function sync(argv: string[], deps: SyncDeps): Promise<string> {
  const args = parseArgs(argv);
  const path = resolve(deps.cwd, args.ledger);
  if (!existsSync(path)) throw new Error(`no ledger at ${args.ledger}`);
  const ledger = parseLedger(readFileSync(path, 'utf8'), args.ledger);
  const repo = resolveRepo(args.repo, deps);

  const { upstream, since } = ledger;
  const info = JSON.parse(await deps.gh(['api', `repos/${upstream}`])) as {
    default_branch: string;
  };
  const base = encodeURIComponent(info.default_branch);
  // Newest update first, and a merge updates a PR: once a whole page was last updated before
  // `Since:`, no later page has a PR merged since.
  const pulls = await fetchPages<Pull>(
    deps.gh,
    `repos/${upstream}/pulls?state=closed&base=${base}&sort=updated&direction=desc`,
    (batch) => batch.every((pull) => pull.updated_at.slice(0, 10) < since),
  );
  const issues = await fetchPages<{ title: string }>(
    deps.gh,
    `repos/${repo}/issues?labels=${LABEL}&state=all`,
  );
  const titles = issues.map((issue) => issue.title);
  const todo = pendingPulls(pulls, titles, ledger);
  if (todo.length === 0) return `template-sync: up to date with ${upstream}\n`;
  if (args.open) await openIssues(deps.gh, repo, upstream, todo);
  return todo
    .map(
      ({ number, title, merged_at }) =>
        `- #${number} ${title} (merged ${merged_at.slice(0, 10)}): ` +
        `https://github.com/${upstream}/pull/${number}\n`,
    )
    .join('');
}

/** Runs the command. Any error is one `template-sync:` line on stderr and exit 1. */
export async function run(argv: string[], deps: SyncDeps): Promise<SyncResult> {
  try {
    return { code: 0, stdout: await sync(argv, deps), stderr: '' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: 1, stdout: '', stderr: `template-sync: ${message.split('\n')[0]}\n` };
  }
}
