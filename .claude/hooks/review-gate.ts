// PreToolUse hook (Bash): deny `git push` unless the tree being pushed has a record from a passing
// in-session review, written by review-record.ts in `.claude/reviews/<tree>.json`.
// Spec: docs/specs/pre-push-review.md. Fails closed: an error exits 2, and settings.json
// (onFailure: block) blocks the tool call. Prevents accidents; not a security boundary.
// The command is read with guard-merge.ts's parser, so quoted text never counts.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { splitCommands, stripPrefixes } from './guard-merge.ts';

const GIT_VALUE_FLAGS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);
const PUSH_VALUE_FLAGS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);

function git(cwd: string, args: string[]): string {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  const res = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`git ${args[0]}: ${(res.stderr ?? '').trim()}`);
  return res.stdout.trim();
}

/** The arguments after `push`, or undefined when the git command is not a push. */
function pushArgs(args: string[]): string[] | undefined {
  let k = 0;
  while (k < args.length && (args[k] as string).startsWith('-')) {
    k += GIT_VALUE_FLAGS.has(args[k] as string) ? 2 : 1;
  }
  return args[k] === 'push' ? args.slice(k + 1) : undefined;
}

/** The source refs a push sends: `HEAD` without a refspec, else each refspec's source. */
function pushSources(args: string[]): string[] {
  const positional: string[] = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k] as string;
    if (a.startsWith('-')) {
      if (PUSH_VALUE_FLAGS.has(a)) k++;
    } else positional.push(a);
  }
  const refspecs = positional.slice(1);
  if (refspecs.length === 0) return ['HEAD'];
  return refspecs.map((r) => r.replace(/^\+/, '').split(':')[0] ?? '').filter((s) => s !== '');
}

/** The deny reason for a Bash command run in `cwd`, or undefined when it is allowed. */
export function gateReason(command: string, cwd: string): string | undefined {
  for (const words of splitCommands(command)) {
    const argv = stripPrefixes(words);
    if ((argv[0] ?? '').split('/').pop() !== 'git') continue;
    const push = pushArgs(argv.slice(1));
    if (push === undefined) continue;
    const top = git(cwd, ['rev-parse', '--show-toplevel']);
    for (const src of pushSources(push)) {
      const tree = git(top, ['rev-parse', `${src}^{tree}`]);
      if (!existsSync(join(top, '.claude', 'reviews', `${tree}.json`))) {
        return (
          `review-gate: denied: no passing in-session review of the content you are pushing (tree ${tree.slice(0, 7)}). ` +
          'Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.'
        );
      }
    }
  }
  return undefined;
}

if (import.meta.main) {
  try {
    const payload = JSON.parse(readFileSync(0, 'utf8')) as {
      tool_name?: string;
      tool_input?: Record<string, unknown>;
      cwd?: string;
    };
    const command = payload.tool_input?.['command'];
    const cwd = payload.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
    const reason =
      (payload.tool_name ?? 'Bash') === 'Bash' && typeof command === 'string'
        ? gateReason(command, cwd)
        : undefined;
    if (reason) {
      console.log(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: reason,
          },
        }),
      );
    }
  } catch (error) {
    console.error(`review-gate: internal error: ${String(error)}`);
    process.exit(2);
  }
}
