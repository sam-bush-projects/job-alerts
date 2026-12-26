// `pnpm setup:check [--repo owner/name]`: GitHub's settings against what the repo expects
// (src/setup-check.ts).
import { gh } from '../gh.ts';
import { run } from '../setup-check.ts';

const result = await run(process.argv.slice(2), { cwd: process.cwd(), env: process.env, gh });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
