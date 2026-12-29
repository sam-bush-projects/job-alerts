import type { Metadata } from 'next';
import Link from 'next/link';
import { SignInForm } from '../../sign-in/sign-in-form.tsx';

export const metadata: Metadata = { title: 'Sign in – Job Alerts' };

export default function Page() {
  return (
    <main className="mx-auto max-w-sm p-4">
      <h1 className="mb-4 text-2xl font-semibold">Sign in</h1>
      <div className="mb-6 space-y-2">
        <p>Get an email when a company posts a job that matches your keywords.</p>
        <p>
          Paste a link to a company’s job list on Greenhouse, Lever or Ashby. Some other careers
          pages work too, and your dashboard shows which ones.
        </p>
        <p>
          We check each page about every 30 minutes. New here? Enter your email and we’ll create
          your account.
        </p>
      </div>
      <SignInForm />
      <p className="mt-6">
        <Link href="/privacy" className="underline">
          Privacy
        </Link>
      </p>
    </main>
  );
}
