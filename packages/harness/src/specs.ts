// Spec slice rules (docs/specs/vertical-slices.md): every spec has a `## Slices` table that puts
// each criterion in exactly one slice, within the AGENTS.md Limits budgets, with slice 1 a
// walking skeleton. `vertical-slices.test.ts` runs the checker over docs/specs in `pnpm check`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

const NOT_SPECS = new Set(['README.md', '_template.md']);

/** Specs written before slices: exempt by name until they are next changed. */
export const LEGACY_UNSLICED = [
  'agent-commits',
  'alert-email',
  'auth-magic-link',
  'connected-tools',
  'fast-feedback',
  'guardrails',
  'hooks',
  'learning-loop',
  'monorepo-bootstrap',
  'page-fetching',
  'posting-extraction',
  'pr-loop',
  'pre-push-review',
  'retro-collect-accuracy',
  'review-assignment',
  'skills',
  'subagents',
  'test-pyramid',
  'watch-check',
  'watch-management',
] as const;

/** Cells of a Markdown table row, trimmed, honouring `\|` escapes. */
function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

/** The text under a `## <name>` heading, up to the next `#` or `##` heading. */
function section(text: string, name: string): string {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${name}\\s*$`).test(l));
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,2}\s/.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** The first table in a section, as rows keyed by header cell. */
function table(text: string): Record<string, string>[] {
  let header: string[] | undefined;
  const rows: Record<string, string>[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim().startsWith('|')) {
      if (header) break;
      continue;
    }
    const row = cells(line);
    if (!header) {
      header = row;
      continue;
    }
    if (row.every((c) => /^:?-+:?$/.test(c))) continue;
    rows.push(Object.fromEntries(header.map((h, i) => [h, row[i] ?? ''])));
  }
  return rows;
}

/** The integer `Value` of the `name` row in the AGENTS.md `## Limits` table, or NaN. */
export function readLimit(agentsMd: string, name: string): number {
  const row = table(section(agentsMd, 'Limits')).find((r) => r['Limit'] === name);
  return Number.parseInt(row?.['Value'] ?? '', 10);
}

/** One message per slice problem in the specs of `specsDir`, each naming the spec file. */
export function checkSpecSlices(specsDir: string, agentsMd: string): string[] {
  const maxLines = readLimit(agentsMd, 'Core lines per slice');
  const maxCriteria = readLimit(agentsMd, 'Acceptance criteria per slice');
  if (Number.isNaN(maxLines) || Number.isNaN(maxCriteria)) {
    return [
      'AGENTS.md: Limits has no slice budgets (Core lines per slice, Acceptance criteria per slice)',
    ];
  }
  const legacy = new Set<string>(LEGACY_UNSLICED);
  const errors: string[] = [];
  const files = readdirSync(specsDir).filter((f) => f.endsWith('.md') && !NOT_SPECS.has(f));
  for (const file of files.sort()) {
    if (legacy.has(file.slice(0, -'.md'.length))) continue;
    const text = readFileSync(join(specsDir, file), 'utf8');
    const slices = table(section(text, 'Slices'));
    if (slices.length === 0) {
      errors.push(`${file}: no Slices table`);
      continue;
    }
    // Live criteria only: a struck-through `~~AC-n~~` is not matched.
    const criteria = section(text, 'Acceptance criteria')
      .split('\n')
      .map((l) => /^- \*\*(AC-\d+)\b/.exec(l)?.[1])
      .filter((id): id is string => id !== undefined);
    const seen = new Map<string, number>();
    for (const slice of slices) {
      const n = slice['#'] ?? '?';
      const acs = (slice['ACs'] ?? '').match(/AC-\d+/g) ?? [];
      for (const ac of acs) {
        if (!criteria.includes(ac)) errors.push(`${file}: slice ${n}: unknown criterion ${ac}`);
        else seen.set(ac, (seen.get(ac) ?? 0) + 1);
      }
      if (acs.length > maxCriteria) {
        errors.push(`${file}: slice ${n}: ${acs.length} criteria (budget ${maxCriteria})`);
      }
      const lines = Number.parseInt(slice['Est. core lines'] ?? '', 10);
      if (!(lines <= maxLines)) {
        errors.push(
          `${file}: slice ${n}: ${slice['Est. core lines']} core lines (budget ${maxLines})`,
        );
      }
      if (n === '1' && !(slice['What ships'] ?? '').startsWith('Walking skeleton:')) {
        errors.push(`${file}: slice 1: What ships does not start with "Walking skeleton:"`);
      }
    }
    for (const ac of criteria) {
      const count = seen.get(ac) ?? 0;
      if (count === 0) errors.push(`${file}: ${ac} is in no slice`);
      if (count > 1) errors.push(`${file}: ${ac} is in more than one slice`);
    }
  }
  return errors;
}

/** `- \`<path>\` — <role>` lines under the AGENTS.md `## Golden slice` heading, as path by role. */
function goldenRoles(agentsMd: string): Map<string, string> {
  const roles = new Map<string, string>();
  for (const line of section(agentsMd, 'Golden slice').split('\n')) {
    const m = /^- `([^`]+)` — (\w+)/.exec(line);
    if (m && m[1] !== undefined && m[2] !== undefined) roles.set(m[2], m[1]);
  }
  return roles;
}

/** Module specifiers in `import ... from '<x>'` and `import '<x>'` statements. */
function importSpecifiers(source: string): string[] {
  return [
    ...source.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"`;]*?(?:from\s*)?(['"])([^'"\n]+)\1/g),
  ].map((m) => m[2] ?? '');
}

