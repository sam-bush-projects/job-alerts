// The bare HTML page the API's link routes answer with.

const PAGE_STYLE = 'font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto;';

/** A whole page. `title` and `body` are HTML: escape any value put into them. */
export function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="${PAGE_STYLE}">
${body}
</body>
</html>
`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
