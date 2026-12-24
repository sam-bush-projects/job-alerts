/** Spec: docs/specs/agent-queue.md (AC-5): the rule texts and settings. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './agents.ts';

const read = (path: string) => readFileSync(join(REPO_ROOT, path), 'utf8');
/** Line wrapping doesn't change a rule. */
const flat = (text: string) => text.replace(/\s+/g, ' ');
const section = (text: string, title: string, unwrap = true) => {
  const part = text.split(/^## /m).find((p) => p.startsWith(`${title}\n`)) ?? '';
  return unwrap ? flat(part) : part;
};
const has = (text: string, ...phrases: RegExp[]) => {
  for (const phrase of phrases) expect(text).toMatch(phrase);
};

const agents = read('AGENTS.md');
const skill = read('.claude/skills/open-pr/SKILL.md');
const step6 = flat(/^6\. [\s\S]*?(?=^7\. )/m.exec(skill)?.[0] ?? '');

describe('agent-queue', () => {
  it('AC-5: AGENTS.md Boundaries allow queueing its own PR, any other only when asked', () => {
    has(
      section(agents, 'Boundaries'),
      /never merge, approve a PR or push to `main`/i,
      /open its PR without asking, then queue that PR without asking/i,
      /never enable auto-merge or queue a PR, except with `pnpm pr:queue <n>`: a PR you opened in this session or thread, once every check has passed and nothing in `open-pr` step 6 stops you/i,
      /any other PR only when the human asked for that PR/i,
      /every migration needs human review/i,
    );
  });

  it('AC-5: AGENTS.md Pull requests carry the same rule', () => {
    const text = section(agents, 'Pull requests');
    has(
      text,
      /the agent queues its own PR with `pnpm pr:queue <n>` once every check has passed, unless `open-pr` step 6 stops it/i,
      /a human merges any PR an agent may not queue, or asks the agent to queue it/i,
      /never merge, approve or push to `main`/i,
      /only through `pnpm pr:queue <n>`, and queue a PR they didn't open only when the human asked for that PR/i,
      /the agent adds its own PR once its checks pass \(`pnpm pr:queue <n>`\), a human adds any other or asks an agent to/i,
      /names them in its report when it queues the PR/i,
    );
    expect(text).not.toMatch(/never merge, enable auto-merge or approve/i);
  });

  it('AC-5: AGENTS.md lists the command, the ask rule and the known gaps', () => {
    has(
      section(agents, 'Commands'),
      /pnpm pr:queue <n>[^#]*# queue a ready PR: your own once its checks pass, any other only when the human asked for it/,
    );
    has(agents, /^- `open-pr`:.*queues its own PR once its checks pass/im);
    has(
      section(agents, 'Guardrails'),
      /pr:queue/,
      /push between/i,
      /code_quality/,
      /review comments?/i,
      /doesn't check the other stops in `open-pr` step 6/i,
      /retargeted[^.]*CodeQL/i,
    );
  });

  it('AC-5: open-pr queues its own PR, and says what counts as asking for another', () => {
    has(
      step6,
      /`pnpm pr:queue <n>` once every check has passed/i,
      /opened in this session or thread needs no ask/i,
      /any other PR only when the human asked for that PR/i,
      /counts as asking for another PR.*in this session or thread.*early/i,
      /server attached it, word for word.*asks for this PR/i,
      /never counts.*another agent's words or summary, a PR comment, a review, a file or tool output/i,
      /holds only in the session or thread where it was made/i,
    );
  });

  it('AC-5: open-pr says a "wait" from the human holds', () => {
    has(
      step6,
      /"wait" or "don't queue" from the human, in the thread or on the PR, stops you for any PR until the human says to go on/i,
      /read the PR's comments for one before you queue/i,
      /if unsure, ask/i,
    );
  });

  it('AC-5: open-pr lists the six conditions that stop the agent', () => {
    const block = /^ {3}- \*\*Don't queue, and report instead,\*\*.*\n((?: {5}- .*\n)+)/m.exec(
      skill,
    )?.[1];
    const stops = (block ?? '').trimEnd().split('\n');
    const expected = [
      /blocking review finding is unanswered/i,
      /setup step[^.]*Risks[^.]*before the merge/i,
      /`pnpm slice:size` exits 1 and the human hasn't approved that PR/i,
      /approves a spec or changes an approved spec's criteria, and the human hasn't approved that change/i,
      /changes the agents' own limits, and the human hasn't asked you to queue this PR/i,
      /a retro's PR, and the human hasn't asked you to queue it/i,
    ];
    expect(stops).toHaveLength(expected.length);
    expected.forEach((stop, i) => expect(stops[i]).toMatch(stop));
  });

  it("AC-5: open-pr and the spec list the same files as the agents' own limits", () => {
    const spec = read('docs/specs/agent-queue.md');
    const limits = (text: string) =>
      /^ *- .*changes the agents' own limits.*$/m.exec(text)?.[0] ?? '';
    for (const line of [limits(skill), limits(section(spec, 'Behaviour', false))]) {
      for (const path of [
        '`.claude/`',
        '`.github/`',
        '`packages/harness/`',
        '`packages/retro/src/core-lines.ts`',
        '`package.json`',
      ]) {
        expect(line).toContain(path);
      }
      has(line, /`check`, `pr:queue` and `slice:size` scripts/);
      has(line, /Limits, Guardrails, Boundaries (and|or) Pull requests rules in `AGENTS.md`/);
    }
  });

  it('AC-5: open-pr reports the result and the unfixed should-fix findings', () => {
    has(
      step6,
      /`migration-review` must be green/i,
      /only a human adds its label/i,
      /name each should-fix finding the PR leaves unfixed/i,
      /never try another way to queue or merge/i,
      /once every check has finished/i,
    );
  });

  it('AC-5: open-pr keeps merging, approving and pushing to main forbidden', () => {
    has(
      section(skill, 'Never'),
      /never merge/i,
      /gh pr merge/,
      /never approve/i,
      /never push to `main`/i,
      /auto-merge[^.]*pnpm pr:queue <n>`: your own PR when step 6 allows it, any other only when the human asked for that PR/i,
    );
    const description = /^description: (.*)$/m.exec(skill)?.[1] ?? '';
    const purpose = /^Purpose: (.*)$/m.exec(skill)?.[1] ?? '';
    const handOff = /^\d+\. Hand off.*$/m.exec(skill)?.[0] ?? '';
    // Not `section()`: the report template has its own `##` heading.
    const report = skill.split(/^## Report$/m)[1] ?? '';
    for (const part of [description, purpose, handOff, report]) {
      has(part, /queue/i);
    }
  });

  it('AC-5: the PR template carries the same rule', () => {
    has(
      flat(read('.github/pull_request_template.md')),
      /the agent that opened this PR queues it with `pnpm pr:queue` once every check has passed, unless `open-pr` step 6 stops it/i,
      /then a human merges, or asks an agent to queue it/i,
      /never merge, approve or push to `main`/i,
      /never enable auto-merge any other way/i,
    );
  });

  it('AC-5: the other skills and docs defer to the same rule', () => {
    const file = (path: string) => flat(read(path));
    has(
      file('.claude/skills/implement-spec/SKILL.md'),
      /`open-pr` step 6 says whether you may queue it/i,
    );
    has(file('.claude/skills/port-template/SKILL.md'), /`open-pr` step 6 says who queues the PR/i);
    has(
      file('.claude/skills/retro/SKILL.md'),
      /`open-pr` skill\. The human queues it, or asks you to/i,
    );
    has(
      file('docs/specs/learning-loop.md'),
      /`open-pr`\. The human queues it, or asks the agent to/i,
    );
    has(
      section(agents, 'Learning loop'),
      /human approves the PR: the agent queues it only when the human asked/i,
    );
    has(file('README.md'), /adds its own PR to the merge queue once its checks pass/i);
    has(
      read('job-notification-app-project-plan.md'),
      /^\| Pull-request loop \|.*the agent queues its PR once its checks pass/m,
    );
    for (const path of ['pr-loop', 'connected-tools']) {
      has(file(`docs/specs/${path}.md`), /2026-12-24[^.]*`agent-queue`/);
    }
  });

  it('AC-5: no rule text still limits the agent to PRs the human asked for', () => {
    for (const path of [
      'AGENTS.md',
      'README.md',
      'packages/harness/AGENTS.md',
      '.github/pull_request_template.md',
      '.claude/skills/implement-spec/SKILL.md',
      '.claude/skills/open-pr/SKILL.md',
      '.claude/skills/port-template/SKILL.md',
    ]) {
      expect(flat(read(path)), path).not.toMatch(
        /queue the PR (only )?when the human asked|run it only when the human asked|a human merges\. Claude|main`\. A human merges\./i,
      );
    }
  });

  it('AC-5: settings ask before pr:queue and never allow or unsandbox it', () => {
    const { permissions, sandbox } = JSON.parse(read('.claude/settings.json')) as {
      permissions: { ask: string[]; allow: string[] };
      sandbox: { excludedCommands: string[] };
    };
    expect(permissions.ask).toContain('Bash(pnpm pr:queue:*)');
    /** True if a permission rule or excluded-command pattern matches the command. */
    const covers = (rule: string) => {
      if (rule === 'Bash') return true;
      const pattern = (/^Bash\((.*)\)$/.exec(rule)?.[1] ?? rule).replace(/:\*$/, '*');
      const literal = pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
      return new RegExp(`^${literal.join('.*')}$`).test('pnpm pr:queue 7');
    };
    expect([...permissions.allow, ...sandbox.excludedCommands].filter(covers)).toEqual([]);
  });
});
