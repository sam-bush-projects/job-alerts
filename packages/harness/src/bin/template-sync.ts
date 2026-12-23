// `pnpm template:sync [--open] [--repo owner/name] [--ledger <path>]`: template PRs still to port;
// `--open` opens an issue for each (src/template-sync.ts).
import { gh } from '../gh.ts';
import { run } from '../template-sync.ts';

const result = await run(process.argv.slice(2), { cwd: process.cwd(), env: process.env, gh });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
