// Stub for `node packages/harness/src/bin/pr-conflicts.ts --all --json <ref>...`: records the
// arguments and reports only on the refs it was given.
import { fail, load, save } from './state.js';

const args = process.argv.slice(2);
const state = load();
const [script, ...rest] = args;
if (script !== 'packages/harness/src/bin/pr-conflicts.ts') {
  fail(state, `unexpected script: node ${args.join(' ')}`);
}
if (!rest.includes('--all') || !rest.includes('--json')) fail(state, 'expected --all --json');
state.node.push(args);
save(state);

const given = rest.filter((arg) => !arg.startsWith('--')).map((ref) => ref.split('/').pop());
const comments = Object.fromEntries(
  state.conflicting
    .map(String)
    .filter((n) => given.includes(n))
    .map((n) => [n, `<!-- pr-conflicts -->\n\nconflicts of ${n}`]),
);
const mainConflicts = state.mainConflicts.map(String).filter((n) => given.includes(n));
process.stdout.write(JSON.stringify({ mainConflicts, comments }));
