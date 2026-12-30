import { parseArgs } from 'node:util';
import { renderSummary, summarizePr } from './collect.ts';
import { readMergedPrs } from './github.ts';

export type Gh = (args: string[]) => Promise<string>;
export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isDate(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

/** Reads merged PRs, their commits, comments and CI runs through `gh`. Read-only. */
export async function run(argv: string[], gh: Gh): Promise<CliResult> {
  let values: { since?: string; until?: string };
  try {
    values = parseArgs({
      args: argv,
      options: { since: { type: 'string' }, until: { type: 'string' } },
      strict: true,
    }).values;
  } catch (error) {
    return { code: 2, stdout: '', stderr: `${(error as Error).message}\n` };
  }

  const now = new Date();
  const day = 24 * 60 * 60 * 1000;
  // Default: the 7 full days before today (UTC), so today's partial day is left out.
  const until = values.until ?? isoDay(new Date(now.getTime() - day));
  const since = values.since ?? isoDay(new Date(now.getTime() - 7 * day));
  for (const [name, value] of [
    ['--since', since],
    ['--until', until],
  ] as const) {
    if (!isDate(value)) {
      return {
        code: 2,
        stdout: '',
        stderr: `${name} must be a real date as YYYY-MM-DD, got "${value}"\n`,
      };
    }
  }

  try {
    const prs = await readMergedPrs(gh, since, until);
    const skipped = prs.flatMap((p) => p.runs).filter((r) => !r.headSha).length;
    return {
      code: 0,
      stdout: renderSummary(prs.map(summarizePr), { since, until }),
      stderr: skipped > 0 ? `warning: skipped ${skipped} runs with no headSha\n` : '',
    };
  } catch (error) {
    return { code: 1, stdout: '', stderr: `gh failed: ${(error as Error).message}\n` };
  }
}
