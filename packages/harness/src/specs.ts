// Spec slice rules (docs/specs/vertical-slices.md): every spec has a `## Slices` table that puts
// each criterion in exactly one slice, within the AGENTS.md Limits budgets, with slice 1 a
// walking skeleton. `vertical-slices.test.ts` runs the checker over docs/specs in `pnpm check`.
// Also the options tables of open questions (docs/specs/evidence-based-recommendations.md).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

const NOT_SPECS = new Set(['README.md', '_template.md']);

/** Specs written before slices: exempt by name until they are next changed. */
export const LEGACY_UNSLICED = [
  'agent-commits',
  'alert-email',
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
  'skills',
  'subagents',
  'test-pyramid',
  'watch-check',
] as const;

/** Specs written before the evidence check, which they fail: exempt by name until next changed. */
export const LEGACY_NO_EVIDENCE = [
  'agent-commits',
  'auto-deploy',
  'kubernetes-deploy',
  'network-policies',
  'platform-feeds',
  'pre-push-review',
  'setup-check',
  'unsupported-sites',
  'vertical-slices',
  'watch-dashboard',
  'worker-egress',
] as const;

/** The spec files in `specsDir`, in slug order. */
function specFiles(specsDir: string): string[] {
  return readdirSync(specsDir)
    .filter((f) => f.endsWith('.md') && !NOT_SPECS.has(f))
    .sort();
}

/** Cells of a Markdown table row, trimmed, honouring `\|` escapes. */
function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

/** The text under a `## <name>` heading, up to the next `#` or `##` heading. */
export function section(text: string, name: string): string {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${name}\\s*$`).test(l));
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,2}\s/.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** The first table in a section, as rows keyed by header cell. */
export function table(text: string): Record<string, string>[] {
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
  for (const file of specFiles(specsDir)) {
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

const BASIS_LABELS = ['data', 'practice', 'trend', 'judgment'];

/**
 * Each column-0 list item under Open questions, with the lines up to the next one. Text above the
 * first item is an introduction. Text with no list is one question, unless it says there are none:
 * it starts with "None", or it is plain text with a "None open." line, such as the template's
 * guide text.
 */
function openQuestions(spec: string): string[] {
  const text = section(spec, 'Open questions').trim();
  const item = /^(?=(?:[-*+]|\d+[.)]) )/m;
  if (item.test(text)) return text.split(item).filter((q) => item.test(q));
  // An indented list item, heading, table row, default or line that ends in "?" may be a question.
  const asks = /^\s*(?:[-*+]|\d+[.)]|#+|\|)\s|default:|\?\W*$/im.test(text);
  const none = text === '' || /^None\b/.test(text) || (!asks && /^None open\.?\s*$/m.test(text));
  return none ? [] : [text];
}

/** Months since year 0 of `year`-`month`. */
const monthIndex = (year: string | undefined, month: string | undefined) =>
  Number(year) * 12 + Number(month) - 1;

/** The month of the frontmatter's `evidence-date`, or NaN. */
function evidenceMonth(spec: string): number {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(spec)?.[1] ?? '';
  const m = /^evidence-date:[ \t]*(\d{4})-(0[1-9]|1[0-2])-\d{2}[ \t]*(?:#.*)?$/m.exec(frontmatter);
  return m ? monthIndex(m[1], m[2]) : NaN;
}

/** Each `YYYY-MM` in `source` as a month index, not counting those inside links or code. */
function sourceMonths(source: string): number[] {
  const text = source.replace(/`[^`]*`|https:\/\/\S+/g, '');
  return [...text.matchAll(/\b(\d{4})-(0[1-9]|1[0-2])\b/g)].map((m) => monthIndex(m[1], m[2]));
}

/** Problems with one row of an options table. `read` is the month of `evidence-date`, or NaN. */
function optionProblems(row: Record<string, string>, read: number, maxAge: number): string[] {
  const option = (row['Option'] ?? '').replaceAll('**', '').replace('(recommended)', '').trim();
  const source = row['Source'] ?? '';
  const linked = /https:\/\/\S+/.test(source);
  const problems: string[] = [];
  for (const label of (row['Basis'] ?? '').split(',').map((l) => l.trim())) {
    if (!BASIS_LABELS.includes(label)) {
      problems.push(`row "${option}" has unknown basis "${label}"`);
      continue;
    }
    const dates = label === 'trend' ? sourceMonths(source) : [];
    const missing =
      (label === 'data' && !/`[^`]+`/.test(source)) ||
      (label === 'practice' && !linked) ||
      (label === 'trend' && (!linked || dates.length === 0));
    // With no dates this is Infinity, and with no evidence-date `read` is NaN: neither is too old.
    const oldest = Math.min(...dates);
    if (missing) problems.push(`row "${option}" (${label}) has no source`);
    else if (read - oldest > maxAge) {
      const month = String((oldest % 12) + 1).padStart(2, '0');
      problems.push(
        `row "${option}" trend source dated ${Math.floor(oldest / 12)}-${month} is older than ${maxAge} months before evidence-date`,
      );
    }
  }
  return problems;
}

/**
 * One message per problem in the options tables (`docs/evidence.md`) of the open questions of the
 * specs in `specsDir`, each naming the spec. Specs in `LEGACY_NO_EVIDENCE` are skipped.
 */
export function checkSpecEvidence(specsDir: string, agentsMd: string): string[] {
  const maxAge = readLimit(agentsMd, 'Trend source max age');
  if (Number.isNaN(maxAge)) {
    return ['evidence: AGENTS.md Limits has no "Trend source max age" row'];
  }
  const legacy = new Set<string>(LEGACY_NO_EVIDENCE);
  const errors: string[] = [];
  for (const file of specFiles(specsDir)) {
    const slug = file.slice(0, -'.md'.length);
    if (legacy.has(slug)) continue;
    const text = readFileSync(join(specsDir, file), 'utf8');
    const questions = openQuestions(text);
    if (questions.length === 0) continue;
    const read = evidenceMonth(text);
    if (Number.isNaN(read)) errors.push(`${slug}: frontmatter has no evidence-date`);
    questions.forEach((body, i) => {
      const question = `${slug}: open question ${i + 1}`;
      const rows = table(body);
      const header = Object.keys(rows[0] ?? {}).join('|');
      if (!body.startsWith('- ') || header !== 'Option|Basis|Evidence|Source') {
        errors.push(`${question} has no options table`);
        return;
      }
      const recommended = rows.filter((r) => r['Option']?.includes('(recommended)')).length;
      if (recommended !== 1) {
        errors.push(`${question} needs exactly one (recommended) row, found ${recommended}`);
      }
      for (const row of rows) {
        for (const problem of optionProblems(row, read, maxAge)) {
          errors.push(`${question} ${problem}`);
        }
      }
    });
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
