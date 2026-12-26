// The `gh` runner shared by the commands that read GitHub (`template:sync`, `pr:queue`, `setup:check`).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Runs `gh` with these arguments and returns its stdout. */
export async function gh(args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('gh', args, { maxBuffer: 32 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    // gh's own message, not "Command failed: gh api …". Empty when gh did not start.
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw stderr ? new Error(stderr) : error;
  }
}
