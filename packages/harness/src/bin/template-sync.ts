// `pnpm template:sync [--open] [--repo owner/name] [--ledger <path>]`: template PRs still to port;
// `--open` opens an issue for each (src/template-sync.ts).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { run } from '../template-sync.ts';

const execFileAsync = promisify(execFile);

const result = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  env: process.env,
  gh: async (args) => {
    try {
      const { stdout } = await execFileAsync('gh', args, { maxBuffer: 32 * 1024 * 1024 });
      return stdout;
    } catch (error) {
      // gh's own message, not "Command failed: gh api …". Empty when gh did not start.
      const stderr = (error as { stderr?: string }).stderr?.trim();
      throw stderr ? new Error(stderr) : error;
    }
  },
});
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
