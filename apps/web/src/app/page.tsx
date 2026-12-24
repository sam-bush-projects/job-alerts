import { Dashboard } from '../dashboard/dashboard.tsx';
import { SignOutButton } from '../dashboard/sign-out-button.tsx';

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <h1 className="text-2xl font-semibold">Your watches</h1>
        <SignOutButton />
      </div>
      <Dashboard />
    </main>
  );
}
