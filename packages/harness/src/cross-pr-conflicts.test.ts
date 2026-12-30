/**
 * Spec: docs/specs/cross-pr-conflicts.md (AC-3, AC-5, AC-7; AC-1, AC-2 and AC-4 are in
 * pr-conflicts.test.ts). AC-7 runs the workflow's two shell steps with bash, with stubs for `gh`,
 * `git`, `node` and `sleep` (test-fixtures/cross-pr-conflicts/) and the real `jq`.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from './agents.ts';
import { env, removeTemps, temp } from './conflict-autofix-fixture.ts';

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const flat = (text: string) => text.replace(/\s+/g, ' ');

/** A `##` section. Not `section()` from specs.ts: that stops at a `#` comment in a code block. */
const part = (text: string, name: string) =>
  text.split(/^## /m).find((p) => p.startsWith(`${name}\n`)) ?? '';

/** Expects each pattern to be found after the one before it. */
function inOrder(text: string, ...patterns: RegExp[]) {
  let rest = text;
  for (const pattern of patterns) {
    const found = pattern.exec(rest);
    expect(found, `${pattern} missing or out of order`).not.toBeNull();
    rest = rest.slice((found?.index ?? 0) + (found?.[0].length ?? 0));
  }
}

const MERGE = /git merge --no-edit origin\/main/;
const CHECK = /pnpm pr:conflicts/;
const MARKER = '<!-- pr-conflicts -->';
const NO_CONFLICTS = `${MARKER}\n\nNo conflicts with other open PRs.`;
const NOT_CHECKED = `${MARKER}\n\nNot checked against other open PRs, because this one conflicts with \`main\`.`;

interface Step {
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}
interface Job {
  if?: string;
  uses?: string;
  permissions?: unknown;
  concurrency?: Concurrency;
  steps?: Step[];
}
interface Concurrency {
  group?: string;
  queue?: string;
  'cancel-in-progress'?: unknown;
}
interface Workflow {
  on: Record<string, { types?: string[]; branches?: string[] }>;
  permissions?: unknown;
  concurrency?: Concurrency;
  jobs: Record<string, Job>;
}

/** The `run` text of the one workflow step that contains `needle`. */
function shellStep(needle: string): string {
  const workflow = parse(read('.github/workflows/pr-conflicts.yml')) as Workflow;
  const found = Object.values(workflow.jobs)
    .flatMap((job) => job.steps ?? [])
    .filter((step) => step.run?.includes(needle));
  if (found.length !== 1) throw new Error(`${found.length} steps contain ${needle}, expected 1`);
  return found[0]?.run ?? '';
}

interface Scenario {
  open: number[];
  /** How many times the fetch of a PR's head fails before it works. */
  failures?: Record<number, number>;
  /** PRs that get a conflict comment from the script, if their ref is passed to it. */
  conflicting?: number[];
  mainConflicts?: number[];
  /** PRs that already have the workflow's comment. Its id is 900 plus the PR number. */
  commented?: number[];
}
interface Stubbed {
  tries: Record<string, number>;
  sleeps: string[][];
  node: string[][];
  writes: { method: string; path: string; body: string }[];
  unexpected: string[];
}

/** Runs the find step, then the comment step if it passed, as GitHub Actions does. */
function runSteps({ commented = [], ...scenario }: Scenario) {
  const dir = temp();
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const stubs = join(REPO_ROOT, 'packages/harness/test-fixtures/cross-pr-conflicts');
  for (const name of ['gh', 'git', 'node', 'sleep']) {
    const path = join(bin, name);
    writeFileSync(path, `#!/bin/sh\nexec '${process.execPath}' '${stubs}/${name}.js' "$@"\n`);
    chmodSync(path, 0o755);
  }
  const comments = Object.fromEntries(
    commented.map((n) => [
      n,
      [{ id: 900 + n, user: { login: 'github-actions[bot]' }, body: `${MARKER}\n\nold table` }],
    ]),
  );
  const state = join(dir, 'state.json');
  const summary = join(dir, 'summary.md');
  writeFileSync(
    state,
    JSON.stringify({
      failures: {},
      conflicting: [],
      mainConflicts: [],
      ...scenario,
      comments,
      tries: {},
      sleeps: [],
      node: [],
      writes: [],
      unexpected: [],
    }),
  );
  writeFileSync(summary, '');

  const run = (script: string) =>
    spawnSync('bash', ['-e', '-c', script], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 25_000,
      env: {
        ...env,
        PATH: `${bin}${delimiter}${env.PATH ?? ''}`,
        STUB_STATE: state,
        GH_TOKEN: 'stub',
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_STEP_SUMMARY: summary,
      },
    });
  const findScript = shellStep('src/bin/pr-conflicts.ts');
  const commentScript = shellStep(MARKER);
  const find = run(findScript);
  const comment = find.status === 0 ? run(commentScript) : undefined;
  return {
    find,
    comment,
    summary: readFileSync(summary, 'utf8'),
    stubbed: JSON.parse(readFileSync(state, 'utf8')) as Stubbed,
  };
}

