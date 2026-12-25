// Judges the verdict lines in a PR description, for `review-verdicts --check`
// (docs/specs/review-verdicts.md). Pure: no git, no env. A problem never quotes the description,
// which anyone who can edit the PR controls.

/** A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`. */
const PASS = /^pass([,.;](?!.*<n>)|$)/;
const NOT_NEEDED = /^not needed([,.;]|$)/;
// A copied `<n>`, `<reason>`, `NAME` or `FINDING` is still a placeholder.
const NOT_RUN = /^not run:\s*[^\s<]/;
const ACCEPTED = /^accepted by\s+(?!NAME:)[^:\s<][^:]*:\s*(?!FINDING$)[^\s<]/;

// Emphasis, code marks and HTML tags, which can sit inside a name: `**Security review**:`.
const MARKUP = /[*_`]|<[^>]*>/g;

/** The lines of the Commands run section, without HTML comments, which GitHub does not show. */
function commandsRun(body: string): string[] {
  const lines = body.replace(/<!--[\s\S]*?(-->|$)/g, '').split(/\r?\n/);
  let inside = false;
  let fence = '';
  return lines.filter((line) => {
    if (fence) {
      // Only a fence of the same character, at least as long, closes the block.
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line)?.[1];
      if (close?.startsWith(fence)) fence = '';
      return false;
    }
    // "```a``` b" is inline code, not a fence.
    fence = /^\s*(`{3,}(?!.*`)|~{3,})/.exec(line)?.[1] ?? '';
    const heading = /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === 'Commands run';
    return inside && !fence && !heading;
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
    const found = lines.filter((line) => {
      const plain = line.replace(MARKUP, '').replace(/\s+/g, ' ').replaceAll(' :', ':');
      return plain.toLowerCase().includes(name.toLowerCase());
    });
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
