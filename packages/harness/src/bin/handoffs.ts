// `pnpm handoffs`: the open handoffs, each with its next action, and the cleanup due
// (src/handoffs-cli.ts).
import { handoffs } from '../handoffs-cli.ts';

const result = handoffs(process.cwd());
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
