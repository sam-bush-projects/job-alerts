import type { Metadata } from 'next';
import { SignInForm } from '../../sign-in/sign-in-form.tsx';

export const metadata: Metadata = { title: 'Sign in – Job Alerts' };

export default function Page() {
  return (
    <main className="mx-auto max-w-sm p-4">
      <h1 className="mb-4 text-2xl font-semibold">Sign in</h1>
      <SignInForm />
    </main>
  );
}
