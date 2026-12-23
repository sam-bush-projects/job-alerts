/** Spec: docs/specs/template-sync.md (AC-1 to AC-5, AC-7, AC-9; AC-6 is in skills.test.ts). `gh` is a fake: no network. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from './agents.ts';
import { parseLedger, run } from './template-sync.ts';

const UPSTREAM = 'sam-bush-projects/ai-bootstrap';
const REPO = 'sam-bush-projects/job-alerts';
const FIXTURE = join(REPO_ROOT, 'packages/harness/test-fixtures/template-sync/ledger.md');
const LEDGER = readFileSync(FIXTURE, 'utf8');

type Pull = { number: number; title: string; merged_at: string | null; updated_at: string };
const pull = (number: number, merged: string | null, title = `PR ${number}`): Pull => ({
  number,
  title,
  merged_at: merged && `${merged}T10:00:00Z`,
  updated_at: `${merged ?? '2026-12-14'}T10:00:00Z`,
});
/** A full page of PRs merged before `Since:` and last updated on `updated`. */
const fullPage = (updated: string): Pull[] =>
  Array.from({ length: 100 }, (_, i) => ({ ...pull(1000 + i, '2026-12-01'), updated_at: updated }));

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The `-f name=value` fields of a `gh api -X POST <path>` call, in any order. */
function postFields(args: string[]): Record<string, string> {
  expect(args.slice(0, 4)).toEqual(['api', '-X', 'POST', `repos/${REPO}/issues`]);
  const fields: Record<string, string> = {};
  for (let i = 4; i < args.length; i += 2) {
    expect(args[i], 'fields use -f').toBe('-f');
    const [name = '', ...value] = (args[i + 1] ?? '').split('=');
    fields[name] = value.join('=');
  }
  return fields;
}

