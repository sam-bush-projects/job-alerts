/**
 * Spec: docs/specs/pre-push-review.md (part 1: AC-1, AC-2, AC-3, AC-5; AC-4 is in hooks.test.ts).
 *
 * `.claude/hooks/review-record.ts` (SubagentStop, matcher `reviewer`) writes
 * `.claude/reviews/<tree>.json` for a passing reviewer report. `.claude/hooks/review-gate.ts`
 * (PreToolUse, Bash) denies a `git push` whose tree has no record, with the PreToolUse
 * `permissionDecision: "deny"` JSON on stdout.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const HOOKS_DIR = join(REPO_ROOT, '.claude', 'hooks');

/** Parent env without GIT_* variables, so the temp repos never point at the real one. */
function cleanEnv(): NodeJS.ProcessEnv {
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  delete env.JOB_ALERTS_REVIEW_GATE;
  return env;
}

const temps: string[] = [];
afterEach(() => {
  for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', env: cleanEnv() });
  if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout.trim();
}

/** A temp repo with one commit on branch `feature`; `.claude/reviews/` is ignored. */
function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'review-gate-'));
  temps.push(dir);
  git(dir, 'init', '-q', '-b', 'feature');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, '.gitignore'), '.claude/reviews/\n');
  writeFileSync(join(dir, 'a.txt'), 'one\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

function runHook(script: string, payload: Record<string, unknown>, cwd: string) {
  const res = spawnSync('node', [join(HOOKS_DIR, script)], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...cleanEnv(), CLAUDE_PROJECT_DIR: cwd },
    cwd,
    timeout: 30_000,
  });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

/** The deny reason from review-gate, or undefined when it allows the command. */
function gate(repo: string, command: string): string | undefined {
  const res = runHook(
    'review-gate.ts',
    { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: repo },
    repo,
  );
  expect(res.status, res.stderr).toBe(0);
  if (res.stdout.trim() === '') return undefined;
  const out = JSON.parse(res.stdout) as {
    hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
  };
  expect(out.hookSpecificOutput.permissionDecision).toBe('deny');
  return out.hookSpecificOutput.permissionDecisionReason;
}

const PASSING = [
  '## Review: pre-push-review (origin/main...HEAD)',
  '',
  '**Verdict:** approve',
  '',
  '### Findings',
  '',
  '1. **should-fix** `a.txt:1`: could be clearer. Fix: reword.',
  '',
  '### Acceptance criteria',
  '',
  '| AC | Proving test | Notes |',
].join('\n');

const CHANGES = PASSING.replace('**Verdict:** approve', '**Verdict:** changes requested');
const BLOCKING_BUT_APPROVE = PASSING.replace('**should-fix**', '**blocking**');

function record(repo: string, extra: Record<string, unknown>) {
  return runHook(
    'review-record.ts',
    {
      hook_event_name: 'SubagentStop',
      agent_type: 'reviewer',
      agent_id: 'agent-1',
      cwd: repo,
      ...extra,
    },
    repo,
  );
}

const reviews = (repo: string): string[] => {
  const dir = join(repo, '.claude', 'reviews');
  return existsSync(dir) ? readdirSync(dir) : [];
};

describe('pre-push-review', () => {
  it('AC-1: denies a push with no review on record, naming the short tree hash', () => {
    const repo = makeRepo();
    const tree = git(repo, 'rev-parse', 'HEAD^{tree}');
    const reason = gate(repo, 'git push origin feature');
    expect(reason).toMatch(/^review-gate: denied: no passing in-session review/);
    expect(reason).toContain(tree.slice(0, 7));
  });

  it('AC-2: a passing review of uncommitted work lets the push of that content through, also after a message-only amend', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'a.txt'), 'two\n');
    writeFileSync(join(repo, 'b.txt'), 'new\n');
    const res = record(repo, { last_assistant_message: PASSING });
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe('');
    const files = reviews(repo);
    expect(files).toHaveLength(1);
    const data = JSON.parse(
      readFileSync(join(repo, '.claude', 'reviews', files[0]!), 'utf8'),
    ) as Record<string, unknown>;
    expect(Object.keys(data).sort()).toEqual(['agent_id', 'head', 'recorded_at', 'tree']);
    expect(files[0]).toBe(`${String(data.tree)}.json`);

    git(repo, 'add', 'a.txt', 'b.txt');
    git(repo, 'commit', '-q', '-m', 'second');
    expect(gate(repo, 'git push origin feature')).toBeUndefined();
    git(repo, 'commit', '-q', '--amend', '-m', 'second, reworded');
    expect(gate(repo, 'git push origin feature')).toBeUndefined();
  });

  it.each([
    ['changes requested', CHANGES, 'changes requested'],
    ['approve with a blocking finding', BLOCKING_BUT_APPROVE, 'changes requested'],
    ['no report', undefined, 'no report found'],
  ])('AC-3: %s writes no record and warns', (_name, message, reason) => {
    const repo = makeRepo();
    const res = record(repo, message === undefined ? {} : { last_assistant_message: message });
    expect(res.status).toBe(0);
    expect(reviews(repo)).toEqual([]);
    const out = JSON.parse(res.stdout) as { systemMessage: string };
    expect(out.systemMessage).toContain(`review-record: not recorded: ${reason}`);
  });

  it('AC-5: reads a passing report from the last SubagentHandback call in the transcript', () => {
    const repo = makeRepo();
    const transcript = join(repo, '..', `transcript-${process.pid}-${Date.now()}.jsonl`);
    temps.push(transcript);
    const call = (message: string) =>
      JSON.stringify({
        type: 'assistant',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', name: 'SubagentHandback', input: { message } }],
        },
      });
    writeFileSync(transcript, [call(CHANGES), 'not json', call(PASSING), ''].join('\n'));
    const res = record(repo, {
      last_assistant_message: 'Done.',
      agent_transcript_path: transcript,
    });
    expect(res.status).toBe(0);
    expect(reviews(repo)).toHaveLength(1);
    expect(gate(repo, 'git push origin feature')).toBeUndefined();
  });
});
