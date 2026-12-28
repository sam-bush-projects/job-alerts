// UserPromptSubmit and PostToolUse hook (every tool): near a usage limit, tells the model to update
// the handoff and end the session, once per session and window. It reads what statusline.ts saved.
// A reminder, not a guard: any error is silent and it always exits 0.
// Spec: docs/specs/usage-handoff.md. Node built-ins only.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { usageFile, validWindows, warnedFile } from './statusline.ts';

/** Without a `Usage handoff threshold` row in AGENTS.md Limits. */
const DEFAULT_THRESHOLD = 85;

/** session id → window → the `resets_at` it was warned about. */
type Warned = Record<string, Record<string, number>>;

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

/** The `Value` (third) column of the Limits row. */
function readThreshold(): number {
  const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  const agentsMd = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  const row = /^\|\s*Usage handoff threshold\s*\|[^|]*\|\s*(\d+)/m.exec(agentsMd);
  return row ? Number(row[1]) : DEFAULT_THRESHOLD;
}

/** What each session was warned about, without the windows that have reset. */
function readWarned(now: number): Warned {
  try {
    const sessions = Object.entries(readJson(warnedFile) as Warned).flatMap(([id, windows]) => {
      const live = Object.entries(windows).filter(([, resetsAt]) => resetsAt > now);
      return live.length > 0 ? [[id, Object.fromEntries(live)] as const] : [];
    });
    return Object.fromEntries(sessions);
  } catch {
    return {};
  }
}

function message(window: ReturnType<typeof validWindows>[number]): string {
  const resets = new Date(window.resets_at * 1000).toISOString().slice(0, 16).replace('T', ' ');
  return (
    `usage-watch: ${window.name} limit at ${Math.round(window.used_percentage)}% (resets ${resets} UTC). ` +
    'Finish the current step, update the handoff (docs/handoffs/<slug>.md, Now: line), ' +
    'tell the human, and end the session. Commit and push only as AGENTS.md Boundaries allow.'
  );
}

if (import.meta.main) {
  try {
    const { session_id, agent_id, hook_event_name } = JSON.parse(readFileSync(0, 'utf8')) as {
      session_id?: string;
      agent_id?: string;
      hook_event_name?: string;
    };
    // A subagent can't hand off, and would use up the session's warning.
    if (session_id && !agent_id) {
      const now = Date.now() / 1000;
      const threshold = readThreshold();
      const warned = readWarned(now);
      const seen = warned[session_id] ?? {};
      const due = validWindows(readJson(usageFile)).filter(
        (w) => w.resets_at > now && w.used_percentage >= threshold && seen[w.key] !== w.resets_at,
      );
      if (due.length > 0) {
        for (const w of due) seen[w.key] = w.resets_at;
        writeFileSync(warnedFile, JSON.stringify({ ...warned, [session_id]: seen }));
        console.log(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: hook_event_name,
              additionalContext: due.map(message).join('\n'),
            },
          }),
        );
      }
    }
  } catch {
    // Fails open.
  }
}