/** Runs the command in a temp project. The fake `gh` serves the pages and rejects any other call. */
async function sync(
  argv: string[],
  opts: {
    ledger?: string;
    pulls?: Pull[][];
    issues?: string[][];
    /** Changed files of each PR, by page. */
    files?: Record<number, string[][]>;
    ghError?: string;
    /** Fails the files read of this PR. */
    filesError?: number;
  } = {},
) {
  const cwd = mkdtempSync(join(tmpdir(), 'template-sync-'));
  dirs.push(cwd);
  mkdirSync(join(cwd, 'docs'));
  if (opts.ledger !== undefined) writeFileSync(join(cwd, 'docs/template-sync.md'), opts.ledger);
  const calls: string[][] = [];
  const posted: Record<string, string>[] = [];
  const reply = (args: string[]): unknown => {
    if (args.includes('POST')) {
      posted.push(postFields(args));
      return { number: posted.length };
    }
    const { pathname, searchParams } = new URL(args[1] ?? '', 'https://api.github.com/');
    const query = Object.fromEntries(searchParams);
    const page = Number(query.page) - 1;
    if (pathname === `/repos/${UPSTREAM}`) return { default_branch: 'trunk' };
    if (pathname === `/repos/${UPSTREAM}/pulls`) {
      const wanted = { state: 'closed', base: 'trunk', sort: 'updated', direction: 'desc' };
      expect(query).toMatchObject({ ...wanted, per_page: '100' });
      return opts.pulls?.[page] ?? [];
    }
    if (pathname === `/repos/${REPO}/issues`) {
      expect(query).toMatchObject({ labels: 'template-sync', state: 'all', per_page: '100' });
      return (opts.issues?.[page] ?? []).map((title) => ({ title, state: 'closed' }));
    }
    const pr = Number(new RegExp(`^/repos/${UPSTREAM}/pulls/(\\d+)/files$`).exec(pathname)?.[1]);
    if (pr) {
      expect(query).toMatchObject({ per_page: '100' });
      if (pr === opts.filesError) throw new Error('gh: Server Error (HTTP 502)');
      return (opts.files?.[pr]?.[page] ?? []).map((filename) => ({ filename }));
    }
    throw new Error(`unexpected gh call: ${args.join(' ')}`);
  };
  const gh = async (args: string[]) => {
    calls.push(args);
    if (opts.ghError) throw new Error(opts.ghError);
    return JSON.stringify(reply(args));
  };
  const result = await run(argv, { gh, cwd, env: { GITHUB_REPOSITORY: REPO } });
  // Without `--open` every call is a plain `gh api <path>`: a method or a field would make it a write.
  if (!argv.includes('--open')) {
    for (const call of calls) expect(call, 'no gh write').toEqual(['api', expect.any(String)]);
  }
  return { ...result, calls, posted, listed: result.stdout.match(/#\d+\b/g) ?? [] };
}

/** One `template-sync:` line on stderr that matches `pattern`, nothing on stdout, exit 1. */
function expectError(r: { code: number; stdout: string; stderr: string }, pattern: RegExp) {
  expect(r).toMatchObject({ code: 1, stdout: '' });
  expect(r.stderr).toMatch(/^template-sync: [^\n]+\n?$/);
  expect(r.stderr).toMatch(pattern);
}

describe('template-sync', () => {
  it('AC-1: prints only the merged PR with no row, with its title, date and link', async () => {
    const pulls = [
      pull(41, '2026-12-15', 'Add the slice-size cap'),
      pull(40, '2026-12-14'),
      pull(39, null),
      pull(38, '2026-12-13'),
      pull(37, '2026-12-12'),
    ];
    const r = await sync([], { ledger: LEDGER, pulls: [pulls] });
    expect(r).toMatchObject({ code: 0, stderr: '', listed: ['#41'] });
    expect(r.stdout).toContain('Add the slice-size cap');
    expect(r.stdout).toContain('2026-12-15');
    expect(r.stdout).toContain(`https://github.com/${UPSTREAM}/pull/41`);
  });

  it('AC-1: drops PRs that have an issue, and prints the rest oldest first', async () => {
    const pulls = [44, 43, 42, 41].map((n, i) => pull(n, `2026-12-${[13, 16, 15, 14][i]}`));
    const others = Array.from({ length: 98 }, (_, i) => `Other ${i}`);
    const notEnding = [`See (${UPSTREAM}#43) first`, `Template sync: x (${UPSTREAM}#442)`];
    const issues = [[...notEnding, ...others], [`Template sync: PR 42 (${UPSTREAM}#42)`]];
    const r = await sync([], { ledger: LEDGER, pulls: [pulls], issues });
    // #44 merged on the `Since:` date itself, so it counts.
    expect(r).toMatchObject({ code: 0, listed: ['#44', '#41', '#43'] });
  });

  it('AC-1: reads the next page after a full one, unless it was all updated before Since', async () => {
    const next = [pull(41, '2026-12-15')];
    const recent = await sync([], {
      ledger: LEDGER,
      pulls: [fullPage('2026-12-13T10:00:00Z'), next],
    });
    expect(recent).toMatchObject({ code: 0, listed: ['#41'] });
    const old = await sync([], { ledger: LEDGER, pulls: [fullPage('2026-12-12T10:00:00Z'), next] });
    expect(old).toMatchObject({ code: 0, listed: [] });
    expect(old.calls.filter((c) => c[1]?.includes('/pulls?'))).toHaveLength(1);
  });

  it('AC-2: --open creates one issue per unported PR, oldest first, with title, label and body', async () => {
    const pulls = [
      pull(43, '2026-12-16', 'Fix a=b parsing'),
      pull(41, '2026-12-15', 'Add the slice-size cap'),
    ];
    // More than one page of changed files for #41.
    const many = Array.from({ length: 100 }, (_, i) => `src/file-${i}.ts`);
    const files = { 41: [many, ['docs/last.md']], 43: [['AGENTS.md']] };
    const r = await sync(['--open'], { ledger: LEDGER, pulls: [pulls], files });
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.posted.map((issue) => issue.title)).toEqual([
      `Template sync: Add the slice-size cap (${UPSTREAM}#41)`,
      `Template sync: Fix a=b parsing (${UPSTREAM}#43)`,
    ]);
    const [first, second] = r.posted;
    for (const issue of r.posted) {
      expect(issue['labels[]']).toBe('template-sync');
      expect(issue.body).toContain('Port it with the port-template skill.');
    }
    expect(first?.body).toContain(`https://github.com/${UPSTREAM}/pull/41`);
    expect(first?.body).toContain('2026-12-15');
    for (const file of [...many, 'docs/last.md']) expect(first?.body).toContain(file);
    expect(first?.body).not.toContain('AGENTS.md');
    expect(second?.body).toContain(`https://github.com/${UPSTREAM}/pull/43`);
    expect(second?.body).toContain('2026-12-16');
    expect(second?.body).toContain('AGENTS.md');
  });

  it('AC-2: a PR with a closed template-sync issue gets no new one', async () => {
    const pulls = [pull(43, '2026-12-16'), pull(41, '2026-12-15')];
    const issues = [[`Template sync: PR 41 (${UPSTREAM}#41)`]];
    const files = { 43: [['AGENTS.md']] };
    const r = await sync(['--open'], { ledger: LEDGER, pulls: [pulls], issues, files });
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.posted.map((issue) => issue.title)).toEqual([`Template sync: PR 43 (${UPSTREAM}#43)`]);
  });

  it('AC-2: with nothing left it prints the up-to-date line and creates no issue', async () => {
    const r = await sync(['--open'], { ledger: LEDGER, pulls: [[pull(40, '2026-12-14')]] });
    expect(r).toMatchObject({
      code: 0,
      stderr: '',
      stdout: `template-sync: up to date with ${UPSTREAM}\n`,
      posted: [],
    });
  });

  it('AC-3: a missing ledger is one error line naming the path, with no gh call', async () => {
    const r = await sync(['--open']);
    expectError(r, /docs\/template-sync\.md/);
    expect(r.calls).toEqual([]);
  });

  it.each([
    ['no Upstream line', LEDGER.replace(/^Upstream:.*$/m, ''), [], /Upstream/],
    ['a Since that is not a date', LEDGER.replace('2026-12-13', 'soon'), [], /Since/],
    ['an impossible Since date', LEDGER.replace('2026-12-13', '2026-02-30'), [], /Since/],
    ['an unknown status', LEDGER.replace('| skipped |', '| maybe |'), [], /maybe/],
    ['an unknown flag', LEDGER, ['--nope'], /--nope/],
  ])('AC-4: %s is one error line and exit 1', async (_name, ledger, argv, pattern) => {
    expectError(await sync(argv, { ledger }), pattern);
  });

  it('AC-4: a failing gh call is one error line and exit 1', async () => {
    const ghError = 'gh: Resource not accessible (HTTP 403)\nmore detail';
    expectError(await sync([], { ledger: LEDGER, ghError }), /HTTP 403/);
  });

  it("AC-4: a failing read of a PR's files is one error line, exit 1 and no issue", async () => {
    const pulls = [pull(43, '2026-12-16'), pull(41, '2026-12-15')];
    // The older PR reads fine: nothing may be created before every PR's files are read.
    const files = { 41: [['AGENTS.md']] };
    const opts = { ledger: LEDGER, pulls: [pulls], files, filesError: 43 };
    const r = await sync(['--open'], opts);
    expectError(r, /HTTP 502/);
    expect(r.posted).toEqual([]);
  });

  it('AC-5: the workflow runs --open daily with only GITHUB_TOKEN and no install', () => {
    const text = readFileSync(join(REPO_ROOT, '.github/workflows/template-sync.yml'), 'utf8');
    type Step = { uses?: string; run?: string };
    const workflow = parse(text) as {
      on: Record<string, unknown>;
      permissions?: unknown;
      concurrency?: unknown;
      jobs: Record<string, { permissions?: unknown; 'timeout-minutes'?: number; steps: Step[] }>;
    };
    expect(Object.keys(workflow.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    expect(workflow.on.schedule).toEqual([{ cron: '0 14 * * *' }]);
    const jobs = Object.values(workflow.jobs);
    expect(jobs).not.toEqual([]);
    const permissions = { contents: 'read', issues: 'write' };
    for (const job of jobs) {
      expect(job.permissions ?? workflow.permissions).toEqual(permissions);
      expect(job['timeout-minutes']).toBeGreaterThan(0);
    }
    expect(workflow.concurrency ?? jobs.every((job) => 'concurrency' in job)).toBeTruthy();
    const steps = jobs.flatMap((job) => job.steps);
    const checkouts = steps.filter((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkouts).not.toEqual([]);
    for (const step of checkouts) {
      expect(Number(/@v(\d+)/.exec(step.uses ?? '')?.[1])).toBeGreaterThanOrEqual(7);
    }
    const secrets = [...text.matchAll(/\bsecrets\s*(?:\.\s*(\w+)|\[|:\s*inherit)/g)];
    expect(secrets.filter((match) => match[1] !== 'GITHUB_TOKEN')).toEqual([]);
    expect(text).not.toMatch(/pnpm\s+(install|i)\b/);
    const commands = steps.map((step) => step.run ?? '').join('\n');
    expect(commands).toMatch(/template-sync\.ts\s+--open\b/);
  });

  it('AC-7: AGENTS.md lists the command in Commands, and the skill and the ledger in Skills', () => {
    const agentsMd = readFileSync(join(REPO_ROOT, 'AGENTS.md'), 'utf8');
    const section = (heading: string): string =>
      agentsMd.split(/^## /m).find((part) => part.startsWith(`${heading}\n`)) ?? '';
    expect(section('Commands')).toMatch(/^pnpm template:sync /m);
    const entry = section('Skills')
      .split('\n')
      .find((line) => line.startsWith('- `port-template`:'));
    expect(entry, 'a port-template entry in Skills').toBeDefined();
    expect(entry).toContain('docs/template-sync.md');
  });

  it("AC-9: this repo's ledger has no duplicates, and each row its port PR or reason", () => {
    const path = 'docs/template-sync.md';
    const text = readFileSync(join(REPO_ROOT, path), 'utf8');
    const { upstream, rows } = parseLedger(text, path);
    expect(upstream).toBe(UPSTREAM);
    const tableLines = text.split('\n').filter((l) => l.startsWith('|'));
    expect(rows.length, 'every table row is parsed').toBe(tableLines.length - 2);
    expect(rows).not.toEqual([]);
    const prs = rows.map((row) => row.pr);
    expect(
      prs.filter((pr, i) => prs.indexOf(pr) !== i),
      'duplicates',
    ).toEqual([]);
    const ported = rows.filter((row) => ['ported', 'adapted'].includes(row.status));
    expect(
      ported.filter((row) => !/#\d+/.test(row.port)),
      'no port PR',
    ).toEqual([]);
    const skipped = rows.filter((row) => row.status === 'skipped');
    expect(
      skipped.filter((row) => !row.notes.trim()),
      'no reason',
    ).toEqual([]);
  });
});
