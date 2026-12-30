// The state the stubs share, in the STUB_STATE file: the scenario and what each stub was asked.
// The steps run the stubs one at a time, so reading and rewriting the file is safe.
import { readFileSync, writeFileSync } from 'node:fs';

export const load = () => JSON.parse(readFileSync(process.env.STUB_STATE, 'utf8'));
export const save = (state) => writeFileSync(process.env.STUB_STATE, JSON.stringify(state));

/** Records the request, so that a test sees it even if the script ignores the exit code. */
export function fail(state, why, status = 1) {
  state.unexpected.push(why);
  save(state);
  process.stderr.write(`stub: ${why}\n`);
  process.exit(status);
}
