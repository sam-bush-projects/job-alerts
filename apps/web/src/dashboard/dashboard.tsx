'use client';

import { findJobBoard, type Watch, type WatchPatch } from '@job-alerts/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { ApiError, changeWatch, deleteWatch, isSignedOut, listWatches } from '../api-client.ts';
import { Button } from '../components/ui/button.tsx';
import { AddWatchForm } from './add-watch-form.tsx';
import { EditWatchForm } from './edit-watch-form.tsx';
import { applyToList } from './watch-list.ts';
import { WatchStatus } from './watch-status.tsx';

export function Dashboard() {
  // What the last action did. `focus` is for when the pressed button has left the page.
  const [message, setMessage] = useState({ text: '', focus: false });
  const report = (text: string, focus = false) => setMessage({ text, focus });
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message.focus) status.current?.focus();
  }, [message]);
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
      <AddWatchForm onResult={report} />
      {/* Always there, so that screen readers announce the text when it appears. */}
      <p ref={status} tabIndex={-1} role="status" className="break-words not-empty:mb-3">
        {error && (
          <span className="block">
            We couldn’t reload your watches. This list may be out of date.
          </span>
        )}
        {message.text}
      </p>
      {data.length === 0 ? (
        <p>You have no watches yet.</p>
      ) : (
        <ul className="space-y-3">
          {data.map((watch) => (
            <WatchItem key={watch.id} watch={watch} loadedAt={loadedAt} onResult={report} />
          ))}
        </ul>
      )}
    </>
  );
}

type WatchItemProps = {
  watch: Watch;
  loadedAt: Date;
  onResult: (message: string, focus?: boolean) => void;
};

function WatchItem({ watch, loadedAt, onResult }: WatchItemProps) {
  const client = useQueryClient();
  const id = useId();
  const [panel, setPanel] = useState<'edit' | 'delete' | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // Set at once, so that a second press before the next render is ignored too.
  const inFlight = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  // `null` deletes the watch.
  const { mutateAsync } = useMutation({
    mutationFn: async (patch: WatchPatch | null) => {
      if (patch) return changeWatch(watch.id, patch);
      await deleteWatch(watch.id);
      return null;
    },
  });
  const item = useRef<HTMLLIElement>(null);
  /** Says what happened to a removed watch. Focus moves only if it was in this item. */
  const reportGone = (text: string) => {
    const focused = document.activeElement;
    onResult(text, focused === document.body || !!item.current?.contains(focused));
  };
  const without = (watches: Watch[]) => watches.filter((w) => w.id !== watch.id);

  function startAction() {
    setFailed(false);
    onResult('');
  }

  /** Sends one change. True when the API accepted it. */
  async function send(patch: WatchPatch | null) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    startAction();
    try {
      const changed = await mutateAsync(patch);
      await applyToList(client, (watches) =>
        changed ? watches.map((w) => (w.id === changed.id ? changed : w)) : without(watches),
      );
      if (!changed) reportGone(`Deleted ${watch.url}.`);
      return true;
    } catch (error) {
      // A 401 is on its way to /sign-in (see providers.tsx).
      if (error instanceof Error && isSignedOut(error)) return false;
      if (error instanceof ApiError && error.status === 404) {
        await applyToList(client, without);
        reportGone(`${watch.url} no longer exists.`);
      } else setFailed(true);
      // After another failure, only the answer may have been lost.
      void client.invalidateQueries({ queryKey: ['watches'] });
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function open(next: 'edit' | 'delete') {
    if (inFlight.current) return;
    startAction();
    setPanel(next);
  }

  function close(button: HTMLButtonElement | null) {
    setPanel(null);
    button?.focus();
  }

  const itsButton = { 'aria-disabled': busy, 'aria-describedby': id };
  return (
    <li ref={item} className="rounded border p-3 break-words">
      <a id={id} href={watch.url} rel="noopener noreferrer" className="break-all underline">
        {watch.url}
      </a>
      {findJobBoard(watch.url)?.filtered && (
        <p className="mt-1 text-sm">
          This watches the company’s whole job list. Use keywords to narrow it.
        </p>
      )}
      <dl className="mt-2 text-sm">
        <dt className="font-medium">Include</dt>
        <dd>{watch.include.join(', ') || 'Any job'}</dd>
        <dt className="font-medium">Exclude</dt>
        <dd>{watch.exclude.join(', ') || 'None'}</dd>
      </dl>
      <WatchStatus watch={watch} loadedAt={loadedAt} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button ref={editButton} variant="outline" {...itsButton} onClick={() => open('edit')}>
          Edit
        </Button>
        <Button
          variant="outline"
          {...itsButton}
          onClick={() => void send({ paused: !watch.paused })}
        >
          {watch.paused ? 'Resume' : 'Pause'}
        </Button>
        <Button ref={deleteButton} variant="outline" {...itsButton} onClick={() => open('delete')}>
          Delete
        </Button>
      </div>
      {panel === 'edit' && (
        <EditWatchForm
          watch={watch}
          busy={busy}
          describedBy={id}
          onSave={async (patch) => {
            if (!(await send(patch))) return;
            // A slow save must not pull focus from a control the user has moved to since.
            const focused = document.activeElement;
            const form = item.current?.querySelector('form');
            if (focused === document.body || form?.contains(focused)) close(editButton.current);
            else setPanel(null);
          }}
          onCancel={() => close(editButton.current)}
        />
      )}
      {panel === 'delete' && (
        <div role="group" aria-labelledby={`${id}-question`} className="mt-3 space-y-2">
          <p id={`${id}-question`}>
            Delete <span className="break-all">{watch.url}</span>? Its history is deleted too.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button aria-disabled={busy} onClick={() => void send(null)}>
              Delete watch
            </Button>
            <Button
              autoFocus
              variant="outline"
              aria-disabled={busy}
              onClick={() => {
                if (!busy) close(deleteButton.current);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {failed && (
        <p role="alert" className="mt-2 text-red-700">
          The change wasn’t saved. Try again.
        </p>
      )}
    </li>
  );
}
