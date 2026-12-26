// Judges the verdict lines in a PR description, for `review-verdicts --check`
// (docs/specs/review-verdicts.md). Pure: no git, no env. A problem never quotes the description,
// which anyone who can edit the PR controls.

// A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`. A copied
// `<n>`, `<reason>`, `NAME` or `FINDING` after it is an unfilled placeholder.
const FILLED_REST = '(?:$|[,.;](?!.*(?:<\\w+>|\\bNAME\\b|\\bFINDING\\b)))';
const PASS = new RegExp(`^pass${FILLED_REST}`);
const NOT_NEEDED = new RegExp(`^not needed${FILLED_REST}`);
const NOT_RUN = /^not run:\s*[^\s<]/;
const ACCEPTED = /^accepted by\s+(?!NAME:)[^:\s<][^:]*:\s*(?!FINDING$)[^\s<]/;

// What can sit between the words of a name: `**Security review**:`, `<b>Security review</b>:`.
const GAP = '(?:[\\s*_`]|<[^<>]*>)*';

// Whichever starts first wins, as on GitHub: a code block (also one that opens on a list item or in
// a quote), inline code, or an HTML comment. An unclosed block or comment runs to the end.
const CODE_BLOCK =
  /^(?:[ \t]|[-*+>]|\d+[.)])*(?<fence>`{3,}(?=[^`\n]*$)|~{3,}).*(?:\n(?![ \t>]*\k<fence>[`~]*[ \t]*$).*)*(?:\n.*)?/;
const INLINE_CODE = /(?<!`)(?<ticks>`+)(?!`).*?(?<!`)\k<ticks>(?!`)/;
const COMMENT = /<!--[^]*?(?:-->|$(?![^]))/;
const CODE_OR_COMMENT = new RegExp(
  [CODE_BLOCK, INLINE_CODE, COMMENT].map((part) => part.source).join('|'),
  'gm',
);

/** The lines of the Commands run section, without HTML comments and code blocks. */
function commandsRun(body: string): string[] {
  const text = body.replaceAll('\r\n', '\n');
  let shown = '';
  let from = 0;
  for (const match of text.matchAll(CODE_OR_COMMENT)) {
    shown += text.slice(from, match.index) + (match.groups?.ticks ? match[0] : '');
    from = match.index + match[0].length;
  }
  let inside = false;
  return (shown + text.slice(from)).split('\n').filter((line) => {
    const heading = /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === 'Commands run';
    return inside && !heading;
  });
}

/**
 * What is wrong with the description's verdicts; empty when they pass. `changed` is every changed
 * file; `sensitive` those that need a security review, safe to print.
 */
export function verdictProblems(body: string, changed: string[], sensitive: string[]): string[] {
  const lines = commandsRun(body);
  const problems: string[] = [];
  // The verdict on the one `- ` line that starts with `name`. A problem if there is none, or if
  // more than one line has the name anywhere, in any Markdown or case: the lines may contradict.
  const verdict = (name: string): string | undefined => {
    const start = `- ${name}`;
    const tokens = name.match(/\w+|[^\w\s]/g) ?? [];
    const named = new RegExp(tokens.map((token) => token.replace(/\W/, '\\$&')).join(GAP), 'i');
    const found = lines.filter((line) => named.test(line));
    if (found.length === 1 && found[0]?.startsWith(start)) {
      return found[0].slice(start.length).trim();
    }
    const count = found.length > 1 ? `more than one "${name}" line` : `no line starting "${start}"`;
    problems.push(`Commands run has ${count}`);
    return undefined;
  };

  const reviewer = verdict('Reviewer (in session):');
  const docsOnly = changed.every((path) => path.startsWith('docs/') && path.endsWith('.md'));
  if (reviewer !== undefined && !PASS.test(reviewer) && !(docsOnly && NOT_RUN.test(reviewer))) {
    problems.push(
      '"Reviewer (in session):" must say "pass", or "not run: <reason>" when every changed file is Markdown under docs/',
    );
  }

  const security = verdict('Security review:');
  if (security === undefined || PASS.test(security) || ACCEPTED.test(security)) return problems;
  if (!NOT_NEEDED.test(security)) {
    problems.push(
      '"Security review:" must say "pass", "accepted by <name>: <finding>" or "not needed"',
    );
  } else if (sensitive.length > 0) {
    problems.push(
      `"Security review:" says "not needed", but these need a security review: ${sensitive.join(', ')}`,
    );
  }
  return problems;
}
