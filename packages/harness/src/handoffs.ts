// Handoff rules (docs/specs/session-per-slice.md): each `docs/handoffs/<slug>.md` names an existing
// spec and has its three sections. `session-per-slice.test.ts` runs the check in `pnpm check`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter.ts';
import { section } from './specs.ts';

const SECTIONS = ['Plan', 'Slices', 'Next session'];

/**
 * One `handoffs: docs/handoffs/<file>: <problem>` message per problem in the handoffs of the
 * project at `root`. `_template.md` is skipped, and a project with no `docs/handoffs/` passes.
 */
export function checkHandoffs(root: string): string[] {
  const dir = join(root, 'docs/handoffs');
  if (!existsSync(dir)) return [];
  const errors: string[] = [];
  const files = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== '_template.md');
  for (const file of files.sort()) {
    const fail = (problem: string) => errors.push(`handoffs: docs/handoffs/${file}: ${problem}`);
    const text = readFileSync(join(dir, file), 'utf8');
    let spec: string;
    try {
      spec = parseFrontmatter(file, text).frontmatter['spec'] ?? '';
    } catch {
      // Without frontmatter the file isn't a handoff yet, so report only that.
      fail('frontmatter is missing or is not flat `key: value` lines');
      continue;
    }
    if (spec === '') fail('frontmatter `spec:` is missing or empty');
    else if (!existsSync(join(root, spec))) fail(`spec file ${spec} does not exist`);
    for (const name of SECTIONS) {
      if (section(text, name).trim() === '') fail(`missing section "${name}"`);
    }
  }
  return errors;
}
