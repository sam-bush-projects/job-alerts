import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';
import { checkHandoffs } from './handoffs.ts';
import { readLimit, section } from './specs.ts';

const HOOKS_DIR = join(REPO_ROOT, '.claude', 'hooks');
const now = () => Math.floor(Date.now() / 1000);
const soon = () => now() + 3600;
const win = (used_percentage: number, resets_at = soon()) => ({ used_percentage, resets_at });
const model = { display_name: 'Test Model' };

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'usage-'));
  temps.push(dir);
  return dir;
}

function sh(args: string[], input: unknown, env: Record<string, string>, cwd: string) {
  return spawnSync(args[0]!, args.slice(1), {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    cwd,
    env,
    timeout: 20_000,
  });
}

/** A temp project; `threshold: null` leaves the Limits row out. */
function project(threshold: number | null = 85) {
  const dir = temp();
  mkdirSync(join(dir, '.claude'));
  const row =
    threshold === null ? '' : `| Usage handoff threshold | usage-watch.ts | ${threshold} |\n`;
  writeFileSync(
    join(dir, 'AGENTS.md'),
    `## Limits\n\n| Limit | Where | Value |\n| --- | --- | --- |\n${row}`,
  );
  const file = join(dir, '.claude', 'usage.json');
  const run = (script: 'statusline' | 'usage-watch', input: unknown) =>
    sh(
      [process.execPath, join(HOOKS_DIR, `${script}.ts`)],
      input,
      { PATH: '/usr/bin:/bin', HOME: dir, CLAUDE_PROJECT_DIR: dir },
      dir,
    );
  const usage = (windows: object) => writeFileSync(file, JSON.stringify({ at: now(), ...windows }));
  const watch = (session_id = 'a', hook_event_name = 'PostToolUse', extra: object = {}) =>
    run('usage-watch', { session_id, hook_event_name, ...extra });
  return { file, run, usage, watch };
}

type Result = ReturnType<typeof sh>;
function expectOutput(res: Result, stdout: string) {
  expect([res.status, res.stdout], res.stderr).toEqual([0, stdout]);
}
function hookOutput(res: Result) {
  expect(res.status, res.stderr).toBe(0);
  expect(res.stdout, 'no hook output').not.toBe('');
  return (
    JSON.parse(res.stdout) as {
      hookSpecificOutput: { hookEventName: string; additionalContext: string };
    }
  ).hookSpecificOutput;
}
const warnings = (res: Result) =>
  hookOutput(res).additionalContext.match(/^usage-watch:/gm)?.length;

const readRepo = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');

/** A temp root with an approved docs/specs/demo.md and `handoffs` (file name → text). */
function handoffRoot(handoffs: Record<string, string>): string {
  const root = temp();
  const files = Object.entries(handoffs).map(([name, text]) => [`docs/handoffs/${name}`, text]);
  files.push(['docs/specs/demo.md', '---\nstatus: approved\n---\n\n# demo\n']);
  for (const [path, text] of files) {
    mkdirSync(dirname(join(root, path!)), { recursive: true });
    writeFileSync(join(root, path!), text!);
  }
  return root;
}
/** A handoff with `spec:` set to `spec` and the given `##` sections. */
function handoff(spec: string, sections: Record<string, string>): string {
  const body = Object.entries(sections).map(([name, text]) => `## ${name}\n\n${text}\n`);
  return `---\nspec: ${spec}\n---\n\n# demo: handoff\n\n${body.join('\n')}`;
}
const NOW = 'Now: branch claude/fix-ci, nothing uncommitted, pnpm check passed; re-run CI.';
const needsNow = (file: string) =>
  `handoffs: docs/handoffs/${file}: spec: none needs a Now: line in Next session`;
const deleteIt = (file: string, status: string) =>
  `handoffs: docs/handoffs/${file}: spec is ${status}; delete this handoff`;
/** A handoff's slice table with one slice. */
const slices = (state: string, n = 1) =>
  `| # | State | Branch | PR |\n| - | - | - | - |\n| ${n} | ${state} | feat/one | |`;

