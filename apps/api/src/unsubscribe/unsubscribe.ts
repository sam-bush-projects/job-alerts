import { verifyUnsubscribeToken } from '@job-alerts/shared';
import { escapeHtml, page } from '../html.ts';

export type PauseWatch = (watchId: string, now: Date) => Promise<void>;

/** The watch id a valid token names, or null when the token is malformed or not signed with `secret`. */
export async function checkToken(token: string, secret: string): Promise<string | null> {
  return verifyUnsubscribeToken(token, secret);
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
