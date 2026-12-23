// Model and effort rules (docs/specs/model-selection.md): the Agents table in docs/models.md must
// match the agent files and the Claude workflows. `models.test.ts` runs the checker in `pnpm check`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { loadAgents } from './agents.ts';
import { section, table } from './specs.ts';

const DOC = 'docs/models.md';
const AGENTS_DIR = '.claude/agents';
const WORKFLOWS_DIR = '.github/workflows';
/** The action, or a sub-path of it such as `/base-action`. */
const ACTION = /^anthropics\/claude-code-action[/@]/;
/** Aliases only, so the table does not age with each release. */
const MODELS = ['opus', 'sonnet', 'haiku'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

interface Settings {
  model: string | undefined;
  effort: string | undefined;
}

interface Workflow {
  jobs?: Record<string, { steps?: { uses?: string; with?: { claude_args?: string } }[] }>;
}

/** The last value of `flag` in `claude_args`, without quotes. */
function flagValue(args: string, flag: string): string | undefined {
  const matches = [...args.matchAll(new RegExp(`(?:^|\\s)${flag}(?:=|\\s+)(\\S+)`, 'g'))];
  return matches.at(-1)?.[1]?.replace(/^["']|["']$/g, '');
}

/** `--model` and `--effort` of every step in the workflow that uses the Claude action. */
function claudeSteps(path: string): Settings[] {
  const workflow = parse(readFileSync(path, 'utf8')) as Workflow | null;
  return Object.values(workflow?.jobs ?? {})
    .flatMap((job) => job.steps ?? [])
    .filter((step) => ACTION.test(step.uses ?? ''))
    .map((step) => {
      const args = step.with?.claude_args ?? '';
      return { model: flagValue(args, '--model'), effort: flagValue(args, '--effort') };
    });
}

/**
 * One message per difference between the Agents table in `docs/models.md` and the agent files and
 * Claude workflows of the project at `root`; empty means they agree.
 */
export function checkModels(root: string): string[] {
  const errors: string[] = [];
  const docPath = join(root, DOC);
  const doc = existsSync(docPath) ? readFileSync(docPath, 'utf8') : '';
  if (!/^Checked: \d{4}-\d{2}-\d{2}\r?$/m.test(doc)) {
    errors.push(`${DOC}: no Checked: YYYY-MM-DD line`);
  }

  const agents = new Map(
    loadAgents(join(root, AGENTS_DIR)).map((agent) => [
      `${AGENTS_DIR}/${agent.file}.md`,
      { model: agent.frontmatter['model'], effort: agent.frontmatter['effort'] },
    ]),
  );
  const listed = new Set<string>();
  for (const row of table(section(doc, 'Agents'))) {
    const runs = (row['Runs'] ?? '').replaceAll('`', '');
    const model = row['Model'] ?? '';
    const effort = row['Effort'] ?? '';
    const validModel = MODELS.includes(model);
    const validEffort = EFFORTS.includes(effort);
    if (!validModel) {
      errors.push(`${DOC}: ${runs}: model "${model}" is not opus, sonnet or haiku`);
    }
    if (!validEffort) {
      errors.push(`${DOC}: ${runs}: effort "${effort}" is not low, medium, high, xhigh or max`);
    }

    // A workflow row is a path; an agent row is the agent's name.
    const isWorkflow = runs.startsWith(`${WORKFLOWS_DIR}/`);
    const file = isWorkflow ? runs : `${AGENTS_DIR}/${runs}.md`;
    listed.add(file);
    if (!existsSync(join(root, file))) {
      errors.push(`${DOC}: ${runs}: file not found`);
      continue;
    }

    const name = isWorkflow ? file : `${runs}.md`;
    const agent = agents.get(file);
    let found = agent ? [agent] : claudeSteps(join(root, file));
    // A listed workflow with no Claude step sets neither value.
    if (found.length === 0) found = [{ model: undefined, effort: undefined }];
    for (const settings of found) {
      if (validModel && settings.model !== model) {
        errors.push(
          `${name}: model "${settings.model ?? 'none'}" differs from ${DOC} ("${model}")`,
        );
      }
      if (validEffort && settings.effort !== effort) {
        errors.push(
          `${name}: effort "${settings.effort ?? 'none'}" differs from ${DOC} ("${effort}")`,
        );
      }
    }
  }

  for (const file of agents.keys()) {
    if (!listed.has(file)) errors.push(`${file.slice(AGENTS_DIR.length + 1)}: no row in ${DOC}`);
  }
  const workflowsDir = join(root, WORKFLOWS_DIR);
  const workflows = existsSync(workflowsDir) ? readdirSync(workflowsDir).sort() : [];
  for (const file of workflows.filter((f) => /\.ya?ml$/.test(f))) {
    const path = `${WORKFLOWS_DIR}/${file}`;
    if (!listed.has(path) && claudeSteps(join(root, path)).length > 0) {
      errors.push(`${path}: no row in ${DOC}`);
    }
  }
  return errors;
}
