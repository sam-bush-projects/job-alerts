// The sign-in link email (docs/specs/auth-magic-link.md, Behaviour).

import { escapeHtml, type RenderedEmail } from './render-alert-email.ts';

export function renderSignInEmail(url: string): RenderedEmail {
  const intro = 'Use this link to sign in to Job Alerts:';
  const expiry = 'It expires in 15 minutes and works once.';
  const ignore = "If you didn't ask for this, ignore this email.";
  const link = `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`;
  const paragraphs = [intro, link, expiry, escapeHtml(ignore)].map((p) => `<p>${p}</p>`);
  return {
    subject: 'Your Job Alerts sign-in link',
    text: [intro, url, expiry, ignore].join('\n\n'),
    html: `<!DOCTYPE html>\n<html><body>${paragraphs.join('')}</body></html>`,
  };
}
