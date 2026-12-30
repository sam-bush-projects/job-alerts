import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from './agents.ts';
import { env } from './conflict-autofix-fixture.ts';
import { loadSkills } from './skills.ts';

const read = (rel: string): string => {
  const file = join(REPO_ROOT, rel);
  if (!existsSync(file)) throw new Error(`${rel} is missing`);
  return readFileSync(file, 'utf8');
};

/** Text under a `## <heading>` until the next `## ` heading. */
function section(text: string, heading: RegExp): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^##\s/.test(l) && heading.test(l));
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s/.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

describe('learning-loop', () => {
  describe('retro skill', () => {
    const retro = () => {
      const found = loadSkills().find((s) => s.dir === 'retro');
      if (!found) throw new Error('.claude/skills/retro/SKILL.md is missing');
      return found;
    };

    it('AC-6: loads with the other skills, with a matching name and description', () => {
      const { frontmatter, body } = retro();
      expect(frontmatter['name']).toBe('retro');
      expect(frontmatter['description']).toMatch(/Use (when|for)/);
      expect(body.trim().length).toBeGreaterThan(0);
    });

    it('AC-6: names the collect command, the template and the skills it hands off to', () => {
      const { body } = retro();
      expect(body).toContain('pnpm retro:collect');
      expect(body).toContain('docs/retros/_template.md');
      expect(body).toContain('write-spec');
      expect(body).toContain('open-pr');
    });

    it('AC-6: has a "Never in a retro" section with the three rules', () => {
      const text = retro().body;
      const never = text.match(/Never in a retro[\s\S]*/i)?.[0] ?? '';
      expect(never, 'no "Never in a retro" text').not.toBe('');
      expect(never).toMatch(/edit[^\n]*test[^\n]*pass/i);
      expect(never).toMatch(/weaken[^\n]*(guardrail|sandbox|hook|permission)/i);
      expect(never).toMatch(
        /approved spec[^\n]*acceptance criteria|acceptance criteria[^\n]*approved spec/i,
      );
    });
  });

  describe('retro records', () => {
    it('AC-7: the template has the five sections', () => {
      const text = read('docs/retros/_template.md');
      for (const heading of [
        'Data',
        'What needed a human',
        'Root causes',
        'Changes',
        'Carried over',
      ]) {
        expect(text, heading).toMatch(new RegExp(`^##\\s+${heading}\\s*$`, 'm'));
      }
    });

    it('AC-7: the README has a lessons log table with date, lesson, encoded in, link', () => {
      const text = read('docs/retros/README.md');
      const header = text.split('\n').find((l) => /^\|.*\|$/.test(l) && /date/i.test(l)) ?? '';
      expect(header, 'no lessons log table header').not.toBe('');
      for (const column of [/date/i, /lesson/i, /encoded in/i, /link/i]) {
        expect(header).toMatch(column);
      }
    });
  });

  describe('AGENTS.md', () => {
    it('AC-8: has a Learning loop section naming the skill, the weekly cadence and human approval', () => {
      const body = section(read('AGENTS.md'), /Learning loop/i);
      expect(body, 'no "Learning loop" section').not.toBe('');
      expect(body).toMatch(/retro/);
      expect(body).toMatch(/weekly|every Monday|each Monday/i);
      expect(body).toMatch(/human[^\n]*(approv|merge)|(approv|merge)[^\n]*human/i);
    });

    it('AC-8: Commands block lists pnpm retro:collect', () => {
      const commands = section(read('AGENTS.md'), /^##\s+Commands/);
      expect(commands).toContain('pnpm retro:collect');
    });
  });

  describe('retro:collect script', () => {
    it('AC-5: the root script runs the entry directly, with no pnpm --filter wrapper', () => {
      const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
      const script = pkg.scripts?.['retro:collect'] ?? '';
      expect(script).toContain('node packages/retro/src/bin/collect.ts');
      expect(script).not.toMatch(/pnpm|--filter/);
    });

    it('AC-5: the entry exits 2 on an invalid date, before any gh call', () => {
      const result = spawnSync(
        process.execPath,
        ['packages/retro/src/bin/collect.ts', '--since', 'nope'],
        {
          cwd: REPO_ROOT,
          encoding: 'utf8',
          env: { PATH: '/nonexistent' },
        },
      );
      expect(result.status).toBe(2);
      expect(result.stderr.trim().length).toBeGreaterThan(0);
    });
  });

  describe('retro workflow', () => {
    const yml = (): string => read('.github/workflows/retro.yml');

    it('AC-11: runs on a Monday weekly cron and workflow_dispatch', () => {
      const text = yml();
      expect(text).toMatch(/^\s*schedule:/m);
      expect(text).toMatch(/^\s*workflow_dispatch:/m);
      const crons = [...text.matchAll(/cron:\s*['"]?([^'"\n#]+)/g)].map((m) => (m[1] ?? '').trim());
      expect(crons.length).toBeGreaterThan(0);
      for (const cron of crons) {
        const fields = cron.split(/\s+/);
        expect(fields, cron).toHaveLength(5);
        expect(fields[4], cron).toMatch(/^(1|MON)$/i);
      }
    });

    it('AC-11: permissions are exactly contents, issues, pull-requests and actions as listed', () => {
      const lines = yml().split('\n');
      const blocks: string[][] = [];
      lines.forEach((line, i) => {
        const m = line.match(/^(\s*)permissions:\s*(.*)$/);
        if (!m) return;
        const indent = (m[1] ?? '').length;
        const entries: string[] = [];
        for (const next of lines.slice(i + 1)) {
          if (next.trim() === '') continue;
          if (next.length - next.trimStart().length <= indent) break;
          entries.push(next.trim());
        }
        blocks.push(entries.sort());
      });
      expect(blocks.length).toBeGreaterThan(0);
      for (const entries of blocks)
        expect(entries).toEqual([
          'actions: read',
          'contents: read',
          'issues: write',
          'pull-requests: read',
        ]);
    });

    it('AC-11: sets up Node from .nvmrc, installs frozen and runs pnpm retro:collect', () => {
      const text = yml();
      expect(text).toMatch(/uses:\s*actions\/setup-node@/);
      expect(text).toMatch(/node-version-file:\s*['"]?\.nvmrc/);
      expect(text).toContain('pnpm install --frozen-lockfile');
      expect(text).toContain('pnpm retro:collect');
    });

    it('AC-11: opens the issue with gh issue create --body-file, no interpolated text', () => {
      const create = yml()
        .split('\n')
        .filter((l) => l.includes('gh issue create'));
      expect(create.length).toBeGreaterThan(0);
      for (const line of create) {
        expect(line).not.toContain('${{');
      }
      const text = yml();
      expect(text).toMatch(/gh issue create[\s\S]*--body-file/);
    });

    it('AC-11: GH_TOKEN is not set at workflow or job level, only on steps', () => {
      const lines = yml().split('\n');
      lines.forEach((line, i) => {
        if (!/^\s*GH_TOKEN:/.test(line)) return;
        const indent = line.length - line.trimStart().length;
        // find the enclosing `env:` line and its indent
        let j = i - 1;
        while (j >= 0 && !/^\s*env:/.test(lines[j] ?? '')) j--;
        const envIndent = (lines[j] ?? '').length - (lines[j] ?? '').trimStart().length;
        expect(indent).toBeGreaterThan(envIndent);
        // a step-level env sits under a `- run:`/`- name:`/`- uses:` item, deeper than job keys
        expect(
          envIndent,
          `GH_TOKEN at line ${i + 1} is in a top-level or job-level env`,
        ).toBeGreaterThanOrEqual(8);
      });
      expect(yml()).toContain('GH_TOKEN');
    });

    it('AC-11: every uses: is pinned to a version tag or commit', () => {
      const uses = [...yml().matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1] ?? '');
      expect(uses.length).toBeGreaterThan(0);
      for (const u of uses) expect(u, u).toMatch(/@(v\d+[\w.]*|[0-9a-f]{40})$/);
    });
  });
});

/** A `date` whose clock reads $FAKE_NOW, for `date` alone and for a relative `-d`. */
const DATE_STUB = `#!/usr/bin/env bash
args=() given=
while [ $# -gt 0 ]; do
  if [ "$1" = -d ]; then
    given=1; shift
    [[ $1 =~ ^[0-9]{4}- ]] && args+=(-d "$1") || args+=(-d "$FAKE_NOW $1")
  else args+=("$1"); fi
  shift
done
[ -n "$given" ] || args+=(-d "$FAKE_NOW")
exec /bin/date "\${args[@]}"
`;
/** Logs its arguments, one per line, to <name>.log. */
const logStub = (name: string) => `#!/bin/sh\nprintf '%s\\n' "$@" >> "$RUNNER_TEMP/${name}.log"\n`;

/** Runs retro.yml's own steps at a fixed time, with `pnpm` and `gh` stubbed. Stops at a failure. */
function runRetro(now: string, pnpm = logStub('pnpm')) {
  const workflow = parse(read('.github/workflows/retro.yml')) as {
    jobs: { collect: { steps: { run?: string }[] } };
  };
  const scripts = workflow.jobs.collect.steps.flatMap(({ run }) =>
    run && !run.startsWith('pnpm install') ? [run] : [],
  );
  const dir = mkdtempSync(join(tmpdir(), 'retro-'));
  try {
    for (const [name, text] of Object.entries({ date: DATE_STUB, pnpm, gh: logStub('gh') })) {
      writeFileSync(join(dir, name), text, { mode: 0o755 });
    }
    let status: number | null = 0;
    for (const script of scripts) {
      ({ status } = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...env,
          PATH: [dir, env.PATH].join(delimiter),
          RUNNER_TEMP: dir,
          TZ: 'UTC',
          FAKE_NOW: now,
        },
      }));
      if (status !== 0) break;
    }
    const args = (name: string): string[] => {
      const log = join(dir, `${name}.log`);
      return existsSync(log) ? readFileSync(log, 'utf8').split('\n') : [];
    };
    return { status, pnpm: args('pnpm'), gh: args('gh') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('retro-collect-accuracy', () => {
  const after = (args: string[], flag: string) =>
    args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;

  it.each([
    ['Monday', '2026-12-28 08:00:00 UTC'],
    ['Tuesday', '2026-12-29 04:07:00 UTC'],
    ['Sunday', '2027-01-03 23:59:00 UTC'],
  ])('AC-5: run on %s (%s), retro.yml collects and names the week of 2026-12-21', (_, now) => {
    const { status, pnpm, gh } = runRetro(now);
    expect(status).toBe(0);
    expect(pnpm[0]).toBe('retro:collect');
    expect([after(pnpm, '--since'), after(pnpm, '--until')]).toEqual(['2026-12-21', '2026-12-27']);
    expect(after(gh, '--title')).toBe('Retro: week of 2026-12-21');
  });

  it('AC-5: when the collector fails, the job fails and opens no issue', () => {
    const { status, gh } = runRetro('2026-12-28 08:00:00 UTC', '#!/bin/sh\nexit 1\n');
    expect(status).toBe(1);
    expect(gh).toEqual([]);
  });

  it('AC-5: step 1 of the retro skill runs the collector with both dates', () => {
    const body = loadSkills().find((s) => s.dir === 'retro')?.body ?? '';
    const step = /^1\. [\s\S]*?(?=^2\. )/m.exec(body)?.[0] ?? '';
    expect(step).toMatch(/`pnpm retro:collect --since [^`]*--until [^`]*`/);
  });
});
