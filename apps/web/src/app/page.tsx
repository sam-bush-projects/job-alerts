import Link from 'next/link';
import { Dashboard } from '../dashboard/dashboard.tsx';
import { DeleteAccount } from '../dashboard/delete-account.tsx';
import { SignOutButton } from '../dashboard/sign-out-button.tsx';

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <h1 className="text-2xl font-semibold">Your watches</h1>
        <SignOutButton />
      </div>
      <Dashboard />
      <footer className="mt-8 space-y-4">
        <DeleteAccount />
        <Link href="/privacy" className="inline-block underline">
          Privacy
        </Link>
      </footer>
    </main>
  );
}
