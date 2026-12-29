/** Spec: docs/specs/usage-handoff.md (AC-7). `pnpm handoffs` against temp git repos. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const SCRIPT = join(REPO_ROOT, 'packages/harness/src/bin/handoffs.ts');
const NOTHING = 'handoffs: nothing to pick up';

/** Parent env without GIT_* variables, so the temp repo never points at the real one. */
const env = Object.fromEntries(
  // eslint-disable-next-line no-restricted-properties -- children inherit the parent env
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

const temps: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function temp(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'handoffs-')));
  temps.push(dir);
  return dir;
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/** A repo on `main` with `files` committed and `origin/main` at the same commit. */
function repo(files: Record<string, string>) {
  const dir = temp();
  const git = (...args: string[]) => {
    const config = ['user.name=t', 'user.email=t@example.com', 'commit.gpgsign=false'];
    const flags = config.flatMap((c) => ['-c', c]);
    const res = spawnSync('git', [...flags, ...args], { cwd: dir, encoding: 'utf8', env });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout;
  };
  git('init', '-q', '-b', 'main');
  write(dir, files);
  git('add', '-A');
  git('commit', '-q', '--no-verify', '--allow-empty', '-m', 'start');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  return { dir, git };
}

const run = (cwd: string, extra: Record<string, string> = {}) =>
  spawnSync(process.execPath, [SCRIPT], {
    cwd,
    encoding: 'utf8',
    env: { ...env, ...extra },
    timeout: 20_000,
  });

/** The `open:` lines of a run that must exit 0. */
function openLines(cwd: string): string[] {
  const res = run(cwd);
  expect(res.status, res.stderr).toBe(0);
  return res.stdout.split('\n').filter((line) => line.startsWith('open:'));
}

function lines(cwd: string): string[] {
  const res = run(cwd);
  expect(res.status, res.stderr).toBe(0);
  return res.stdout.split('\n');
}

const spec = (status: string) => `---\nstatus: ${status}\n---\n\n# demo\n`;

/** A handoff for `docs/specs/<slug>.md` with a slice per state, or `spec: none` without states. */
function handoff(slug: string | undefined, now: string | undefined, states: string[] = []) {
  const rows = states.map((state, i) => `| ${i + 1} | ${state} | b${i + 1} | |`);
  const slices = slug
    ? `## Plan\n\nReviewed.\n\n## Slices\n\n| # | State | Branch | PR |\n| - | - | - | - |\n${rows.join('\n')}\n\n`
    : '';
  const next = `## Next session\n\nStart line: \`Go on\`.\n${now ? `\nNow: ${now}\n` : ''}`;
  const path = slug ? `docs/specs/${slug}.md` : 'none';
  return `---\nspec: ${path}\n---\n\n# demo: handoff\n\n${slices}${next}`;
}

/** A spec with a `status:` and its handoff. */
const specced = (slug: string, status: string, now: string | undefined, states: string[]) => ({
  [`docs/specs/${slug}.md`]: spec(status),
  [`docs/handoffs/${slug}.md`]: handoff(slug, now, states),
});

const TEMPLATE = {
  'docs/handoffs/_template.md': handoff(undefined, 'branch <name>, next action <one step>.'),
};

const AB = {
  ...TEMPLATE,
  // b.md first, so that the order can only come from the file names.
  'docs/handoffs/b.md': handoff(undefined, 're-run CI'),
  ...specced('a', 'approved', 'run the AC-3 test', ['merged', 'in progress', 'not started']),
};
const A_LINE = 'open: docs/handoffs/a.md · slice 2 in progress · Now: run the AC-3 test';
const B_LINE = 'open: docs/handoffs/b.md · no slices · Now: re-run CI';

