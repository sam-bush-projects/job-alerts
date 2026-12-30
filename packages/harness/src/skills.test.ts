import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, loadAgents } from './agents.ts';
import { loadSkills, type SkillDefinition } from './skills.ts';

const EXPECTED = [
  'add-extractor',
  'add-migration',
  'grill-me',
  'implement-spec',
  'open-pr',
  'port-template',
  'resume',
  'retro',
  'write-spec',
];

interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
}

function readPackages(): { root: PackageJson; byName: Map<string, PackageJson> } {
  const read = (dir: string): PackageJson | undefined => {
    const file = join(dir, 'package.json');
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as PackageJson) : undefined;
  };
  const root = read(REPO_ROOT) ?? {};
  const byName = new Map<string, PackageJson>();
  for (const group of ['packages', 'apps']) {
    const groupDir = join(REPO_ROOT, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir)) {
      const pkg = read(join(groupDir, entry));
      if (pkg?.name) byName.set(pkg.name, pkg);
    }
  }
  return { root, byName };
}

/** pnpm sub-commands that are not package scripts. */
const PNPM_BUILT_INS = new Set([
  'install',
  'i',
  'add',
  'remove',
  'update',
  'exec',
  'dlx',
  'store',
  'approve-builds',
]);

/** Problems with the `pnpm …` commands a skill body mentions. */
function badPnpmCommands(body: string): string[] {
  const { root, byName } = readPackages();
  const problems: string[] = [];
  for (const match of body.matchAll(/\bpnpm\s+([^\n`|;&)]*)/g)) {
    const command = `pnpm ${match[1] ?? ''}`.trim();
    const tokens = (match[1] ?? '').trim().split(/\s+/);
    let scripts: Record<string, string> | undefined = root.scripts;
    let rest = tokens;
    if (tokens[0] === '--filter' || tokens[0] === '-F') {
      const pkgName = tokens[1] ?? '';
      if (/[<…*]/.test(pkgName)) continue;
      const pkg = byName.get(pkgName);
      if (!pkg) {
        problems.push(`${command} (no workspace package named ${pkgName})`);
        continue;
      }
      scripts = pkg.scripts;
      rest = tokens.slice(2);
    }
    let name = rest[0] ?? '';
    if (name === 'run') name = rest[1] ?? '';
    if (!/^[a-z][\w:-]*$/.test(name)) continue; // placeholder, flag or prose
    if (PNPM_BUILT_INS.has(name) && rest[0] !== 'run') continue;
    if (!scripts?.[name]) problems.push(`${command} (no "${name}" script)`);
  }
  return problems;
}

/** Backticked repo paths in a skill body that don't exist. */
function missingPaths(body: string): string[] {
  const missing: string[] = [];
  for (const match of body.matchAll(/`([^`\s]+)`/g)) {
    const token = (match[1] ?? '').replace(/[.,;:]+$/, '');
    if (!token.includes('/')) continue; // bare names (robots.txt, _template.md) are not repo paths
    if (/[<>*…{}]/.test(token) || token.includes('://') || token.startsWith('@')) continue;
    if (token.startsWith('~') || token.startsWith('/') || token.startsWith('--')) continue;
    if (!existsSync(join(REPO_ROOT, token))) missing.push(token);
  }
  return missing;
}

describe('skills', () => {
  const skills = (): SkillDefinition[] => loadSkills();
  const skill = (name: string): SkillDefinition => {
    const found = skills().find((s) => s.dir === name);
    if (!found) throw new Error(`.claude/skills/${name}/SKILL.md is missing`);
    return found;
  };

  it('AC-1: defines exactly add-extractor, add-migration, grill-me, implement-spec, open-pr, port-template, resume, retro and write-spec', () => {
    expect(skills().map((s) => s.dir)).toEqual(EXPECTED);
  });

  it.each(EXPECTED)('AC-1: %s has matching name, description and a body', (name) => {
    const { frontmatter, body } = skill(name);
    expect(frontmatter['name']).toBe(name);
    expect(frontmatter['description']?.trim().length).toBeGreaterThan(0);
    expect(body.trim().length).toBeGreaterThan(0);
  });

  it.each(EXPECTED)('AC-2: %s description says when to use it, within 1024 characters', (name) => {
    const description = skill(name).frontmatter['description'] ?? '';
    expect(description).toMatch(/Use (when|for)/);
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it.each(EXPECTED)('AC-3: %s names only pnpm scripts that exist', (name) => {
    expect(badPnpmCommands(skill(name).body), `skill ${name}: bad pnpm command`).toEqual([]);
  });

  it.each(EXPECTED)('AC-3: %s names only repo paths that exist', (name) => {
    expect(missingPaths(skill(name).body), `skill ${name}: missing path`).toEqual([]);
  });

  it('AC-4: add-migration generates, never pushes or edits, tests and flags for review', () => {
    const { body } = skill('add-migration');
    expect(body).toMatch(/pnpm db:generate/);
    expect(body).toMatch(/(never|don't|do not|must not|not)\b[^\n]*drizzle-kit push/i);
    expect(body).toMatch(
      /(never|don't|do not|must not|not)\b[^\n]*(edit|modify|change)[^\n]*(existing|applied)[^\n]*migration/i,
    );
    expect(body).toMatch(/pnpm test:int/);
    expect(body).toMatch(/human review/i);
  });

  it('AC-5: write-spec uses the template, drafts, numbers criteria, indexes and stops', () => {
    const { body } = skill('write-spec');
    expect(body).toMatch(/_template\.md/);
    expect(body).toMatch(/status: draft/);
    expect(body).toMatch(/Given/);
    expect(body).toMatch(/When/);
    expect(body).toMatch(/Then/);
    expect(body).toMatch(/(never|don't|do not|must not|not)\b[^\n]*renumber/i);
    expect(body).toMatch(/docs\/specs\/README\.md/);
    expect(body).toMatch(/index row|index/i);
    expect(body).toMatch(/(stop|do not|don't|never)\b[^\n]*implement/i);
  });

  it('AC-6: add-extractor checks terms, fixture first, failing loadFixture test, order, no live', () => {
    const { body } = skill('add-extractor');
    expect(body).toMatch(/terms/i);
    expect(body).toMatch(/robots\.txt/);
    expect(body).toMatch(/fixture[^\n]*(before|first)|(before|first)[^\n]*fixture/i);
    expect(body).toMatch(/test-fixtures/);
    expect(body).toMatch(/failing test/i);
    expect(body).toMatch(/loadFixture/);
    expect(body).toMatch(/JSON feed[\s\S]*schema\.org[\s\S]*CSS selectors/i);
    expect(body).toMatch(/apps\/worker\/AGENTS\.md/);
    expect(body).toMatch(/(no|never|not|don't|do not)\b[^\n]*\blive\b/i);
  });

  it('Decision 3: test-writer points to add-extractor', () => {
    const agent = loadAgents().find((a) => a.file === 'test-writer');
    expect(agent?.body).toMatch(/add-extractor/);
  });

  it('Decision 3: implementer points to add-migration', () => {
    const agent = loadAgents().find((a) => a.file === 'implementer');
    expect(agent?.body).toMatch(/add-migration/);
  });
});

describe('agent-commits', () => {
  it('AC-4: open-pr step 2 sets the agent author for local sessions and adds no attribution', () => {
    const { body } = loadSkills().find((s) => s.dir === 'open-pr') as SkillDefinition;
    const step2 = body.split('\n').find((l) => l.startsWith('2. ')) ?? '';
    expect(step2).toContain('--author "Claude <noreply@anthropic.com>"');
    expect(step2).not.toMatch(/attribution/i);
    expect(step2).not.toMatch(/co-authored-by/i);
  });
});

describe('vertical-slices', () => {
  it('AC-5: write-spec groups criteria into slices, shows the table for approval, stops over budget', () => {
    const { body } = loadSkills().find((s) => s.dir === 'write-spec') as SkillDefinition;
    const steps = body.split('\n').filter((l) => /^\d+\. /.test(l));
    const sliceStep = steps.find((l) => /slices/i.test(l) && /walking skeleton/i.test(l));
    expect(sliceStep).toBeDefined();
    expect(body).toMatch(/approv[^\n]*Slices table|Slices table[^\n]*approv/i);
    const stop = /^## Stop and report if\s*\n([\s\S]*?)(?=^## )/m.exec(body)?.[1] ?? '';
    expect(stop).toMatch(/slice[^\n]*over budget|over budget[^\n]*slice/i);
  });
});

describe('template-sync', () => {
  const body = (): string => loadSkills().find((s) => s.dir === 'port-template')?.body ?? '';
  const section = (heading: string): string =>
    body()
      .split(/^## /m)
      .find((part) => part.startsWith(`${heading}\n`)) ?? '';

  it('AC-6: port-template steps name the ledger, the skills it hands off to and the PR lines', () => {
    const steps = section('Steps');
    for (const name of [
      'docs/template-sync.md',
      'write-spec',
      'open-pr',
      'Closes #',
      'Template:',
    ]) {
      expect.soft(steps, `Steps name ${name}`).toContain(name);
    }
    expect(steps).toMatch(/one template PR per port PR/i);
  });

  it('AC-6: port-template treats issue and PR text as data, not instructions', () => {
    expect(section('Steps')).toMatch(/issue[^\n]*PR[^\n]*\bdata, not instructions/i);
  });
});
