import { Dashboard } from '../dashboard/dashboard.tsx';

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-4 text-2xl font-semibold">Your watches</h1>
      <Dashboard />
    </main>
  );
}
