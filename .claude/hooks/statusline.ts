// The project status line (not a hook). Claude Code gives `rate_limits` only to the status line, so
// this saves the usage windows to `.claude/usage.json` for usage-watch.ts and prints them. Always
// exits 0. Spec: docs/specs/usage-handoff.md. Node built-ins only.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
export const usageFile = join(root, '.claude', 'usage.json');
export const warnedFile = join(root, '.claude', 'usage-warned.json');

const WINDOWS = [
  { key: 'five_hour', name: '5-hour', short: '5h' },
  { key: 'seven_day', name: '7-day', short: '7d' },
] as const;

/** The windows of `source` (`rate_limits`, or the saved file) with a finite percentage and reset. */
export function validWindows(source: unknown) {
  const all = source as Record<string, Record<string, unknown> | undefined> | null | undefined;
  return WINDOWS.flatMap((window) => {
    const { used_percentage, resets_at } = all?.[window.key] ?? {};
    return Number.isFinite(used_percentage) && Number.isFinite(resets_at)
      ? [
          {
            ...window,
            used_percentage: used_percentage as number,
            resets_at: resets_at as number,
          },
        ]
      : [];
  });
}

if (import.meta.main) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8')) as {
      model: { display_name: string };
      rate_limits?: unknown;
    };
    const windows = validWindows(input.rate_limits);
    if (windows.length > 0) {
      const saved = Object.fromEntries(
        windows.map((w) => [w.key, { used_percentage: w.used_percentage, resets_at: w.resets_at }]),
      );
      try {
        mkdirSync(join(root, '.claude'), { recursive: true });
        writeFileSync(usageFile, JSON.stringify({ at: Math.floor(Date.now() / 1000), ...saved }));
      } catch {
        // The line is still printed.
      }
    }
    const parts = windows.map((w) => `${w.short} ${Math.round(w.used_percentage)}%`);
    console.log([input.model.display_name, ...parts].join(' · '));
  } catch {
    // Bad input: print nothing.
  }
}
