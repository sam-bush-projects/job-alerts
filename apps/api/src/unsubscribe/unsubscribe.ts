import { verifyUnsubscribeToken } from '@job-alerts/shared';

export type PauseWatch = (watchId: string, now: Date) => Promise<void>;

/** The watch id a valid token names, or null when the token is malformed or not signed with `secret`. */
export async function checkToken(token: string, secret: string): Promise<string | null> {
  return verifyUnsubscribeToken(token, secret);
}

const PAGE_STYLE = 'font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto;';

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="${PAGE_STYLE}">
${body}
</body>
</html>
`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** The page a link in an alert email opens. A form POST does the pausing, so link scanners can't. */
export function renderConfirmPage(action: string): string {
  return page(
    'Pause job alerts',
    `<h1>Pause alerts for this watch?</h1>
<form method="post" action="${escapeHtml(action)}"><button type="submit">Pause alerts</button></form>`,
  );
}

export function renderDonePage(): string {
  return page(
    'Alerts paused',
    '<h1>Alerts paused</h1>\n<p>You will not get more alerts for this watch.</p>',
  );
}