describe('usage-handoff', () => {
  it('AC-7: lists each open handoff by file name with its first unmerged slice and Now: line', () => {
    const { dir, git } = repo(AB);
    const state = () => [git('status', '--porcelain'), git('for-each-ref')];
    const before = state();
    expect(openLines(dir)).toEqual([A_LINE, B_LINE]);
    expect(lines(dir)).not.toContain(NOTHING);
    expect(state(), 'read-only').toEqual(before);
  });

  it('AC-7: the first slice not merged is named whatever its state', () => {
    const { dir } = repo({
      ...specced('a', 'approved', 'wait', ['merged', 'in review', 'not started']),
      ...specced('b', 'approved # draft | approved', 'start', ['not started', 'not started']),
    });
    expect(openLines(dir)).toEqual([
      'open: docs/handoffs/a.md · slice 2 in review · Now: wait',
      'open: docs/handoffs/b.md · slice 1 not started · Now: start',
    ]);
  });

  it('AC-7: says all slices merged when only a live check is left, and Now: none without one', () => {
    const { dir } = repo({
      ...specced('a', 'approved', 'run the live check', ['merged', 'merged']),
      ...specced('b', 'approved', undefined, ['in progress']),
      // The template's placeholders are not a filled line.
      ...specced('c', 'approved', 'branch <name>, next action <one step>.', ['merged']),
    });
    expect(openLines(dir)).toEqual([
      'open: docs/handoffs/a.md · all slices merged · Now: run the live check',
      'open: docs/handoffs/b.md · slice 1 in progress · Now: none',
      'open: docs/handoffs/c.md · all slices merged · Now: none',
    ]);
  });

  it('AC-7: a handoff of an implemented or superseded spec is not open', () => {
    const finished = {
      ...specced('done', 'implemented # draft | approved | implemented', 'x', ['merged']),
      ...specced('old', 'superseded', 'x', ['not started']),
    };
    expect(openLines(repo({ ...AB, ...finished }).dir)).toEqual([A_LINE, B_LINE]);
    const none = repo({ ...TEMPLATE, ...finished }).dir;
    expect(openLines(none)).toEqual([]);
    expect(lines(none)).toContain(NOTHING);
  });

  it('AC-7: with no handoffs it says there is nothing to pick up', () => {
    for (const files of [TEMPLATE, {}]) {
      const { dir } = repo(files);
      expect(lines(dir)).toContain(NOTHING);
      expect(openLines(dir)).toEqual([]);
    }
  });

  it('AC-7: still lists a handoff with broken frontmatter, so its work is not hidden', () => {
    const { dir } = repo({ 'docs/handoffs/a.md': '# a\n\n## Next session\n\nNow: fix me\n' });
    expect(openLines(dir)).toEqual(['open: docs/handoffs/a.md · broken frontmatter · Now: fix me']);
  });

  it('AC-7: works from a subfolder, and reads the handoffs that are not committed', () => {
    const { dir } = repo(AB);
    write(dir, {
      'docs/handoffs/c.md': handoff(undefined, 'commit me'),
      'apps/web/x.txt': 'x',
    });
    const all = [A_LINE, B_LINE, 'open: docs/handoffs/c.md · no slices · Now: commit me'];
    expect(openLines(join(dir, 'apps/web'))).toEqual(all);
    expect(openLines(join(dir, 'docs/handoffs'))).toEqual(all);
  });

  it('AC-7: outside git it exits 1 with one handoffs: line on stderr and no stdout', () => {
    const dir = temp();
    write(dir, AB);
    const res = run(dir, { GIT_CEILING_DIRECTORIES: dirname(dir) });
    expect(res.stderr).toMatch(/^handoffs: [^\n]+\n$/);
    expect(res.stdout).toBe('');
    expect(res.status).toBe(1);
  });

  it('AC-7: handoffs() returns the output and code, and pnpm handoffs runs the script', async () => {
    const { dir } = repo(AB);
    // eslint-disable-next-line no-restricted-properties -- git in handoffs() inherits this env
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('GIT_')) vi.stubEnv(key, undefined);
    }
    const { handoffs } = await import('./handoffs-cli.ts');
    const result = handoffs(dir);
    expect(result).toMatchObject({ stderr: '', code: 0 });
    expect(result.stdout).toContain(`${A_LINE}\n${B_LINE}\n`);

    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(scripts['handoffs']).toBe('node packages/harness/src/bin/handoffs.ts');
  });
});
