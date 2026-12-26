// `pnpm refactor:check --start | <tree> | --undo <tree>`: what a refactor changed, and how to
// undo it (src/refactor-check.ts).
import { refactorCheck } from '../refactor-check.ts';

// Drop GIT_* variables, as `snapshotTree()` does, so every git call uses the repo of `cwd`.
for (const key of Object.keys(process.env)) if (key.startsWith('GIT_')) delete process.env[key];

const result = refactorCheck(process.argv.slice(2), process.cwd());
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
