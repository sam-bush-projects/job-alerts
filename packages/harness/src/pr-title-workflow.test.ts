/**
 * Spec: docs/specs/commit-conventions.md (slice 2: AC-6; AC-7 is a live procedure).
 *
 * `.github/workflows/pr-title.yml`, job `pr-title`, runs `bin/commit-subject.ts --title` on the PR
 * title, and `open-pr` says how to fix a red one.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from './agents.ts';

const WORKFLOW = '.github/workflows/pr-title.yml';
const TITLE = '${{ github.event.pull_request.title }}';
const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');

/** A `##` section. Not `section()` from specs.ts: that stops at a `#` comment in a code block. */
const part = (text: string, name: string) =>
  text.split(/^## /m).find((p) => p.startsWith(`${name}\n`)) ?? '';

type Step = {
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  'continue-on-error'?: boolean;
};
type Job = {
  if?: string;
  permissions?: unknown;
  'timeout-minutes'?: number;
  'continue-on-error'?: boolean;
  env?: Record<string, string>;
  steps: Step[];
};
type Workflow = {
  on: { pull_request: { types: string[]; branches?: string[] } };
  permissions?: unknown;
  jobs: Record<string, Job>;
};

function workflow() {
  expect(existsSync(join(REPO_ROOT, WORKFLOW)), `${WORKFLOW} exists`).toBe(true);
  const text = read(WORKFLOW);
  const doc = parse(text) as Workflow;
  const job = doc.jobs['pr-title'];
  if (!job) throw new Error(`${WORKFLOW} has no job \`pr-title\``);
  return { text, doc, job };
}

/** The step that checks the title, and the env variable that holds it. */
function titleStep() {
  const { job } = workflow();
  const step = job.steps.find((s) => s.run?.includes('commit-subject.ts'));
  if (!step?.run) throw new Error('no step runs commit-subject.ts');
  const env = { ...job.env, ...step.env };
  const name = Object.keys(env).find((key) => env[key] === TITLE);
  if (!name) throw new Error(`no env variable holds ${TITLE}`);
  return { step, run: step.run, name };
}

/** Runs the step's script as the runner does, from the repo root, with `title` in its env. */
function runStep(title: string) {
  const { run, name } = titleStep();
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  const env: NodeJS.ProcessEnv = { ...process.env, [name]: title };
  env.PATH = `${dirname(process.execPath)}${delimiter}${env.PATH ?? ''}`;
  return spawnSync('bash', ['-e', '-c', run], { cwd: REPO_ROOT, env, encoding: 'utf8' });
}

describe('commit-conventions', () => {
  it('AC-6: pr-title runs on the four pull_request types and nothing else', () => {
    const { doc } = workflow();
    expect(Object.keys(doc.on)).toEqual(['pull_request']);
    const types = ['edited', 'opened', 'reopened', 'synchronize'];
    expect([...doc.on.pull_request.types].sort()).toEqual(types);
    // Stacked PRs are checked too.
    expect(doc.on.pull_request.branches).toBeUndefined();
  });

  it('AC-6: the token has contents: read as its only permission, and no secret is used', () => {
    const { text, doc } = workflow();
    const jobs = Object.values(doc.jobs);
    for (const job of jobs) {
      expect(job.permissions ?? doc.permissions).toEqual({ contents: 'read' });
    }
    expect(text).not.toMatch(/secrets\b|github\.token/);
  });

  it('AC-6: the job pr-title has a 5 minute timeout and cannot pass on a failed step', () => {
    const { job } = workflow();
    expect(job['timeout-minutes']).toBe(5);
    expect(job['continue-on-error']).toBeUndefined();
    const { step } = titleStep();
    expect(step['continue-on-error']).toBeUndefined();
    expect(step.if).toBeUndefined();
  });

  it('AC-6: the job skips Dependabot, and only Dependabot', () => {
    const { if: condition = '' } = workflow().job;
    expect(condition).toMatch(
      /github\.event\.pull_request\.user\.login\s*!=\s*'dependabot\[bot\]'/,
    );
    expect(condition, 'drafts are checked too').not.toMatch(/draft/);
    expect(condition).not.toContain('||');
  });

  it('AC-6: no run step contains github.event, and the title is passed through env', () => {
    const { text, job } = workflow();
    for (const { run = '' } of job.steps) expect(run).not.toContain('github.event');
    const { run, name } = titleStep();
    expect(run).toContain('packages/harness/src/bin/commit-subject.ts --title');
    expect(run).toContain(name);
    expect(run, 'no expression is pasted into the script').not.toContain('${{');
    expect(text.match(/pull_request\.title/g)).toHaveLength(1);
  });

  it('AC-6: the checkout is v7 and keeps no credentials', () => {
    const { job } = workflow();
    const checkout = job.steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    // v7 or later: this repository uses SHA-256 object IDs.
    expect(checkout?.uses).toMatch(/@v([7-9]|\d{2,})$/);
    expect(checkout?.with).toMatchObject({ 'persist-credentials': false });
  });

  it('AC-6: the title step passes a good title', () => {
    const res = runStep('chore: try a good title');
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stderr).toBe('');
  });

  it.each(['Try a bad title', 'Try "a"  $(echo bad) `title`; exit 0'])(
    'AC-6: the title step fails %j with the commit-subject: line, taking it as data',
    (title) => {
      const res = runStep(title);
      expect(res.status, res.stdout + res.stderr).toBe(1);
      expect(res.stderr).toMatch(/^commit-subject: [^\n]+\n$/);
      expect(res.stderr).toContain(`"${title}"`);
    },
  );

  it('AC-6: open-pr "Fixing an open PR" fixes a red pr-title check by editing the title', () => {
    const fixing = part(read('.claude/skills/open-pr/SKILL.md'), 'Fixing an open PR');
    const about = fixing.split('\n').filter((line) => line.includes('`pr-title`'));
    expect(about.join('\n')).toMatch(/\bedit(ing)?\b[^.]*\btitle\b/i);
  });
});
