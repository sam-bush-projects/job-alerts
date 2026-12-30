// Handoff rules (docs/specs/session-per-slice.md): each `docs/handoffs/<slug>.md` names the spec
// `docs/specs/<slug>.md`, has its three sections, and has a slice table that fits the spec's. A
// handoff for work without a spec (`spec: none`) needs only a `Now:` line in Next session, and a
// handoff whose spec is finished has to be deleted (docs/specs/usage-handoff.md).
// `session-per-slice.test.ts` runs the check in `pnpm check`. `handoffs-cli.ts` lists the open ones
// and the cleanup due.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parseFrontmatter } from './frontmatter.ts';
import { section, table } from './specs.ts';

const SECTIONS = ['Plan', 'Slices', 'Next session'];
const STATES = ['not started', 'in progress', 'in review', 'merged'];
/** A spec file, so not `README.md` or `_template.md`. */
const SPEC_PATH = /^docs\/specs\/[a-z0-9-]+\.md$/;

type Rows = Record<string, string>[];

/** The handoff file names of the project at `root`, sorted. `_template.md` is not one. */
export function handoffFiles(root: string): string[] {
  const dir = join(root, 'docs/handoffs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== '_template.md')
    .sort();
}

/**
 * The status of the spec at `spec` if it is finished (`implemented` or `superseded`), else
 * undefined, also when it can't be read. A trailing `# comment` is not part of the status.
 */
export function finishedStatus(root: string, spec: string): string | undefined {
  if (!SPEC_PATH.test(spec)) return undefined;
  try {
    const { frontmatter } = parseFrontmatter(spec, readFileSync(join(root, spec), 'utf8'));
    const status = frontmatter['status']?.replace(/\s+#.*$/, '');
    return status === 'implemented' || status === 'superseded' ? status : undefined;
  } catch {
    return undefined;
  }
}

/** The problem with a handoff's `spec:`, or undefined. Only the first one is reported. */
function specProblem(root: string, file: string, spec: string): string | undefined {
  if (spec === '') return 'frontmatter `spec:` is missing or empty';
  if (!SPEC_PATH.test(spec)) return `spec: ${spec} is not a docs/specs/<name>.md file`;
  if (!existsSync(join(root, spec))) return `spec file ${spec} does not exist`;
  if (posix.basename(spec) !== file) return `file name differs from its spec's, ${spec}`;
  return undefined;
}

/** A placeholder of `_template.md`'s `Now:` line that nobody replaced. */
const NOW_PLACEHOLDER = /<(name|files or none|result|one step)>/;

/** The text of a handoff's `Now:` line in Next session, or undefined if none is filled. */
export function nowLine(text: string): string | undefined {
  const now = /^Now:[ \t]*(\S.*)$/m.exec(section(text, 'Next session'))?.[1]?.trim();
  return now && !NOW_PLACEHOLDER.test(now) ? now : undefined;
}

const numbers = (rows: Rows) =>
  rows
    .map((row) => row['#'] ?? '')
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .join(', ');

/** One problem per row rule that the handoff's slice table breaks. */
function rowProblems(rows: Rows): string[] {
  const problems: string[] = [];
  for (const row of rows) {
    const state = row['State'] ?? '';
    if (!STATES.includes(state)) {
      problems.push(`slice ${row['#']}: unknown state "${state}"`);
    } else if ((state === 'in review' || state === 'merged') && !row['Branch']) {
      problems.push(`slice ${row['#']}: \`${state}\` with no branch`);
    }
  }
  if (rows.filter((row) => row['State'] === 'in progress').length > 1) {
    problems.push('more than one slice is `in progress`');
  }
  return problems;
}

/**
 * One `handoffs: docs/handoffs/<file>: <problem>` message per problem in the handoffs of the
 * project at `root`. `_template.md` is skipped, and a project with no `docs/handoffs/` passes.
 * A handoff whose spec is finished gets only the message to delete it.
 */
export function checkHandoffs(root: string): string[] {
  const errors: string[] = [];
  for (const file of handoffFiles(root)) {
    const fail = (problem: string) => errors.push(`handoffs: docs/handoffs/${file}: ${problem}`);
    const text = readFileSync(join(root, 'docs/handoffs', file), 'utf8');
    let spec: string;
    try {
      spec = parseFrontmatter(file, text).frontmatter['spec'] ?? '';
    } catch {
      // Without frontmatter the file isn't a handoff yet, so report only that.
      fail('frontmatter is missing or is not flat `key: value` lines');
      continue;
    }
    if (spec === 'none') {
      if (!nowLine(text)) fail('spec: none needs a Now: line in Next session');
      continue;
    }
    const status = finishedStatus(root, spec);
    if (status) {
      fail(`spec is ${status}; delete this handoff`);
      continue;
    }
    const problem = specProblem(root, file, spec);
    if (problem) fail(problem);
    for (const name of SECTIONS) {
      if (section(text, name).trim() === '') fail(`missing section "${name}"`);
    }
    // A missing Slices section is already reported, so it has no table to check.
    if (section(text, 'Slices').trim() === '') continue;
    const rows = table(section(text, 'Slices'));
    if (!problem) {
      const planned = table(section(readFileSync(join(root, spec), 'utf8'), 'Slices'));
      if (planned.length > 0 && numbers(rows) !== numbers(planned)) {
        fail(
          `slice numbers (${numbers(rows) || 'none'}) differ from ${spec} (${numbers(planned)})`,
        );
      }
    }
    rowProblems(rows).forEach(fail);
  }
  return errors;
}
