// The spec index in docs/specs/README.md (docs/specs/conflict-autofix.md, slice 4): rows in slug
// order, not padded, under `<!-- prettier-ignore -->`, so two branches that add rows rarely
// conflict. `spec-index.test.ts` runs the check over the real file in `pnpm check`. It reads raw
// lines, because `table()` in `specs.ts` trims the padding away.
import { section } from './specs.ts';

const IGNORE = '<!-- prettier-ignore -->';

/** A table line's cells, trimmed. An escaped `\|` stays inside its cell. */
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

/** The linked spec file's slug, else the backticked name, else the whole first cell. */
const slugOf = (cell: string) =>
  /\]\(([^)]+)\.md\)/.exec(cell)?.[1] ?? /`([^`]+)`/.exec(cell)?.[1] ?? cell;

/** The line with one space around each cell. The separator line's cells become `---`. */
function unpadded(line: string, isSeparator: boolean): string {
  const parts = cells(line).map((c) => (isSeparator ? c.replace(/-+/, '---') : c));
  return `| ${parts.join(' | ')} |`;
}

/** One message per problem in the `## Index` table of the specs README, each saying the fix. */
export function checkSpecIndex(readme: string): string[] {
  const lines = section(readme, 'Index').split('\n');
  const start = lines.findIndex((line) => line.trimStart().startsWith('|'));
  if (start === -1) return ['spec index: no table under "## Index"; add it back'];

  const problems: string[] = [];
  const above = lines.slice(0, start).findLast((line) => line.trim() !== '');
  if (above?.trim() !== IGNORE) {
    problems.push(
      `spec index: no ${IGNORE} line above the table; add it, so Prettier can't pad it`,
    );
  }

  const tableLines = lines.filter((line) => line.trimStart().startsWith('|'));
  for (const [i, line] of tableLines.entries()) {
    const fixed = unpadded(line, i === 1);
    if (line === fixed) continue;
    const name = slugOf(cells(line)[0] ?? '');
    problems.push(
      `spec index: the "${name}" line is padded or badly spaced; write it as: ${fixed}`,
    );
  }

  // The first two table lines are the header and the separator.
  const slugs = tableLines.slice(2).map((line) => slugOf(cells(line)[0] ?? ''));
  const unique = new Set<string>();
  for (const slug of slugs) {
    if (unique.has(slug)) {
      problems.push(`spec index: duplicate rows for "${slug}"; keep one`);
    }
    unique.add(slug);
  }
  // Order is checked without the repeats, so a duplicate is reported only once.
  const ordered = [...unique];
  const at = ordered.findIndex((slug, i) => i > 0 && slug < (ordered[i - 1] ?? ''));
  if (at !== -1) {
    problems.push(
      `spec index: rows are not in slug order; move "${ordered[at]}" above "${ordered[at - 1]}"`,
    );
  }
  return problems;
}
