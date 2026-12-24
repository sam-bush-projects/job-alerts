// PreToolUse hook (Bash): deny `git push` unless the tree being pushed has a record from a passing
// in-session review, written by review-record.ts in `.claude/reviews/<tree>.json`, and unless each
// pushed source contains the local `origin/main` (no fetch).
// Specs: docs/specs/pre-push-review.md, docs/specs/merge-main-before-push.md.
// Fails closed: an error exits 2, and settings.json (onFailure: block) blocks the tool call.
// Prevents accidents; not a security boundary.
// The command is read with guard-merge.ts's parser, so quoted text never counts.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { splitCommands, stripPrefixes } from './guard-merge.ts';

const PUSH_VALUE_FLAGS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
/** Flags that push more than one ref, each of which would need its own review. */
const MANY_REFS = new Set(['--all', '--branches', '--mirror', '--tags']);

function runGit(cwd: string, args: string[]) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  return spawnSync('git', args, { cwd, env, encoding: 'utf8' });
}

function git(cwd: string, args: string[]): string {
  const res = runGit(cwd, args);
  if (res.status !== 0) throw new Error(`git ${args[0]}: ${(res.stderr ?? '').trim()}`);
  return res.stdout.trim();
}

/** Whether `src` lacks commits of the local `origin/main`. Any other git failure throws. */
function behindMain(cwd: string, src: string): boolean {
  const main = 'refs/remotes/origin/main';
  const res = runGit(cwd, ['merge-base', '--is-ancestor', main, src]);
  if (res.status === 0) return false;
  if (res.status === 1) return true;
  throw new Error(`git merge-base with origin/main: ${(res.stderr ?? '').trim()}`);
}

/**
 * git's global options up to the subcommand: the directory it runs in (`-C`, applied in turn)
 * and the arguments after `push`, or undefined when the command is not a push.
 */
function parseGit(args: string[], cwd: string): { dir: string; push?: string[] } {
  let dir = cwd;
  let k = 0;
  while (k < args.length && (args[k] as string).startsWith('-')) {
    const opt = args[k] as string;
    if (/^--(git-dir|work-tree)/.test(opt)) {
      throw new Denied(`${opt.split('=')[0]} is not supported: run git push from the repository`);
    }
    if (opt === '-C') dir = resolve(dir, args[++k] ?? '');
    else if (opt === '-c' || opt === '--namespace') k++;
    k++;
  }
  return args[k] === 'push' ? { dir, push: args.slice(k + 1) } : { dir };
}

/** A denial with its own reason, not a git error. */
class Denied extends Error {}

/** The source refs a push sends: `HEAD` without a refspec, else each refspec's source. Deletions send none. */
function pushSources(args: string[]): string[] {
  const positional: string[] = [];
  let deleting = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k] as string;
    if (a === '--') {
      positional.push(...args.slice(k + 1));
      break;
    }
    if (MANY_REFS.has(a)) {
      throw new Denied(
        `git push ${a} pushes more than one ref, and each needs its own review: push one branch (git push origin <branch>)`,
      );
    }
    if (a === '--delete' || /^-[a-z]*d[a-z]*$/.test(a)) deleting = true;
    if (a.startsWith('-')) {
      if (PUSH_VALUE_FLAGS.has(a)) k++;
    } else positional.push(a);
  }
  if (deleting) return [];
  // With `--repo`, the remote is given by the flag, so every positional is a refspec.
  const hasRepo = args.some((a) => a === '--repo' || a.startsWith('--repo='));
  const refspecs = hasRepo ? positional : positional.slice(1);
  if (refspecs.length === 0) return ['HEAD'];
  return refspecs.map((r) => r.replace(/^\+/, '').split(':')[0] ?? '').filter((s) => s !== '');
}

/** The deny reason for a Bash command run in `cwd`, or undefined when it is allowed. */
export function gateReason(command: string, cwd: string): string | undefined {
  try {
    let dir: string | null = cwd;
    for (const words of splitCommands(command)) {
      const argv = stripPrefixes(words);
      const name = argv[0] ?? '';
      if (name === 'cd') {
        // A `cd` the gate can't follow (no argument, `-`, several) makes a later push a denial.
        dir =
          dir !== null && argv.length === 2 && argv[1] !== '-' ? resolve(dir, argv[1] ?? '') : null;
        continue;
      }
      if (name.split('/').pop() !== 'git') continue;
      if (dir === null) {
        const { push } = parseGit(argv.slice(1), cwd);
        if (push) throw new Denied('cd to a directory the gate cannot follow');
        continue;
      }
      const { dir: gitDir, push } = parseGit(argv.slice(1), dir);
      if (push === undefined) continue;
      const sources = pushSources(push);
      if (sources.length === 0) continue;
      const top = git(gitDir, ['rev-parse', '--show-toplevel']);
      for (const src of sources) {
        // Before the review check, so the agent merges first and reviews the merged tree once.
        if (behindMain(top, src)) {
          return (
            `review-gate: denied: ${src} is behind origin/main. ` +
            'Run git fetch origin main and git merge --no-edit origin/main, resolve any conflicts, run pnpm check, review again, and push again.'
          );
        }
        const tree = git(top, ['rev-parse', '--verify', '--quiet', `${src}^{tree}`]);
        if (!existsSync(join(top, '.claude', 'reviews', `${tree}.json`))) {
          return (
            `review-gate: denied: no passing in-session review of the content you are pushing (tree ${tree.slice(0, 7)}). ` +
            'Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.'
          );
        }
      }
    }
    return undefined;
  } catch (error) {
    if (error instanceof Denied) return `review-gate: denied: ${error.message}.`;
    // Fail closed: a push the gate can't check is denied.
    return `review-gate: denied: git error: ${error instanceof Error ? error.message : String(error)}`;
  }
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
    // Human-only unlock: set in the environment Claude Code starts with, which hooks inherit.
    const off = process.env.JOB_ALERTS_REVIEW_GATE === 'off';
    const reason =
      !off && (payload.tool_name ?? 'Bash') === 'Bash' && typeof command === 'string'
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
