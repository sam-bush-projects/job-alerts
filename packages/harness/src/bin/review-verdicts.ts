// `pnpm review:verdicts [--base <ref>]`: needs a security review? (src/review-verdicts.ts).
import { reviewVerdicts } from '../review-verdicts.ts';

const result = reviewVerdicts(process.argv.slice(2), process.cwd());
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
