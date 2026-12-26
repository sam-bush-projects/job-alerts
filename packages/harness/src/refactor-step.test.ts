/**
 * Spec: docs/specs/refactor-step.md (slice 1: AC-1 to AC-3; slice 2: AC-7; slice 3: AC-9).
 * AC-4 is a live procedure; AC-5, AC-6 and AC-8 are in refactor-check.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAgents, REPO_ROOT } from './agents.ts';
import { checkModels } from './models.ts';
import { section, table } from './specs.ts';

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
const ORDER = ['planner', 'test-writer', 'implementer', 'refactorer', 'reviewer'];

const refactorer = () => {
  const found = loadAgents().find((a) => a.file === 'refactorer');
  if (!found) throw new Error('.claude/agents/refactorer.md is missing');
  return found;
};
const part = (name: string) => section(refactorer().body, name).toLowerCase();
/** The numbered steps of implement-spec, lower-cased, each on one line. */
const skillSteps = () =>
  section(read('.claude/skills/implement-spec/SKILL.md'), 'Steps')
    .split(/^(?=\d+\. )/m)
    .filter((step) => /^\d+\. /.test(step))
    .map((step) => step.replace(/\s+/g, ' ').toLowerCase());
const RUNS = (name: string) => new RegExp(`\\brun(s|ning)? (the )?\`${name}\``);
/** The triggers of the undo, from "If the check fails" to "undo". */
const undoSentence = (step: string) => /\bif the check fails\b[^:]*\bundo\b/.exec(step)?.[0] ?? '';
const refactorStep = () => skillSteps().find((s) => RUNS('refactorer').test(s)) ?? '';

