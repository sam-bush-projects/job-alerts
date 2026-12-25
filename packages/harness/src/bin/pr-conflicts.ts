// `pnpm pr:conflicts [--head <ref>] <ref>...`: conflicts with other open PRs (src/pr-conflicts.ts).
import { prConflicts } from '../pr-conflicts.ts';

const result = prConflicts(process.argv.slice(2), process.cwd());
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
