// Judges the verdict lines in a PR description, for `review-verdicts --check`
// (docs/specs/review-verdicts.md). Pure: no git, no env. A problem never quotes the description,
// which anyone who can edit the PR controls.

// A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`.
const PASS = /^pass(?:$|[,.;])/;
const NOT_NEEDED = /^not needed(?:$|[,.;])/;
const NOT_RUN = /^not run:\s*\S/;
const ACCEPTED = /^accepted by\s+[^:\s][^:]*:\s*\S/;
// What the template leaves to fill in; no verdict passes with one left.
const PLACEHOLDER = /<(?:n|reason|name|finding)>|\bNAME\b|\bFINDING\b/;

// What can sit between the words of a name: `**Security review**:`, `<b>Security review</b>:`.
const GAP = '(?:[\\s*_`]|<[^<>]*>)*';

const QUOTE = /^(?: {0,3}>)*/;
// The start of a code block, also on a list item. Later backticks make it inline code.
const FENCE = /^(?<item> *(?:(?:[-*+]|\d+[.)]) +)+)? *(?<fence>`{3,}(?!.*`)|~{3,})/;
const INLINE_CODE_OR_COMMENT = /(?<!`)(?<ticks>`+)(?!`).*?(?<!`)\k<ticks>(?!`)|<!--/g;

/** The line with each tab as the spaces up to the next tab stop. */
const expandTabs = (line: string) =>
  line
    .split('\t')
    .map((text, i, all) => (i < all.length - 1 ? text.padEnd(4 * (text.length >> 2) + 4) : text))
    .join('');

/** The line without the comments that end on it; comment marks in inline code are text. */
function withoutComments(line: string): string {
  let shown = '';
  let from = 0;
  for (const { 0: mark, index } of line.matchAll(INLINE_CODE_OR_COMMENT)) {
    if (mark !== '<!--' || index < from) continue;
    const end = line.indexOf('-->', index + mark.length);
    if (end < 0) break;
    shown += line.slice(from, index);
    from = end + 3;
  }
  return shown + line.slice(from);
}

/** The lines of the Commands run section that GitHub shows as text: no comments, no code blocks. */
function commandsRun(body: string): string[] {
  const lines: string[] = [];
  let inside = false;
  let comment = false;
  // The open code block: its fence, the quotes around it and the indent of its list item's text.
  let block: { fence: string; quotes: number; indent: number } | undefined;
  for (const raw of body.split(/\r?\n/)) {
    let line = expandTabs(raw);
    if (comment) {
      const end = line.indexOf('-->');
      if (end < 0) continue;
      comment = false;
      line = line.slice(end + 3);
    }
    const quote = QUOTE.exec(line)?.[0] ?? '';
    const quotes = quote.split('>').length - 1;
    const text = line.slice(quote.length);
    // A block also ends where its quote or list item does.
    const outdented = text.trim() !== '' && text.search(/\S/) < (block?.indent ?? 0);
    if (block && (quotes < block.quotes || outdented)) block = undefined;
    if (block) {
      const mark = text.trim();
      const closes = mark.startsWith(block.fence) && !mark.replaceAll(block.fence.charAt(0), '');
      if (closes && quotes === block.quotes) block = undefined;
      continue;
    }
    const { fence, item = '' } = FENCE.exec(text)?.groups ?? {};
    if (fence) {
      block = { fence, quotes, indent: item.length };
      continue;
    }
    line = withoutComments(line);
    // Only a comment that starts a line hides the lines after it.
    comment = /^ {0,3}<!--/.test(line);
    if (comment) continue;
    const heading = /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === 'Commands run';
    else if (inside) lines.push(line);
  }
  return lines;
}

/**
 * What is wrong with the description's verdicts; empty when they pass. `changed` is every changed
 * file; `sensitive` those that need a security review, safe to print.
 */
export function verdictProblems(body: string, changed: string[], sensitive: string[]): string[] {
  const lines = commandsRun(body);
  const problems: string[] = [];
  // The verdict on the one `- ` line that starts with `name`, or '' if it still has a placeholder.
  // A problem if there is none, or if more than one line has the name anywhere, in any Markdown or
  // case: the lines may contradict.
  const verdict = (name: string): string | undefined => {
    const start = `- ${name}`;
    const tokens = name.match(/\w+|[^\w\s]/g) ?? [];
    const named = new RegExp(tokens.map((token) => token.replace(/\W/, '\\$&')).join(GAP), 'i');
    const found = lines.filter((line) => named.test(line));
    if (found.length === 1 && found[0]?.startsWith(start)) {
      const said = found[0].slice(start.length).trim();
      return PLACEHOLDER.test(said) ? '' : said;
    }
    const count = found.length > 1 ? `more than one "${name}" line` : `no line starting "${start}"`;
    problems.push(`Commands run has ${count}`);
    return undefined;
  };

  const reviewer = verdict('Reviewer (in session):');
  const docsOnly = changed.every((path) => path.startsWith('docs/') && path.endsWith('.md'));
  if (reviewer !== undefined && !PASS.test(reviewer) && !(docsOnly && NOT_RUN.test(reviewer))) {
    problems.push(
      '"Reviewer (in session):" must say "pass", or "not run: <reason>" when every changed file is Markdown under docs/, with no placeholder left',
    );
  }

  const security = verdict('Security review:');
  if (security === undefined || PASS.test(security) || ACCEPTED.test(security)) return problems;
  if (!NOT_NEEDED.test(security)) {
    problems.push(
      '"Security review:" must say "pass", "accepted by <name>: <finding>" or "not needed", with no placeholder left',
    );
  } else if (sensitive.length > 0) {
    problems.push(
      `"Security review:" says "not needed", but these need a security review: ${sensitive.join(', ')}`,
    );
  }
  return problems;
}
