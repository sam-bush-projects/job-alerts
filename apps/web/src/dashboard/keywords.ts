/** What a user types in a keyword field: comma-separated, blanks dropped. */
export const parseKeywords = (text: string) =>
  text
    .split(',')
    .map((keyword) => keyword.trim())
    .filter(Boolean);

/** The message for a shared schema issue on a keyword list. */
export const keywordsError = (issue: { code: string; path: PropertyKey[] }) =>
  // A path of just the list is about the list; a longer one is about one keyword.
  issue.code === 'too_big' && issue.path.length === 1
    ? 'Use at most 20 keywords.'
    : 'Each keyword needs a letter or digit, and at most 50 characters.';
