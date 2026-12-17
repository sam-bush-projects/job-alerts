/**
 * Spec: docs/specs/vertical-slices.md (slice 3: AC-8; AC-9 and AC-10 are in vertical-slices.test.ts).
 * Decision 2026-12-17: whitespace-only changes don't count, and 400 is the target, 600 the cap.
 *
 * `packages/harness/src/bin/slice-size.ts` (`pnpm slice:size [--base <ref>]`) prints one line
 * and exits 0 within the cap with at most one spec touched, 1 over the cap or with two specs,
 * 2 on a git error or a missing Limits row.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const SCRIPT = join(REPO_ROOT, 'packages/harness/src/bin/slice-size.ts');
const AGENTS = readFileSync(join(REPO_ROOT, 'AGENTS.md'), 'utf8');

/** Parent env without GIT_* variables, so the temp repos never point at the real one. */
function cleanEnv(): NodeJS.ProcessEnv {
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  return env;
}

/** `n` distinct lines, each ending in a newline. */
const lines = (n: number, prefix = 'line') =>
  Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`).join('\n') + '\n';

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temp SHA-256 repo whose base commit (tagged `base`) holds AGENTS.md and `files`. */
function makeRepo(agentsMd = AGENTS, files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'slice-size-'));
  temps.push(dir);
  const git = (...args: string[]) => {
    const res = spawnSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: dir, encoding: 'utf8', env: cleanEnv() },
    );
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  git('init', '-q', '-b', 'main', '--object-format=sha256');
  write('AGENTS.md', agentsMd);
  write('docs/specs/README.md', '# Specs\n');
  for (const [path, text] of Object.entries(files)) write(path, text);
  git('add', '-A');
  git('commit', '-q', '--no-verify', '-m', 'base');
  git('tag', 'base');
  return { dir, git, write };
}

const sliceSize = (dir: string, base = 'base') =>
  spawnSync(process.execPath, [SCRIPT, '--base', base], {
    cwd: dir,
    encoding: 'utf8',
    env: cleanEnv(),
  });

describe('vertical-slices', () => {
  it('AC-8: 50 source lines count; a 3,000-line pnpm-lock.yaml, 500 test-fixtures/ lines, 400 migrations/meta/ lines and whitespace-only changes do not; exit 0', () => {
    const table = lines(20, '| a |');
    const { dir, git, write } = makeRepo(AGENTS, { 'docs/notes.md': table });
    write('apps/worker/src/a.ts', lines(50, 'export const a ='));
    write('pnpm-lock.yaml', lines(3000, 'lock:'));
    write('test-fixtures/careers-pages/big.html', lines(250, '<li>'));
    write('packages/harness/test-fixtures/slices/x.md', lines(250, 'x'));
    write('packages/db/migrations/meta/0009_snapshot.json', lines(400, '"k":'));
    write('docs/notes.md', table.replaceAll('| a |', '|  a  |'));
    git('add', '-A');

    const res = sliceSize(dir);
    expect(res.stderr).toBe('');
    expect(res.stdout).toBe(
      'slice-size: 50 core lines (target 400, cap 600), specs touched: none\n',
    );
    expect(res.status).toBe(0);
  });

  it('AC-8: a 450-line change is over target (exit 0, Risks note); a 650-line change is over cap (exit 1); untracked files count', () => {
    const over = makeRepo();
    over.write('src/a.ts', lines(450, 'a')); // untracked
    const target = sliceSize(over.dir);
    expect(target.stdout).toBe(
      'slice-size: 450 core lines (target 400, cap 600), specs touched: none — over target: say why it is one slice under Risks\n',
    );
    expect(target.status).toBe(0);

    const big = makeRepo();
    big.write('src/a.ts', lines(650, 'a'));
    big.git('add', '-A');
    const cap = sliceSize(big.dir);
    expect(cap.stdout).toBe(
      'slice-size: 650 core lines (target 400, cap 600), specs touched: none — over cap\n',
    );
    expect(cap.status).toBe(1);
  });

  it('AC-8: changes to two spec files exit 1 and name both; README.md does not count as a spec', () => {
    const { dir, git, write } = makeRepo();
    write('docs/specs/a.md', lines(5, 'a'));
    write('docs/specs/b.md', lines(5, 'b'));
    write('docs/specs/README.md', '# Specs\nmore\n');
    git('add', '-A');

    const res = sliceSize(dir);
    expect(res.stdout).toBe(
      'slice-size: 11 core lines (target 400, cap 600), specs touched: docs/specs/a.md, docs/specs/b.md — more than one spec\n',
    );
    expect(res.status).toBe(1);
  });

  it('AC-8: a missing base ref, or a Limits table without the cap row, exits 2 with one slice-size: line on stderr', () => {
    const { dir } = makeRepo();
    const missing = sliceSize(dir, 'no-such-ref');
    expect(missing.stdout).toBe('');
    expect(missing.stderr).toMatch(/^slice-size: [^\n]*no-such-ref[^\n]*\n$/);
    expect(missing.status).toBe(2);

    const noCap = AGENTS.replace(/^\| Core lines per slice, hard cap .*\n/m, '');
    const repo = makeRepo(noCap);
    const res = sliceSize(repo.dir);
    expect(res.stdout).toBe('');
    expect(res.stderr).toMatch(/^slice-size: [^\n]*hard cap[^\n]*\n$/);
    expect(res.status).toBe(2);
  });
});
