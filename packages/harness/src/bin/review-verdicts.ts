// `pnpm review:verdicts [--base <ref> | --check]`: needs a security review, or with --check, do the
// PR description's verdict lines pass? (src/review-verdicts.ts).
import { reviewVerdicts } from '../review-verdicts.ts';

const result = reviewVerdicts(process.argv.slice(2), process.cwd(), process.env.PR_BODY);
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
