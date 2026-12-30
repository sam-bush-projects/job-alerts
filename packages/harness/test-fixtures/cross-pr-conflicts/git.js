// Stub `git fetch` of PR heads. Each try of a ref is counted. A ref fails while it has failures
// left, and one command with several refs fails if any of them fails, as real git does.
import { fail, load, save } from './state.js';

const args = process.argv.slice(2);
const state = load();
const numbers = args.flatMap((arg) => /refs\/pull\/(\d+)\/head/.exec(arg)?.[1] ?? []);
if (args[0] !== 'fetch' || numbers.length === 0) {
  fail(state, `only a fetch of PR heads is stubbed, not git ${args.join(' ')}`);
}
let failed;
for (const n of numbers) {
  state.tries[n] = (state.tries[n] ?? 0) + 1;
  if (state.tries[n] <= (state.failures[n] ?? 0)) failed ??= n;
}
save(state);
if (failed) {
  process.stderr.write(`fatal: couldn't find remote ref refs/pull/${failed}/head\n`);
  process.exit(128);
}
