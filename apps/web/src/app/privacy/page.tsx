import { SESSION_TTL_MS } from '@job-alerts/shared';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Privacy – Job Alerts' };

const ISSUES_URL = 'https://github.com/sam-bush-projects/job-alerts/issues';
const SESSION_DAYS = SESSION_TTL_MS / (24 * 60 * 60_000);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-xl font-semibold">{title}</h2>
      <p>{children}</p>
    </section>
  );
}

/** Change the text and the date in the same pull request as any change to what is stored. */
export default function Page() {
  return (
    <main className="mx-auto max-w-2xl p-4 break-words">
      <h1 className="text-2xl font-semibold">Privacy</h1>
      <p className="mt-2">
        Last changed <time dateTime="2026-12-30">30 December 2026</time>
      </p>
      <Section title="Stored">
        We store your email address, your watches and keywords, the jobs found on your pages, the
        alerts sent to you, and when you signed in. Each request for a sign-in link is stored with
        your IP address (for IPv6, only the network part).
      </Section>
      <Section title="Used for">
        We use this to sign you in, check your pages, send your alerts, and stop abuse of the
        sign-in form. There are no ads and no analytics, and nothing is sold.
      </Section>
      <Section title="Shared">
        Resend delivers the emails, so it handles your address and what the emails say. Cloudflare
        carries the traffic to this site, so it handles your IP address, and it stores our backup
        copies. The career pages you watch are read by our server and aren’t told who you are.
      </Section>
      <Section title="Cookie">
        One cookie, <code>ja_session</code>, keeps you signed in for {SESSION_DAYS} days.
      </Section>
      <Section title="Kept">
        We keep your data until you delete your account. Deleting a watch deletes its jobs and
        alerts at once. Backup copies can hold deleted data for up to 30 days, and Resend keeps its
        own record of sent emails.
      </Section>
      <Section title="Your ways">
        You can stop one watch with the link in any alert email, and delete everything with “Delete
        account” on your dashboard. Ask questions in the repository’s{' '}
        <a href={ISSUES_URL} className="underline">
          GitHub issues
        </a>
        . Issues are public, so leave personal details out.
      </Section>
    </main>
  );
}