describe('usage-handoff', () => {
  it('AC-1: statusline saves the windows it is given to .claude/usage.json and prints them', () => {
    const { file, run } = project();
    const five_hour = win(23.5);
    expectOutput(run('statusline', { model, rate_limits: { five_hour } }), 'Test Model · 5h 24%\n');
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(saved['five_hour']).toEqual(five_hour);
    expect(saved).not.toHaveProperty('seven_day');
    expect(Math.abs(now() - (saved['at'] as number))).toBeLessThan(60);

    const both = { five_hour: win(23), seven_day: win(41) };
    expectOutput(run('statusline', { model, rate_limits: both }), 'Test Model · 5h 23% · 7d 41%\n');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject(both);
  });

  it('AC-1: with no window, statusline prints the model and leaves the file alone', () => {
    for (const rate_limits of [undefined, { spend_limit: win(99) }]) {
      const { file, run } = project();
      expectOutput(run('statusline', { model, rate_limits }), 'Test Model\n');
      expect(existsSync(file)).toBe(false);
      writeFileSync(file, 'old');
      expectOutput(run('statusline', { model, rate_limits }), 'Test Model\n');
      expect(readFileSync(file, 'utf8')).toBe('old');
    }
  });

  it('AC-1: statusline prints nothing on bad input, and still prints when the write fails', () => {
    const { file, run } = project();
    expectOutput(run('statusline', 'not json'), '');
    mkdirSync(file);
    expectOutput(
      run('statusline', { model, rate_limits: { five_hour: win(50) } }),
      'Test Model · 5h 50%\n',
    );
  });

  it('AC-2: at 87% usage-watch tells the model to hand off, naming the event it ran on', () => {
    for (const event of ['PostToolUse', 'UserPromptSubmit']) {
      const p = project();
      const reset = soon();
      p.usage({ five_hour: win(87, reset) });
      const at = new Date(reset * 1000).toISOString().slice(0, 16).replace('T', ' ');
      expect(hookOutput(p.watch('a', event))).toEqual({
        hookEventName: event,
        additionalContext:
          `usage-watch: 5-hour limit at 87% (resets ${at} UTC). Finish the current step, ` +
          'update the handoff (docs/handoffs/<slug>.md, Now: line), tell the human, and end the ' +
          'session. Commit and push only as AGENTS.md Boundaries allow.',
      });
    }
  });

  it('AC-2: it warns once per session and window, and a subagent uses up no warning', () => {
    const p = project();
    const reset = soon();
    p.usage({ five_hour: win(87, reset) });
    expectOutput(p.watch('a', 'PostToolUse', { agent_id: 'agent-1' }), '');
    expect(warnings(p.watch('a'))).toBe(1);
    expectOutput(p.watch('a'), '');
    expectOutput(p.watch('a', 'UserPromptSubmit'), '');
    expect(warnings(p.watch('b'))).toBe(1);
    expectOutput(p.watch('a'), '');
    p.usage({ five_hour: win(87, reset + 18_000) });
    expect(warnings(p.watch('a'))).toBe(1);
  });

  it('AC-2: the Limits row sets the threshold (85 without one) for each window', () => {
    for (const [threshold, used, warns] of [
      [85, 84, false],
      [85, 85, true],
      [90, 87, false],
      [null, 84, false],
      [null, 85, true],
    ] as const) {
      const p = project(threshold);
      p.usage({ five_hour: win(used) });
      if (warns) expect(warnings(p.watch())).toBe(1);
      else expectOutput(p.watch(), '');
    }
    const p = project();
    p.usage({ five_hour: win(87), seven_day: win(95) });
    expect(warnings(p.watch())).toBe(2);
  });

  it('AC-2: after the reset, with no file, a corrupt file or bad input it is silent and exits 0', () => {
    const p = project();
    expectOutput(p.watch(), '');
    writeFileSync(p.file, '{ not json');
    expectOutput(p.watch(), '');
    p.usage({ five_hour: win(99, now() - 60) });
    expectOutput(p.watch(), '');
    expectOutput(p.run('usage-watch', 'not json'), '');
  });

  it('AC-3: the status line, the hook, the ignored files and the threshold are configured', () => {
    const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
    interface Handler {
      type?: string;
      command?: string;
      timeout?: number;
    }
    const settings = JSON.parse(read('.claude/settings.json')) as {
      statusLine?: Handler;
      hooks: Record<string, { matcher?: string; hooks: Handler[] }[] | undefined>;
    };
    expect(settings.statusLine?.type).toBe('command');
    expect(settings.statusLine?.command).toMatch(/hooks\/run\.sh.*hooks\/statusline\.ts/);
    for (const event of ['UserPromptSubmit', 'PostToolUse']) {
      const group = settings.hooks[event]?.find((g) =>
        g.hooks.some((h) => /hooks\/run\.sh.*hooks\/usage-watch\.ts/.test(h.command ?? '')),
      );
      expect(group, `${event} does not run usage-watch`).toBeDefined();
      expect(['', '*'], `${event} matcher`).toContain(group!.matcher ?? '');
      expect(group!.hooks[0]!.timeout, `${event} timeout`).toBe(10);
    }
    const ignored = read('.gitignore').split('\n');
    expect(ignored).toContain('.claude/usage.json');
    expect(ignored).toContain('.claude/usage-warned.json');
    expect(readLimit(read('AGENTS.md'), 'Usage handoff threshold')).toBe(85);
  });

  it('AC-3: without a usable Node, run.sh lets the two new scripts through, not guard-env', () => {
    // A `node` of the wrong major version first on PATH, and an empty HOME (no fnm).
    const home = temp();
    const fake = join(home, 'node');
    writeFileSync(
      fake,
      '#!/bin/sh\ncase "$1" in -v|--version) echo v18.0.0; exit 0;; esac\nexit 1\n',
    );
    chmodSync(fake, 0o755);
    const launch = (script: string) =>
      sh(
        ['/bin/sh', join(HOOKS_DIR, 'run.sh'), join(HOOKS_DIR, script)],
        {},
        { PATH: `${home}:/usr/bin:/bin`, HOME: home, CLAUDE_PROJECT_DIR: REPO_ROOT },
        REPO_ROOT,
      );
    for (const script of ['statusline.ts', 'usage-watch.ts']) {
      const res = launch(script);
      expectOutput(res, '');
      expect(res.stderr, script).toContain('node not found');
    }
    expect(launch('guard-env.ts').status).toBe(2);
  });

  it('AC-4: Sessions keeps the handoff current and hands off at the usage threshold', () => {
    const lines = section(readRepo('AGENTS.md'), 'Sessions').split('\n');
    expect
      .soft(
        lines.filter(
          (l) => /handoff/i.test(l) && /\bafter (every|each)( finished)? step\b/i.test(l),
        ),
        'a Sessions line says to update the handoff after every finished step',
      )
      .not.toEqual([]);
    expect
      .soft(
        lines.filter((l) => /\bhand off\b/i.test(l) && /\busage threshold\b/i.test(l)),
        'a Sessions line says to hand off at the usage threshold',
      )
      .not.toEqual([]);
  });

  it('AC-4: the handoff template has a Now: line in Next session', () => {
    const now = section(readRepo('docs/handoffs/_template.md'), 'Next session')
      .split('\n')
      .filter((l) => l.startsWith('Now:'));
    expect(now).toHaveLength(1);
    for (const part of [/\bbranch\b/i, /\buncommitted\b/i, /\bcheck\b/i, /\bnext action\b/i]) {
      expect.soft(now[0]).toMatch(part);
    }
  });

  it('AC-4: both skills name the Now: line where they write Next session', () => {
    /** The one numbered step or bullet under `heading` that starts with `start`. */
    const item = (skill: string, heading: string, start: string) => {
      const found = section(readRepo(`.claude/skills/${skill}/SKILL.md`), heading)
        .split(/^(?=\d+\. |- )/m)
        .filter((text) => text.startsWith(start));
      expect(found, `${skill}: "${start}" under ${heading}`).toHaveLength(1);
      expect(found[0]).toContain('Next session');
      return found[0];
    };
    for (const [skill, heading, start] of [
      ['implement-spec', 'Steps', '9. '],
      ['implement-spec', 'Steps', '13. '],
      ['implement-spec', 'Never', '- Never start a second slice'],
      ['open-pr', 'Steps', '2. '],
    ] as const) {
      expect.soft(item(skill, heading, start), `${skill} ${start}`).toContain('`Now:`');
    }
    // The review part of these two steps may name the line too, so only the part before it counts.
    for (const [skill, start] of [
      ['implement-spec', '9. '],
      ['open-pr', '2. '],
    ] as const) {
      const [handoff, review] = (item(skill, 'Steps', start) ?? '').split(
        /\brun (?:the )?`reviewer`/,
      );
      expect(review, `${skill} ${start} updates the handoff, then reviews`).toBeDefined();
      expect.soft(handoff, `${skill} ${start} before the review`).toContain('Next session');
      expect.soft(handoff, `${skill} ${start} before the review`).toContain('`Now:`');
    }
  });

  it('AC-5: a spec: none handoff needs only a Next session with a Now: line', () => {
    const root = handoffRoot({
      // No Plan or Slices section, and no spec whose name the file has to match.
      'ci-fix.md': handoff('none', { 'Next session': NOW }),
      // A slice table that would fail a handoff with a spec is not checked.
      'retro.md': handoff('none', {
        Slices: '| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | someday | | |',
        'Next session': `Start line: \`Finish the retro\`.\n\n${NOW}\n\nLessons: none.`,
      }),
    });
    expect(checkHandoffs(root)).toEqual([]);
  });

  it('AC-5: without a filled Now: line in Next session, spec: none gives exactly one error', () => {
    const cases: [string, Record<string, string>][] = [
      ['no Now: line', { 'Next session': 'Start line: `Fix CI`.' }],
      ['no Next session section', { Plan: 'Fix CI.' }],
      ['Now: in another section only', { Plan: NOW, 'Next session': 'Fix CI.' }],
      ['an empty Now: line', { 'Next session': 'Now:' }],
      [
        "the template's own Now: line",
        { 'Next session': section(readRepo('docs/handoffs/_template.md'), 'Next session') },
      ],
      ['an empty Now: line, text below', { 'Next session': 'Now:   \n\nStart line: `Fix CI`.' }],
    ];
    for (const [name, sections] of cases) {
      const root = handoffRoot({ 'ci-fix.md': handoff('none', sections) });
      expect.soft(checkHandoffs(root), name).toEqual([needsNow('ci-fix.md')]);
    }
  });

  it('AC-5: beside a spec: none handoff, ones with a spec are checked as before', () => {
    const sliced = {
      Plan: 'Reviewed.',
      Slices: '| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | in progress | | |',
      'Next session': 'Build slice 1 of docs/specs/demo.md.',
    };
    const spec = 'docs/specs/demo.md';
    expect(checkHandoffs(handoffRoot({ 'demo.md': handoff(spec, sliced) }))).toEqual([]);
    const root = handoffRoot({
      'a-none.md': handoff('none', { 'Next session': 'Start line: `Fix CI`.' }),
      'demo.md': handoff(spec, { Slices: sliced.Slices, 'Next session': NOW }),
      'other.md': handoff('docs/specs/missing.md', sliced),
    });
    expect(checkHandoffs(root)).toEqual([
      needsNow('a-none.md'),
      'handoffs: docs/handoffs/demo.md: missing section "Plan"',
      'handoffs: docs/handoffs/other.md: spec file docs/specs/missing.md does not exist',
    ]);
  });

  it('AC-9: a handoff of an implemented or superseded spec must be deleted', () => {
    // The status line of a real spec can carry a trailing `# comment`.
    const statuses = {
      done: 'implemented # draft | approved | implemented | superseded',
      old: 'superseded',
      open: 'approved # draft | approved | implemented | superseded',
      new: 'draft',
    };
    const sections = { Plan: 'Reviewed.', Slices: slices('merged'), 'Next session': NOW };
    const names = Object.keys(statuses);
    const root = handoffRoot(
      Object.fromEntries(
        names.map((name) => [`${name}.md`, handoff(`docs/specs/${name}.md`, sections)]),
      ),
    );
    for (const [name, status] of Object.entries(statuses)) {
      writeFileSync(join(root, `docs/specs/${name}.md`), `---\nstatus: ${status}\n---\n`);
    }
    // The approved and draft specs' handoffs pass.
    expect(checkHandoffs(root)).toEqual([
      deleteIt('done.md', 'implemented'),
      deleteIt('old.md', 'superseded'),
    ]);
  });

  it('AC-9: a finished handoff that is broken in other ways gets only the delete message', () => {
    const spec = 'docs/specs/demo.md';
    const cases: [string, Record<string, string>][] = [
      ['missing sections', { Plan: 'Reviewed.' }],
      ['bad slice rows', { Plan: 'x', Slices: slices('someday'), 'Next session': NOW }],
      ['wrong slice numbers', { Plan: 'x', Slices: slices('merged', 7), 'Next session': NOW }],
    ];
    for (const [name, sections] of cases) {
      const root = handoffRoot({ 'demo.md': handoff(spec, sections) });
      writeFileSync(
        join(root, spec),
        `---\nstatus: implemented\n---\n\n## Slices\n\n| # | ACs |\n| - | - |\n| 1 | AC-1 |\n`,
      );
      expect.soft(checkHandoffs(root), name).toEqual([deleteIt('demo.md', 'implemented')]);
    }
  });

  it('AC-9: the workflow and implement-spec say to delete a finished handoff', () => {
    /** The one numbered step under `heading` of `path` that has the number `n`. */
    const step = (path: string, heading: string, n: number) => {
      const found = section(readRepo(path), heading)
        .split(/^(?=\d+\. |- )/m)
        .filter((text) => text.startsWith(`${n}. `));
      expect(found, `${path}: step ${n} under ${heading}`).toHaveLength(1);
      return found[0]!.replace(/\s+/g, ' ');
    };
    const deletes = /\bdelet(e|es|ing)\b[^.]*\bhandoff\b/i;
    expect.soft(step('docs/specs/README.md', 'Workflow', 6), 'README step 6').toMatch(deletes);
    const skill = step('.claude/skills/implement-spec/SKILL.md', 'Steps', 14);
    expect.soft(skill, 'implement-spec step 14').toMatch(deletes);
    expect.soft(skill, 'implement-spec step 14 names the PR').toMatch(/\bPR\b[^.]*\bfinishes\b/i);
    // No handoff in this repo is left over from a finished spec.
    expect(checkHandoffs(REPO_ROOT)).toEqual([]);
  });

  it('AC-10: the resume skill picks up from the Now: line on the branch and deletes with -d', () => {
    const skill = readRepo('.claude/skills/resume/SKILL.md');
    const steps = section(skill, 'Steps');
    expect.soft(steps).toContain('pnpm handoffs');
    expect.soft(steps).toContain('`Now:`');
    expect.soft(steps).toContain('git branch -d');
    expect
      .soft(steps.replace(/\s+/g, ' '), 'reads the handoff again after switching branch')
      .toMatch(/\bswitch to the branch\b.*\bread(ing)? (the |that )?handoff\b[^.]*\bagain\b/i);
  });

  it('AC-10: resume never runs -D, deletes a remote branch or reviews a plan again', () => {
    const never = section(readRepo('.claude/skills/resume/SKILL.md'), 'Never');
    const rules = never.split('\n').filter((line) => /\bnever\b/i.test(line));
    const forbids = (pattern: RegExp) => rules.some((line) => pattern.test(line));
    expect.soft(forbids(/git branch -D\b/), 'git branch -D').toBe(true);
    expect.soft(forbids(/\bremote branch/i), 'remote branches').toBe(true);
    expect
      .soft(forbids(/\breview\b[^.]*\bplan\b[^.]*\bagain\b/i), 'reviewing a plan again')
      .toBe(true);
  });

  it('AC-10: AGENTS.md lists the resume skill and the pnpm handoffs command', () => {
    const agents = readRepo('AGENTS.md');
    expect.soft(section(agents, 'Skills')).toContain('`resume`');
    expect.soft(section(agents, 'Commands')).toMatch(/^pnpm handoffs\b/m);
  });
});
