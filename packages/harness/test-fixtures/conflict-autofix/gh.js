// Stub `gh api` for push-merge.sh: the two GitHub calls it may make, against
// the bare repo in STUB_ORIGIN. Each request is logged to STUB_LOG.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const method = args[args.findIndex((arg) => arg === '-X' || arg === '--method') + 1];
const url = args.find((arg) => arg.startsWith('repos/'));
const body = JSON.parse(readFileSync(0, 'utf8'));
appendFileSync(process.env.STUB_LOG, `${JSON.stringify({ method, url, body })}\n`);

const env = { ...process.env };
for (const role of ['AUTHOR', 'COMMITTER']) {
  env[`GIT_${role}_NAME`] = 'claude[bot]';
  env[`GIT_${role}_EMAIL`] = 'bot@example.com';
}
const git = (...a) =>
  execFileSync('git', ['-C', process.env.STUB_ORIGIN, ...a], {
    env,
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim();
function refuse(message) {
  process.stderr.write(`gh: ${message} (HTTP 422)\n`);
  process.exit(1);
}

const [, ref] = /^repos\/o\/r\/git\/refs\/(heads\/.+)$/.exec(url) ?? [];
if (method === 'POST' && url === 'repos/o/r/git/commits') {
  const parents = body.parents.flatMap((parent) => ['-p', parent]);
  // Fails unless the tree and both parents were uploaded.
  const sha = git('commit-tree', body.tree, ...parents, '-m', body.message);
  const verified = process.env.STUB_VERIFIED !== 'false';
  console.log(JSON.stringify({ sha, verification: { verified } }));
} else if (method === 'PATCH' && ref) {
  const old = git('rev-parse', `refs/${ref}`);
  if (process.env.STUB_PATCH === 'refuse') refuse('Reference update failed');
  if (body.force !== true) {
    try {
      git('merge-base', '--is-ancestor', old, body.sha);
    } catch {
      refuse('Update is not a fast forward');
    }
  }
  git('update-ref', `refs/${ref}`, body.sha, old);
  console.log('{}');
} else refuse(`unexpected request ${method} ${url}`);
