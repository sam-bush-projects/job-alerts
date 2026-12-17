// SubagentStop hook (matcher `reviewer`): when the reviewer's report passes (`**Verdict:** approve`
// and no `**blocking**` finding), record the working tree's hash in `.claude/reviews/<tree>.json`,
// so review-gate.ts lets a push of exactly that content through. Otherwise warn.
// Spec: docs/specs/pre-push-review.md. Always exits 0: it never stops the subagent from finishing,
// and a missing record makes the gate deny. Prevents accidents; not a security boundary.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const VERDICT = /\*\*Verdict:\*\*\s*([^\n]*)/i;

function git(cwd: string, args: string[], extra: Record<string, string> = {}): string {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  const res = spawnSync('git', args, { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`git ${args[0]}: ${(res.stderr ?? '').trim()}`);
  return res.stdout.trim();
}

/** Whether a reviewer report passes, and why not. */
export function parseReport(
  text: string | undefined,
): { pass: true } | { pass: false; reason: string } {
  const verdict = text === undefined ? undefined : VERDICT.exec(text)?.[1];
  if (text === undefined || verdict === undefined)
    return { pass: false, reason: 'no report found' };
  if (
    !/^approve\b/i.test(verdict.trim()) ||
    verdict.includes('|') ||
    /\*\*blocking\*\*/i.test(text)
  ) {
    return { pass: false, reason: 'changes requested' };
  }
  return { pass: true };
}

/** The `message` of the last SubagentHandback tool call in a JSONL transcript. */
function handbackReport(path: string | undefined): string | undefined {
  if (!path) return undefined;
  let lines: string[];
  try {
    lines = readFileSync(path, 'utf8').split('\n');
  } catch {
    return undefined;
  }
  let found: string | undefined;
  for (const line of lines) {
    try {
      const content = (JSON.parse(line) as { message?: { content?: unknown } }).message?.content;
      if (!Array.isArray(content)) continue;
      for (const block of content as {
        type?: string;
        name?: string;
        input?: { message?: unknown };
      }[]) {
        if (block.type === 'tool_use' && block.name === 'SubagentHandback') {
          if (typeof block.input?.message === 'string') found = block.input.message;
        }
      }
    } catch {
      // A damaged line is skipped.
    }
  }
  return found;
}

/** The working tree's hash (tracked, modified and untracked, not ignored), from a temporary index. */
export function snapshotTree(cwd: string): { top: string; tree: string; head: string } {
  const top = git(cwd, ['rev-parse', '--show-toplevel']);
  const dir = mkdtempSync(join(tmpdir(), 'review-index-'));
  try {
    const env = { GIT_INDEX_FILE: join(dir, 'index') };
    git(top, ['read-tree', 'HEAD'], env);
    git(top, ['add', '-A'], env);
    return { top, tree: git(top, ['write-tree'], env), head: git(top, ['rev-parse', 'HEAD']) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const warn = (reason: string): void => {
  console.log(JSON.stringify({ systemMessage: `review-record: not recorded: ${reason}` }));
};

if (import.meta.main) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8')) as {
      agent_type?: string;
      agent_id?: string;
      cwd?: string;
      last_assistant_message?: string;
      agent_transcript_path?: string;
    };
    const message = input.last_assistant_message;
    const text =
      message !== undefined && VERDICT.test(message)
        ? message
        : (handbackReport(input.agent_transcript_path) ?? message);
    const report = parseReport(text);
    if (input.agent_type !== undefined && input.agent_type !== 'reviewer') warn('not the reviewer');
    else if (!report.pass) warn(report.reason);
    else {
      const { top, tree, head } = snapshotTree(
        input.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
      );
      const dir = join(top, '.claude', 'reviews');
      mkdirSync(dir, { recursive: true });
      const data = {
        tree,
        head,
        agent_id: input.agent_id ?? null,
        recorded_at: new Date().toISOString(),
      };
      writeFileSync(join(dir, `${tree}.json`), `${JSON.stringify(data, null, 2)}\n`);
    }
  } catch (error) {
    warn(error instanceof Error ? error.message : String(error));
  }
}
