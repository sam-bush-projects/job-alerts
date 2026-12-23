// The HTML pages behind a sign-in link. Each one links back to sign in.

import { escapeHtml, page } from '../html.ts';

function signInPage(title: string, body: string, homeUrl: string): string {
  return page(title, `${body}\n<p><a href="${escapeHtml(homeUrl)}">Back to sign in</a></p>`);
}

/** The page a sign-in link opens. A form POST does the signing in, so link scanners can't. */
export function renderConfirmPage(action: string, homeUrl: string): string {
  return signInPage(
    'Sign in',
    `<h1>Sign in to job alerts</h1>
<form method="post" action="${escapeHtml(action)}"><button type="submit">Sign in</button></form>`,
    homeUrl,
  );
}

export function renderInvalidPage(homeUrl: string): string {
  return signInPage('Link not valid', '<h1>This link is not valid</h1>', homeUrl);
}

export function renderSpentPage(homeUrl: string): string {
  return signInPage(
    'Link no longer works',
    '<h1>This link was already used or has expired</h1>',
    homeUrl,
  );
}