describe('refactor-step', () => {
  it('AC-1: five agents, and refactorer has its tools, model, effort, turns, model row and limit', () => {
    expect(loadAgents().map((a) => a.file)).toEqual([...ORDER].sort());
    const { tools, frontmatter } = refactorer();
    expect([...tools].sort()).toEqual(['Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Write']);
    expect(frontmatter).toMatchObject({ model: 'sonnet', effort: 'medium', maxTurns: '40' });
    expect(checkModels(REPO_ROOT)).toEqual([]);
    const row = table(section(read('docs/models.md'), 'Agents')).find(
      (r) => r['Runs']?.replaceAll('`', '') === 'refactorer',
    );
    expect([row?.['Model'], row?.['Effort']]).toEqual(['sonnet', 'medium']);
    const turns = /^Subagent turns\b.*$/m.exec(section(read('AGENTS.md'), 'Limits'))?.[0] ?? '';
    expect(turns).toMatch(/\brefactorer 40\b/);
  });

  it('AC-2: Inputs name the spec path, the slice and the base ref, and say there is no plan', () => {
    const inputs = part('Inputs');
    for (const input of ['spec path', 'slice', 'base ref']) expect(inputs).toContain(input);
    expect(inputs).toMatch(/\b(no|not|never|without)\b[^.\n]*\bplan\b/);
  });

  it('AC-2: Steps start from a passing check, name the four lenses and undo a red change', () => {
    const steps = part('Steps');
    const first = /^1\. .*$/m.exec(steps)?.[0] ?? '';
    expect(first).toContain('pnpm check');
    expect(first).toMatch(/\b(pass|fail|green)/);
    for (const lens of [/\breuse/, /\bsimplif/, /\befficien/, /\blevel\b/]) {
      expect(steps).toMatch(lens);
    }
    expect(steps).toMatch(/\b(undo|revert)[^\n]*\b(red|fail)|\b(red|fail)[^\n]*\b(undo|revert)/);
  });

  it('AC-2: Never forbids protected files, behaviour, dependency and out-of-diff changes', () => {
    const never = part('Never');
    for (const forbidden of [
      /\btests?\b/,
      /\bfixtures?\b/,
      /\bspecs?\b/,
      /acceptance criteria/,
      /\bmigrations?\b/,
      /behaviou?r/,
      /dependenc/,
      /(outside|not (already )?in)\b[^\n]*\bdiff\b/,
    ]) {
      expect(never).toMatch(forbidden);
    }
  });

  it('AC-3: implement-spec and the AGENTS.md Subagents list name the five agents in order', () => {
    const steps = skillSteps();
    const positions = ORDER.map((name) => steps.findIndex((s) => RUNS(name).test(s)));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    const listed = section(read('AGENTS.md'), 'Subagents')
      .split('\n')
      .flatMap((line) => /^\d+\. \**`([a-z-]+)`/.exec(line)?.[1] ?? []);
    expect(listed).toEqual(ORDER);
  });

  it('AC-3: the refactorer runs once per slice and is skipped when no source file changed', () => {
    const step = refactorStep();
    expect(step).toMatch(/\bonce\b[^.]*\bslice\b/);
    expect(step).toMatch(/\bskip.{0,80}\bno source\b|\bno source\b.{0,80}\bskip/);
  });

  it('AC-3: a snapshot and the file list are saved before the refactorer runs', () => {
    const step = refactorStep();
    expect(step).toMatch(/\bbefore it\b.*pnpm refactor:check --start.*\bafter it\b/);
    expect(step).toContain('$tmpdir');
    expect(step).toContain('git status --short -uall');
  });

  it('AC-3: afterwards the protected files are compared, and a changed one undoes the refactor', () => {
    const step = refactorStep();
    const protectedFiles = [/\btests?\b/, /\bfixtures?\b/, /\bspecs?\b/, /\bmigrations?\b/];
    const after = /\bafter it\b.*?(?=\bif the check fails\b|$)/.exec(step)?.[0] ?? '';
    expect(after).toContain('pnpm refactor:check <tree>');
    const undo = undoSentence(step);
    expect(undo).toMatch(/\bchanged\b/);
    for (const file of protectedFiles) {
      expect(after, 'compared').toMatch(file);
      expect(undo, 'undo trigger').toMatch(file);
    }
  });

  it('AC-3: each undo trigger undoes the refactor, and the review still happens', () => {
    const step = refactorStep();
    const undo = undoSentence(step);
    for (const trigger of [
      /\bthe check fails\b/,
      /\boutside\b.{0,40}\bslice\b.*\bchanged\b/,
      /turn (cap|limit)|maxturns/,
    ]) {
      expect(undo).toMatch(trigger);
    }
    expect(step, 'the session runs the check itself').toMatch(/\bafter it\b.*pnpm check/);
    expect(step).toMatch(/\bundo|\brestore|\bput\b.{0,60}\bback\b/);
    expect(step).toMatch(/\b(go on|goes on|continue|proceed)\b.{0,80}\breview/);
  });

  it('AC-7: implement-spec runs refactor:check around the refactorer, and non-zero undoes', () => {
    const step = refactorStep();
    expect(step).toMatch(/\bbefore it\b.*pnpm refactor:check --start.*\bafter it\b/);
    expect(step).toMatch(/\bafter it\b.*pnpm refactor:check <tree>/);
    const onFailure = step.split(/\.\s/).filter((sentence) => sentence.includes('non-zero'));
    expect(onFailure.join(' ')).toMatch(/\bundo\b|\bfailed refactor\b/);
  });

  it("AC-7: open-pr step 6 counts the refactor:check script among the agents' own limits", () => {
    const skill = read('.claude/skills/open-pr/SKILL.md');
    const limits = /^ *- .*changes the agents' own limits.*$/m.exec(skill)?.[0] ?? '';
    expect(limits).toMatch(/`refactor:check`[^;]*scripts in `package\.json`/);
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(scripts['refactor:check']).toBe('node packages/harness/src/bin/refactor-check.ts');
  });

  it('AC-9: implement-spec undoes a failed refactor with --undo, then checks again', () => {
    const step = refactorStep();
    const onFailure = step.slice(step.indexOf('if the check fails'));
    expect(onFailure).toMatch(/pnpm refactor:check --undo <tree>.*\bpnpm check\b/);
    // The sandbox blocks shell writes under .claude/, so --undo can't restore a file there.
    expect(onFailure).toMatch(/\bwrite\b[^.]{0,80}\.claude\/|\.claude\/[^.]{0,80}\bwrite\b/);
  });

  it('AC-9: implement-spec no longer copies files, and still compares the file list', () => {
    const step = refactorStep();
    expect(step).not.toMatch(/\bcop(y|ies|ied|ying)\b/);
    expect(step).toMatch(/\bafter it\b.*\bcompare\b[^.]*git status --short -uall/);
  });

  it('AC-9: the PR template has the Refactor: line under Commands run', () => {
    const commands = section(read('.github/pull_request_template.md'), 'Commands run');
    const line = /^- Refactor:.*$/m.exec(commands)?.[0] ?? '';
    for (const value of ['changes', 'nothing to change', 'undone', 'skipped']) {
      expect(line).toContain(value);
    }
  });

  it('AC-9: open-pr puts the Refactor: line under Commands run', () => {
    const steps = section(read('.claude/skills/open-pr/SKILL.md'), 'Steps');
    const line = steps.split('\n').find((l) => l.includes('Refactor:')) ?? '';
    expect(line).toContain('Commands run');
    for (const value of ['changes', 'nothing to change', 'undone', 'skipped']) {
      expect(line).toContain(value);
    }
  });
});