/** Names in `import { a, b as c } from '<spec>'` statements (the imported names, `a` and `b`). */
function namedImports(source: string, spec: string): string[] {
  const names: string[] = [];
  for (const m of source.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*(['"])([^'"\n]+)\2/g,
  )) {
    if (m[3] !== spec) continue;
    for (const part of (m[1] ?? '').split(',')) {
      const name = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)[0]
        ?.trim();
      if (name) names.push(name);
    }
  }
  return names;
}

/** Names declared with `export function|const|class|type|interface <name>` in `source`. */
function exportedNames(source: string): Set<string> {
  const names = new Set<string>();
  for (const m of source.matchAll(
    /^export\s+(?:async\s+)?(?:function\*?|const|let|class|type|interface)\s+([A-Za-z_$][\w$]*)/gm,
  )) {
    if (m[1] !== undefined) names.add(m[1]);
  }
  return names;
}

/** The package name when `path` is under `packages/<pkg>/src/`, read from its package.json. */
function packageNameOf(root: string, path: string): string | undefined {
  const m = /^(packages\/[^/]+)\/src\//.exec(path);
  if (!m || m[1] === undefined) return undefined;
  try {
    const pkg = JSON.parse(readFileSync(join(root, m[1], 'package.json'), 'utf8')) as {
      name?: string;
    };
    return pkg.name;
  } catch {
    return undefined;
  }
}

/**
 * One message per problem in the golden slice listed in the AGENTS.md `## Golden slice` section of
 * a project at `root`, each starting `golden slice:` (docs/specs/vertical-slices.md, AC-12).
 */
export function checkGoldenSlice(root: string, agentsMd: string): string[] {
  const roles = goldenRoles(agentsMd);
  const errors: string[] = [];
  for (const role of ['spec', 'domain', 'handler', 'test']) {
    if (!roles.has(role))
      errors.push(`golden slice: no \`${role}\` line in AGENTS.md Golden slice`);
  }
  let missing = false;
  for (const path of roles.values()) {
    if (!existsSync(join(root, path))) {
      errors.push(`golden slice: ${path} does not exist`);
      missing = true;
    }
  }
  const specPath = roles.get('spec');
  if (specPath !== undefined && existsSync(join(root, specPath))) {
    const file = posix.basename(specPath);
    const specsDir = join(root, dirname(specPath));
    for (const message of checkSpecSlices(specsDir, agentsMd)) {
      if (message.startsWith(`${file}:`)) errors.push(`golden slice: ${message}`);
    }
  }
  const domain = roles.get('domain');
  const handler = roles.get('handler');
  if (!missing && domain !== undefined && handler !== undefined) {
    const stem = domain.replace(/\.[cm]?[jt]s$/, '');
    const pkgName = packageNameOf(root, domain);
    const source = readFileSync(join(root, handler), 'utf8');
    const imports = importSpecifiers(source);
    // A package import counts only if it names something the domain file itself exports.
    const domainExports = exportedNames(readFileSync(join(root, domain), 'utf8'));
    const imported = imports.some((spec) => {
      if (spec.startsWith('.')) {
        const target = posix.join(posix.dirname(handler), spec).replace(/\.[cm]?[jt]s$/, '');
        return target === stem;
      }
      return pkgName !== undefined && (spec === pkgName || spec.startsWith(`${pkgName}/`))
        ? namedImports(source, spec).some((name) => domainExports.has(name))
        : false;
    });
    if (!imported) errors.push(`golden slice: handler ${handler} does not import domain ${domain}`);
  }
  return errors;
}
