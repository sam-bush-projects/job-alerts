'use client';

import type { Watch } from '@job-alerts/shared';
import { useQuery } from '@tanstack/react-query';
import { listWatches } from '../api-client.ts';

export function Dashboard() {
  const { data, isPending, refetch } = useQuery({ queryKey: ['watches'], queryFn: listWatches });

  if (isPending) return <p role="status">Loading your watches…</p>;
  if (!data)
    return (
      <div role="alert">
        <p>We couldn’t load your watches.</p>
        <button
          type="button"
          className="mt-2 rounded border px-4 py-2"
          onClick={() => void refetch()}
        >
          Try again
        </button>
      </div>
    );
  if (data.length === 0) return <p>You have no watches yet.</p>;
  return (
    <ul className="space-y-3">
      {data.map((watch) => (
        <WatchItem key={watch.id} watch={watch} />
      ))}
    </ul>
  );
}

function WatchItem({ watch }: { watch: Watch }) {
  return (
    <li className="rounded border p-3 break-words">
      <a href={watch.url} rel="noopener noreferrer" className="break-all underline">
        {watch.url}
      </a>
      <dl className="mt-2 text-sm">
        <dt className="font-medium">Include</dt>
        <dd>{watch.include.join(', ') || 'Any job'}</dd>
        <dt className="font-medium">Exclude</dt>
        <dd>{watch.exclude.join(', ') || 'None'}</dd>
      </dl>
    </li>
  );
}
