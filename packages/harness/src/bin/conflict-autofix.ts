// The list of PRs for .github/workflows/conflict-autofix.yml (src/conflict-autofix.ts).
// CI runs it with no install.
import { readFileSync } from 'node:fs';
import { conflictAutofix } from '../conflict-autofix.ts';

const input = readFileSync(0, 'utf8');
const result = conflictAutofix(process.argv.slice(2), process.cwd(), input);
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
