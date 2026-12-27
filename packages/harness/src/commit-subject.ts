// The rule for commit subjects and PR titles (docs/specs/commit-conventions.md). Node built-ins only,
// and no repo imports: the `commit-msg` hook and CI run it without an install.
import { readFileSync } from 'node:fs';

const TYPES = [
  'feat',
  'fix',
  'docs',
  'chore',
  'refactor',
  'test',
  'ci',
  'build',
  'perf',
  'style',
  'revert',
];
const FORMAT = '<type>(<scope>): <summary>';
const MAX_LENGTH = { commit: 72, title: 100 };
/** Subjects that git writes itself. */
const GIT_PREFIXES = ['Merge ', 'Revert "', 'Reapply "', 'fixup! ', 'squash! ', 'amend! '];
const USAGE =
  'usage: node packages/harness/src/bin/commit-subject.ts --file <path> | --title <text>';

export type SubjectResult = { ok: true } | { ok: false; reason: string };

export function checkSubject(subject: string, kind: 'commit' | 'title'): SubjectResult {
  const fail = (reason: string): SubjectResult => ({ ok: false, reason });
  if (kind === 'commit' && GIT_PREFIXES.some((prefix) => subject.startsWith(prefix))) {
    return { ok: true };
  }
  const match = /^([^\s(:!]+)(?:\(([^)]*)\))?!?:(.*)$/.exec(subject);
  if (!match) return fail(`no type, expected "${FORMAT}"`);
  const [, type = '', scope, rest = ''] = match;
  if (!TYPES.includes(type)) return fail(`unknown type, use one of ${TYPES.join(', ')}`);
  if (scope !== undefined && !/^[a-z0-9-]+$/.test(scope)) {
    return fail('the scope may hold only lowercase letters, digits and -');
  }
  if (rest.trim() === '') return fail('the summary is empty');
  if (!/^ \S/.test(rest)) return fail('put one space after the colon');
  const length = [...subject].length;
  const max = MAX_LENGTH[kind];
  if (length > max) return fail(`${length} characters, at most ${max}`);
  return { ok: true };
}

/** Runs the script's arguments and returns what it prints and its exit code. */
export function commitSubject(args: string[]): { stderr: string; code: number } {
  const say = (text: string, code: number) => ({ stderr: `commit-subject: ${text}\n`, code });
  const [option, value] = args;
  if (args.length !== 2 || value === undefined || (option !== '--file' && option !== '--title')) {
    return say(USAGE, 2);
  }
  let subject = value;
  if (option === '--file') {
    let message: string;
    try {
      message = readFileSync(value, 'utf8');
    } catch {
      return say(`cannot read the message file, ${USAGE}`, 2);
    }
    const first = message.split('\n').find((line) => line.trim() !== '' && !line.startsWith('#'));
    subject = first?.trimEnd() ?? '';
  }
  const result = checkSubject(subject, option === '--file' ? 'commit' : 'title');
  if (result.ok) return { stderr: '', code: 0 };
  // Control characters would break the one line.
  return say(`${result.reason}: "${subject.replace(/\p{Cc}/gu, ' ')}"`, 1);
}
