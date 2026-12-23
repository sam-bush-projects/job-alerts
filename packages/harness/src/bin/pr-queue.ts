// `pnpm pr:queue <n> [--repo owner/name]`: adds a ready PR to the merge queue (src/pr-queue.ts).
import { gh } from '../gh.ts';
import { run } from '../pr-queue.ts';

const result = await run(process.argv.slice(2), { cwd: process.cwd(), env: process.env, gh });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
