'use client';

import type { Watch } from '@job-alerts/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { isSignedOut, listWatches } from '../api-client.ts';
import { Button } from '../components/ui/button.tsx';
import { AddWatchForm } from './add-watch-form.tsx';
import { WatchStatus } from './watch-status.tsx';

export function Dashboard() {
  const [added, setAdded] = useState('');
  const { data, dataUpdatedAt, error, errorUpdateCount, isFetching, refetch } = useQuery({
    queryKey: ['watches'],
    queryFn: listWatches,
    // Every minute while the tab is visible, and at once when it becomes visible again.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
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
  // States are as of the last good load, so old data never turns into "Checks delayed".
  const loadedAt = new Date(dataUpdatedAt);
  return (
    <>
      <AddWatchForm onResult={setAdded} />
      {/* Always there, so that screen readers announce the text when it appears. */}
      <p role="status" className="break-words not-empty:mb-3">
        {error ? 'We couldn’t reload your watches. This list may be out of date.' : added}
      </p>
      {data.length === 0 ? (
        <p>You have no watches yet.</p>
      ) : (
        <ul className="space-y-3">
          {data.map((watch) => (
            <WatchItem key={watch.id} watch={watch} loadedAt={loadedAt} />
          ))}
        </ul>
      )}
    </>
  );
}

function WatchItem({ watch, loadedAt }: { watch: Watch; loadedAt: Date }) {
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
      <WatchStatus watch={watch} loadedAt={loadedAt} />
    </li>
  );
}
