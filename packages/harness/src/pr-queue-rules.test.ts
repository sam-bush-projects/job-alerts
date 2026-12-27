/** Spec: docs/specs/agent-queue.md (AC-5, AC-6): rule texts, settings and `guard-merge`. */
import { spawnSync } from 'node:child_process';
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

/** Runs the hook as Claude Code does. An empty reason means the command is allowed. */
function guardMerge(command: string) {
  const res = spawnSync('node', [join(REPO_ROOT, '.claude/hooks/guard-merge.ts')], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
    timeout: 30_000,
  });
  expect(res.status, res.stderr).toBe(0);
  if (!res.stdout.trim()) return { decision: 'allow', reason: '' };
  const { hookSpecificOutput: out } = JSON.parse(res.stdout) as {
    hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
  };
  return { decision: out.permissionDecision, reason: out.permissionDecisionReason };
}

const PULL = 'repos/o/r/pulls/7';
const mutation = (name: string) =>
  `gh api graphql -f query='mutation { ${name}(input: {pullRequestId: "x"}) { clientMutationId } }'`;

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
    const own = section(agents, 'Pull requests');
    // Every session needs these, so they stay in AGENTS.md; the rest may sit in the rule file.
    has(
      own,
      /the agent queues its own PR with `pnpm pr:queue <n>` once every check has passed, unless `open-pr` step 6 stops it/i,
      /never merge, approve or push to `main`/i,
    );
    const text = `${own} ${flat(read('.claude/rules/pr.md'))}`;
    has(
      text,
      /a human merges any PR an agent may not queue, or asks the agent to queue it/i,
      /only through `pnpm pr:queue <n>`, and queue a PR they didn't open only when the human asked for that PR/i,
      /the agent adds its own PR once its checks pass \(`pnpm pr:queue <n>`\), a human adds any other or asks an agent to/i,
      /names them in its report when it queues the PR/i,
    );
    expect(text).not.toMatch(/never merge, enable auto-merge or approve/i);
  });

  it('AC-5: AGENTS.md lists the command and ask rule, the guardrails rule file the gaps', () => {
    has(
      section(agents, 'Commands'),
      /pnpm pr:queue <n>[^#]*# queue a ready PR: your own once its checks pass, any other only when the human asked for it/,
    );
    has(agents, /^- `open-pr`:.*queues its own PR once its checks pass/im);
    has(
      flat(read('.claude/rules/guardrails.md')),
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

  it('AC-5: open-pr reads what people wrote on the PR, before the stops', () => {
    const [reading = '', stops] = step6.split("- **Don't queue, and report instead,**");
    expect(stops, 'the stops come after the reading').toBeDefined();
    const calls = [...reading.matchAll(/gh api '([^']+)' --jq '([^']+)'/g)];
    const fields = new Map(calls.map(([, url = '', jq = '']) => [url, jq]));
    const list = (path: string) => fields.get(`repos/{owner}/{repo}/${path}?per_page=100`) ?? '';
    expect(list('issues/<n>/comments')).toMatch(/\.created_at, \.user\.login, \.body/);
    expect(list('pulls/<n>/reviews')).toMatch(/\.submitted_at, \.user\.login, \.state, \.body/);
    expect(list('pulls/<n>/comments')).toMatch(
      /\.created_at, \.id, \.in_reply_to_id, \.user\.login, \.body/,
    );
    has(
      reading,
      /`pnpm pr:queue` doesn't/,
      /full page of 100[^.]*`&page=2`/i,
      /only stop the queueing/i,
      /never counts as the ask, or as the "go on"[^.]*in the thread/i,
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
        '`eslint.config.js`',
        '`vitest.config.ts`',
        '`vitest.workspace-projects.ts`',
        '`tsconfig.json`',
        '`tsconfig.base.json`',
      ]) {
        expect(line).toContain(path);
      }
      has(
        line,
        /`check`, `format:check`, `lint`, `typecheck`, `test`, `pr:queue`, `slice:size`, `review:verdicts` and `refactor:check` scripts/,
      );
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
    const commands = [
      'pnpm pr:queue',
      'pnpm run pr:queue',
      'node packages/harness/src/bin/pr-queue.ts',
    ];
    for (const command of commands) expect(permissions.ask).toContain(`Bash(${command}:*)`);
    /** True if a permission rule or excluded-command pattern matches the command. */
    const covers = (rule: string) => {
      if (rule === 'Bash') return true;
      const pattern = (/^Bash\((.*)\)$/.exec(rule)?.[1] ?? rule).replace(/:\*$/, '*');
      const literal = pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
      const regex = new RegExp(`^${literal.join('.*')}$`);
      return commands.some((command) => regex.test(`${command} 7`));
    };
    expect([...permissions.allow, ...sandbox.excludedCommands].filter(covers)).toEqual([]);
  });

  it.each([
    mutation('enqueuePullRequest'),
    mutation('enablePullRequestAutoMerge'),
    mutation('dequeuePullRequest'),
    mutation('disablePullRequestAutoMerge'),
    'gh api -X PUT repos/o/r/pulls/$N/merge',
    `gh api -X PUT ${PULL}/ccr/auto_merge -f merge_method=squash`,
    `gh api ${PULL}/ccr/auto_merge -f merge_method=squash`,
    `gh api --method DELETE ${PULL}/ccr/auto_merge`,
    `gh api ${PULL}/ccr/auto_merge`,
    'gh pr merge 7 --squash',
    'gh pr --squash 3 merge',
    'gh pr -s 3 merge',
    'gh --squash 3 pr merge',
    // Denied today: reading flags as `gh` does must not let these through.
    'gh pr --squash merge 3',
    'gh --admin pr merge 3',
  ])('AC-6: guard-merge denies `%s` and points to pnpm pr:queue', (command) => {
    const { decision, reason } = guardMerge(command);
    expect(decision).toBe('deny');
    has(
      reason,
      /merging is a human step/i,
      /to queue a PR these rules allow, run `pnpm pr:queue <n>`/i,
    );
  });

  const never = /Agents never merge, enable auto-merge, approve a PR, push to main or force-push/;
  const label = /adding the migration-reviewed label is a human step/;
  it.each<[string, RegExp]>([
    ['gh pr review 3 --approve', never],
    ['gh pr --approve 3 review', never],
    ['gh pr -a 3 review', never],
    ['gh --approve 3 pr review', never],
    ['git push origin main', never],
    ['gh pr edit 3 --add-label migration-reviewed', label],
    ['gh pr --draft 3 edit --add-label migration-reviewed', label],
    ['gh pr --add-label migration-reviewed edit 3', label],
    ['gh --draft 3 issue edit 3 --add-label migration-reviewed', label],
    ['gh label --force 3 create migration-reviewed', label],
  ])('AC-6: guard-merge denies `%s` without naming pnpm pr:queue', (command, expected) => {
    const { decision, reason } = guardMerge(command);
    expect(decision).toBe('deny');
    expect(reason).toMatch(expected);
    expect(reason).not.toContain('pr:queue');
  });

  it.each([
    'pnpm pr:queue 7',
    'pnpm pr:queue 7 --repo o/r',
    'git commit -m "docs: never gh pr --squash 3 merge"',
    `gh pr comment 7 --body "enqueuePullRequest and ${PULL}/ccr/auto_merge are denied"`,
    'grep -rn "enqueuePullRequest" .claude/hooks',
    'gh pr --repo o/r view 7 --json title',
    'gh pr -R o/r checks --watch 7',
    'gh pr list --state merged',
    'gh pr --draft create --title x --body merge',
    'gh pr review --comment 7 --body "approve after CI"',
    'gh pr edit 7 --remove-label migration-reviewed',
    `gh api ${PULL}`,
  ])('AC-6: guard-merge allows `%s`', (command) => {
    expect(guardMerge(command)).toEqual({ decision: 'allow', reason: '' });
  });
});
