/** What a user types in a keyword field: comma-separated, blanks dropped. */
export const parseKeywords = (text: string) =>
  text
    .split(',')
    .map((keyword) => keyword.trim())
    .filter(Boolean);

/** The message for the shared schema's issues on one keyword list. */
export const keywordsError = (issues: { code: string; path: PropertyKey[] }[]) =>
  // A path of just the list is about the list, and too many outranks one bad keyword.
  issues.some((issue) => issue.code === 'too_big' && issue.path.length === 1)
    ? 'Use at most 20 keywords.'
    : 'Each keyword needs a letter or digit, and at most 60 characters.';
