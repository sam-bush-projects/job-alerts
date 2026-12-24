'use client';

import type { Watch } from '@job-alerts/shared';
import { useQuery } from '@tanstack/react-query';
import { isSignedOut, listWatches } from '../api-client.ts';
import { Button } from '../components/ui/button.tsx';

export function Dashboard() {
  const { data, error, errorUpdateCount, isFetching, refetch } = useQuery({
    queryKey: ['watches'],
    queryFn: listWatches,
  });
  const loading = <p role="status">Loading your watches…</p>;

  // A 401 is on its way to /sign-in (see providers.tsx), so it shows neither an error nor data.
  if (isSignedOut(error)) return loading;
  // The count, not `error`: a retry clears the error, and the button must stay to keep its focus.
  if (!data)
    return errorUpdateCount === 0 ? (
      loading
    ) : (
      <div role="alert">
        <p>We couldn’t load your watches.</p>
        <Button
          variant="outline"
          className="mt-2"
          aria-disabled={isFetching}
          onClick={() => {
            if (!isFetching) void refetch();
          }}
        >
          Try again
        </Button>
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
