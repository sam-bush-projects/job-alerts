// `pnpm handoffs`: the open handoffs with the next action of each (src/handoffs-cli.ts).
import { handoffs } from '../handoffs-cli.ts';

const result = handoffs(process.cwd());
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
