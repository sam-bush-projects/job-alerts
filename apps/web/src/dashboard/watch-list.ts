import type { Watch } from '@job-alerts/shared';
import type { QueryClient } from '@tanstack/react-query';

/** Puts a change the API accepted into the loaded list, so that no late reload undoes it. */
export async function applyToList(client: QueryClient, change: (watches: Watch[]) => Watch[]) {
  const queryKey = ['watches'];
  const stale = client.getQueryState(queryKey)?.status === 'error';
  // A GET in flight may have been answered before the change.
  await client.cancelQueries({ queryKey });
  // The load time stays: the other watches are no newer than they were.
  const updatedAt = client.getQueryState(queryKey)?.dataUpdatedAt;
  client.setQueryData<Watch[]>(queryKey, (watches) => watches && change(watches), {
    ...(updatedAt && { updatedAt }),
  });
  // Setting data clears the error, so reload: a list that is still old says so again.
  if (stale) void client.invalidateQueries({ queryKey });
}
