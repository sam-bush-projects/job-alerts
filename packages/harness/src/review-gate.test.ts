/**
 * Spec: docs/specs/pre-push-review.md (AC-1 to AC-3 and AC-5 to AC-8; AC-4 and AC-9 are in hooks.test.ts).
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
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function runHook(
  script: string,
  payload: Record<string, unknown>,
  cwd: string,
  env: Record<string, string> = {},
) {
  const res = spawnSync('node', [join(HOOKS_DIR, script)], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...cleanEnv(), CLAUDE_PROJECT_DIR: cwd, ...env },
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

const TEMPLATE_LINE = PASSING.replace(
  '**Verdict:** approve',
  '**Verdict:** approve | changes requested',
);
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
    ['the unfilled template verdict line', TEMPLATE_LINE, 'changes requested'],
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

  it('AC-6: one more committed change after the review needs a new review', () => {
    const repo = makeRepo();
    record(repo, { last_assistant_message: PASSING });
    expect(gate(repo, 'git push origin feature')).toBeUndefined();
    writeFileSync(join(repo, 'a.txt'), 'changed after review\n');
    git(repo, 'commit', '-q', '-am', 'after review');
    expect(gate(repo, 'git push origin feature')).toMatch(/^review-gate: denied: no passing/);
  });

  describe('AC-7: push forms', () => {
    /** A repo whose `feature` and `HEAD` are reviewed, with an unreviewed branch `other`. */
    function reviewedRepo(): string {
      const repo = makeRepo();
      record(repo, { last_assistant_message: PASSING });
      git(repo, 'switch', '-q', '-c', 'other');
      writeFileSync(join(repo, 'a.txt'), 'other\n');
      git(repo, 'commit', '-q', '-am', 'other');
      git(repo, 'switch', '-q', 'feature');
      return repo;
    }
    const NO_REVIEW = /^review-gate: denied: no passing/;
    const ONE_BRANCH = /^review-gate: denied: .*push one branch/;

    it.each([
      ['no refspec pushes HEAD', 'git push', undefined],
      ['HEAD:x', 'git push origin HEAD:x', undefined],
      ['feature:x', 'git push origin feature:x', undefined],
      ['-u origin x', 'git push -u origin feature', undefined],
      ['an unreviewed source', 'git push origin other', NO_REVIEW],
      ['--repo=origin with an unreviewed source', 'git push --repo=origin other', NO_REVIEW],
      ['--repo origin with an unreviewed source', 'git push --repo origin other', NO_REVIEW],
      ['an unreviewed source after &&', 'git status && git push origin other:x', NO_REVIEW],
      ['quoted git push inside echo', 'echo "git push origin other"', undefined],
      ['delete with :x', 'git push origin :x', undefined],
      ['delete with --delete', 'git push origin --delete x', undefined],
      ['delete with -d', 'git push -d origin x', undefined],
      ['--all', 'git push --all origin', ONE_BRANCH],
      ['--mirror', 'git push --mirror origin', ONE_BRANCH],
      ['--tags', 'git push --tags origin', ONE_BRANCH],
      ['--git-dir', 'git --git-dir=.git push origin feature', /^review-gate: denied: .*--git-dir/],
      ['a source that does not exist', 'git push origin nope', /^review-gate: denied: git error/],
    ])('%s', (_name, command, want) => {
      const repo = reviewedRepo();
      const reason = gate(repo, command);
      if (want === undefined) expect(reason).toBeUndefined();
      else expect(reason).toMatch(want);
    });

    it('follows git -C <dir> and cd <dir> to the repo being pushed', () => {
      const repo = reviewedRepo();
      const outside = mkdtempSync(join(tmpdir(), 'review-gate-outside-'));
      temps.push(outside);
      git(outside, 'init', '-q');
      expect(gate(outside, `git -C ${repo} push origin feature`)).toBeUndefined();
      expect(gate(outside, `git -C ${repo} push origin other`)).toMatch(NO_REVIEW);
      expect(gate(outside, `cd ${repo} && git push origin feature`)).toBeUndefined();
      expect(gate(outside, `cd ${repo} && git push origin other`)).toMatch(NO_REVIEW);
    });
  });

  it('AC-8: JOB_ALERTS_REVIEW_GATE=off through run.sh allows an unreviewed push; guard-merge still denies main', () => {
    const repo = makeRepo();
    const launch = (script: string, command: string, env: Record<string, string>) =>
      spawnSync('sh', [join(HOOKS_DIR, 'run.sh'), join(HOOKS_DIR, script)], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo }),
        encoding: 'utf8',
        cwd: repo,
        // The launcher reads `.nvmrc` from the project; the payload's cwd points at the temp repo.
        env: { ...cleanEnv(), CLAUDE_PROJECT_DIR: REPO_ROOT, ...env },
        timeout: 30_000,
      });
    const off = launch('review-gate.ts', 'git push origin feature', {
      JOB_ALERTS_REVIEW_GATE: 'off',
    });
    expect([off.status, off.stdout.trim()]).toEqual([0, '']);
    const on = launch('review-gate.ts', 'git push origin feature', {});
    expect(on.status).toBe(0);
    expect(on.stdout).toContain('"permissionDecision":"deny"');
    const main = launch('guard-merge.ts', 'git push origin main', {
      JOB_ALERTS_REVIEW_GATE: 'off',
    });
    expect(main.stdout).toContain('"permissionDecision":"deny"');
  });
});

describe('merge-main-before-push', () => {
  const BEHIND = /^review-gate: denied: feature is behind origin\/main/;
  const PUSH = 'git push origin feature';

  /** `origin/main` has a commit that `feature` lacks; `feature` has its own and is reviewed. */
  function behindRepo(): string {
    const repo = makeRepo();
    git(repo, 'switch', '-q', '-c', 'upstream');
    writeFileSync(join(repo, 'main.txt'), 'from main\n');
    git(repo, 'add', 'main.txt');
    git(repo, 'commit', '-q', '-m', 'on main');
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(repo, 'switch', '-q', 'feature');
    writeFileSync(join(repo, 'a.txt'), 'two\n');
    git(repo, 'commit', '-q', '-am', 'on feature');
    record(repo, { last_assistant_message: PASSING });
    return repo;
  }

  it('AC-1: denies pushing a reviewed branch that is behind origin/main and names the merge', () => {
    const reason = gate(behindRepo(), PUSH);
    expect(reason).toMatch(BEHIND);
    expect(reason).toContain('git merge --no-edit origin/main');
  });

  it('AC-2: after merging origin/main the old review no longer covers it, and a new one lets it push', () => {
    const repo = behindRepo();
    expect(gate(repo, PUSH)).toMatch(BEHIND);
    git(repo, 'merge', '-q', '--no-edit', 'origin/main');
    expect(gate(repo, PUSH)).toMatch(/^review-gate: denied: no passing in-session review/);
    record(repo, { last_assistant_message: PASSING });
    expect(gate(repo, PUSH)).toBeUndefined();
  });

  it('AC-3: a missing origin/main denies as a git error, and a behind branch can still be deleted', () => {
    const repo = makeRepo();
    record(repo, { last_assistant_message: PASSING });
    git(repo, 'update-ref', '-d', 'refs/remotes/origin/main');
    const reason = gate(repo, PUSH);
    expect(reason).toMatch(/^review-gate: denied: git error/);
    expect(reason).toContain('origin/main');
    expect(gate(behindRepo(), 'git push origin --delete feature')).toBeUndefined();
  });
});