function expectBothPass({ find, comment, stubbed }: ReturnType<typeof runSteps>) {
  expect(find.status, `find step: ${find.stderr}`).toBe(0);
  expect(comment?.status, `comment step: ${comment?.stderr}`).toBe(0);
  expect(stubbed.unexpected).toEqual([]);
}

/** The PR numbers passed to each run of the script. */
const passed = ({ node }: Stubbed) =>
  node.map((args) =>
    args
      .flatMap((arg) => /^origin\/pr\/(\d+)$/.exec(arg)?.[1] ?? [])
      .map(Number)
      .sort((a, b) => a - b),
  );

const byPath = (writes: Stubbed['writes']) =>
  [...writes].sort((a, b) => a.path.localeCompare(b.path));

describe('cross-pr-conflicts', () => {
  afterEach(removeTemps);

  it('AC-3: open-pr runs pr:conflicts before each push, and package.json and AGENTS.md have it', () => {
    const skill = read('.claude/skills/open-pr/SKILL.md');
    const step2 =
      part(skill, 'Steps')
        .split(/^(?=\d+\. )/m)
        .find((item) => item.startsWith('2. ')) ?? '';
    inOrder(
      flat(step2),
      MERGE,
      /gh api 'repos\/\{owner\}\/\{repo\}\/pulls\?state=open&base=main&per_page=100' --jq '\.\[\]\.number'/,
      /git fetch origin \+refs\/pull\/<n>\/head:refs\/remotes\/origin\/pr\/<n> \.\.\./,
      /pnpm pr:conflicts origin\/pr\/<n> \.\.\./,
      /git push origin <branch>/,
    );
    const line = (pattern: RegExp) => step2.split('\n').find((l) => pattern.test(l)) ?? '';
    const conflict = line(/\bexits? 1\b/i);
    expect(conflict).toMatch(/push anyway|does not stop the push/i);
    expect(conflict).toMatch(/Risks/);
    const failed = line(/\bexits? 2\b/i);
    for (const word of [/\bgh\b/, /git fetch/, /\bpush\b/i, /Risks/, /skipped check/i]) {
      expect(failed).toMatch(word);
    }

    const fixing = flat(part(skill, 'Fixing an open PR'));
    inOrder(fixing, MERGE, CHECK, /\bpush\b/i, /CI runs on drafts/);

    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(scripts['pr:conflicts']).toMatch(/packages\/harness\/src\/bin\/pr-conflicts\.ts/);
    expect(part(read('AGENTS.md'), 'Commands')).toMatch(/^pnpm pr:conflicts\b/m);
  });

  it('AC-5: the pr-conflicts workflow runs main’s script, queues its runs and comments only for own branches', () => {
    const workflow = parse(read('.github/workflows/pr-conflicts.yml')) as Workflow;

    expect(Object.keys(workflow.on)).toContain('pull_request');
    expect(Object.keys(workflow.on)).not.toContain('pull_request_target');
    expect(Object.keys(workflow.on)).not.toContain('merge_group');
    expect(workflow.on.pull_request?.branches).toEqual(['main']);
    expect([...(workflow.on.pull_request?.types ?? [])].sort()).toEqual([
      'closed',
      'opened',
      'ready_for_review',
      'reopened',
      'synchronize',
    ]);

    const jobs = Object.values(workflow.jobs);
    expect(jobs.length).toBeGreaterThan(0);
    const groups = [workflow, ...jobs].flatMap((s) => (s.concurrency ? [s.concurrency] : []));
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      expect(group.group).toBeTruthy();
      expect(group.queue).toBe('max');
      expect(group['cancel-in-progress'] ?? false).toBe(false);
    }

    const only = { contents: 'read', 'pull-requests': 'write' };
    if (workflow.permissions !== undefined) expect(workflow.permissions).toEqual(only);
    for (const job of jobs) {
      expect(job.permissions ?? workflow.permissions).toEqual(only);
      expect(job.uses, 'no reusable workflow').toBeUndefined();
    }

    const steps = jobs.flatMap((job) => (job.steps ?? []).map((step) => ({ job, step })));
    const checkouts = steps.filter(({ step }) => step.uses?.startsWith('actions/checkout@'));
    expect(checkouts.length).toBeGreaterThan(0);
    for (const { step } of checkouts) {
      expect(Number(/@v(\d+)/.exec(step.uses ?? '')?.[1])).toBeGreaterThanOrEqual(7);
      expect(step.with?.ref).toBe('${{ github.event.repository.default_branch }}');
    }

    /** What a step executes, without shell comment lines. */
    const script = (step: Step) =>
      `${step.run ?? ''}\n${String(step.with?.script ?? '')}`.replace(/^\s*(#|\/\/).*$/gm, '');
    const scripts = steps.map(({ step }) => script(step)).join('\n');
    expect(scripts).not.toMatch(/\b(pnpm|npm|npx|corepack)\b/);
    for (const { step } of steps) expect(step.uses ?? '').not.toMatch(/pnpm/);

    expect(scripts).toMatch(
      /node\s+packages\/harness\/src\/bin\/pr-conflicts\.ts\s+--all\s+--json/,
    );
    // main's script may predate --all (slice 2's own PR): look for it, then skip with a notice.
    expect(scripts).toMatch(/\b(grep|if)\b(?![^\n]*--json)[^\n]*--all/);
    expect(scripts).toContain('::notice');

    const commenting = steps.filter(({ step }) => script(step).includes('<!-- pr-conflicts -->'));
    expect(commenting.length).toBeGreaterThan(0);
    for (const { job, step } of commenting) {
      expect(`${job.if ?? ''} ${step.if ?? ''}`).toMatch(
        /head\.repo\.full_name\s*==\s*github\.repository|!\s*github\.event\.pull_request\.head\.repo\.fork|head\.repo\.fork\s*==\s*false/,
      );
    }
    const comment = commenting.map(({ step }) => script(step)).join('\n');
    expect(comment).toContain('No conflicts with other open PRs.');
    expect(comment).toContain('mainConflicts');
  });

  it('AC-5: a conflict comment does not count as the review comment', () => {
    // Both workflows post as github-actions[bot], so the login alone can't tell them apart.
    const { jobs } = parse(read('.github/workflows/pr-review.yml')) as Workflow;
    const step = Object.values(jobs)
      .flatMap((job) => job.steps ?? [])
      .find(({ name }) => name === 'Require the review comment');
    const code = flat((step?.run ?? '').replace(/^\s*#.*$/gm, '')).replaceAll('\\"', '"');
    const filter = /--jq .*?\| length/.exec(code)?.[0] ?? '';
    expect(filter).toContain('.user.login == "github-actions[bot]"');
    expect(filter).toMatch(
      /\band \(+ ?\.body ?\| ?startswith\("<!-- pr-conflicts -->"\) ?\)? ?\| ?not ?\)/,
    );
  });

  it('AC-7: a PR whose fetch fails once is fetched again and checked', () => {
    const result = runSteps({ open: [11, 12], failures: { 12: 1 }, conflicting: [11, 12] });

    expectBothPass(result);
    const { stubbed } = result;
    expect(stubbed.tries['12']).toBe(2);
    expect(stubbed.sleeps).toEqual([['5']]);
    expect(passed(stubbed)).toEqual([[11, 12]]);
    expect(byPath(stubbed.writes)).toEqual(
      [11, 12].map((n) => ({
        method: 'POST',
        path: `issues/${n}/comments`,
        body: `${MARKER}\n\nconflicts of ${n}`,
      })),
    );
  });

  it('AC-7: a PR whose fetch fails three times is left out, named in the summary, and its comment is not touched', () => {
    // 47 is part of 4712, so that leaving out one of them must not leave out the other.
    const result = runSteps({
      open: [47, 4712, 13],
      failures: { 4712: 3 },
      conflicting: [13],
      commented: [47, 4712],
    });

    expectBothPass(result);
    const { stubbed, summary } = result;
    expect(stubbed.tries['4712']).toBe(3);
    expect(stubbed.sleeps).toEqual([['5'], ['5']]);
    expect(passed(stubbed)).toEqual([[13, 47]]);
    expect(summary).toMatch(/\b4712\b/);
    // No write for 4712: these two are all of them.
    expect(byPath(stubbed.writes)).toEqual(
      [
        { method: 'POST', path: 'issues/13/comments', body: `${MARKER}\n\nconflicts of 13` },
        { method: 'PATCH', path: 'issues/comments/947', body: NO_CONFLICTS },
      ].sort((a, b) => a.path.localeCompare(b.path)),
    );
  });

  // A guard on behaviour that exists: it passes before slice 3.
  it('AC-7: a PR that conflicts with main still gets the "Not checked" text', () => {
    const result = runSteps({ open: [21, 22], mainConflicts: [21, 22], commented: [21] });

    expectBothPass(result);
    expect(result.stubbed.writes).toEqual([
      { method: 'PATCH', path: 'issues/comments/921', body: NOT_CHECKED },
    ]);
  });
});
