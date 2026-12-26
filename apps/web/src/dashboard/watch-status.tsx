import { watchState, type Watch, type WatchState } from '@job-alerts/shared';

const STATES: Record<WatchState, { label: string; help?: string }> = {
  paused: { label: 'Paused', help: 'You won’t get alerts until you resume it.' },
  overdue: {
    label: 'Checks delayed',
    help: 'This page hasn’t been checked on time. The next check should run soon.',
  },
  waiting: {
    label: 'First check due',
    help: 'The first check runs within a few minutes. Jobs already listed won’t trigger an alert.',
  },
  unsupported: {
    label: 'Not supported yet',
    help: 'We don’t support this site yet. We’ll try again once a day.',
  },
  failing: {
    label: 'Not working',
    help: 'We can’t read jobs from this page. Check that the link opens a list of jobs.',
  },
  retrying: {
    label: 'Retrying',
    help: 'The last check failed. We’ll try again at the next check.',
  },
  empty: {
    label: 'No jobs found',
    help: 'This page used to list jobs and now shows none. It may have changed.',
  },
  ok: { label: 'Working' },
};

const relative = new Intl.RelativeTimeFormat('en');

/** "12 minutes ago", rounded down. A time slightly ahead of the clock is "less than a minute ago". */
function timeAgo(iso: string) {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'less than a minute ago';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 24 * 60) return relative.format(-Math.floor(minutes / 60), 'hour');
  return relative.format(-Math.floor(minutes / (24 * 60)), 'day');
}

function Time({ iso }: { iso: string | null }) {
  if (iso === null) return 'Never';
  const full = new Date(iso).toLocaleString('en', { dateStyle: 'full', timeStyle: 'short' });
  return (
    <time dateTime={iso} title={full}>
      {timeAgo(iso)}
    </time>
  );
}

/** The state is as of `loadedAt`; the times count from now, so they stay true while reloads fail. */
export function WatchStatus({ watch, loadedAt }: { watch: Watch; loadedAt: Date }) {
  const state = watchState(watch, loadedAt);
  const { label, help } = STATES[state];
  const { lastCheckedAt, lastChangedAt, lastPostingCount } = watch.health;
  const jobs =
    lastPostingCount === null
      ? 'Unknown'
      : `${lastPostingCount} ${lastPostingCount === 1 ? 'job' : 'jobs'}${state === 'ok' ? '' : ' when last read'}`;
  return (
    <div className="mt-2 text-sm">
      <p className="font-semibold">{label}</p>
      {help && <p>{help}</p>}
      <dl className="mt-2">
        <dt className="font-medium">Last checked</dt>
        <dd>
          <Time iso={lastCheckedAt} />
        </dd>
        <dt className="font-medium">Last new job</dt>
        <dd>
          <Time iso={lastChangedAt} />
        </dd>
        <dt className="font-medium">Jobs</dt>
        <dd>{jobs}</dd>
      </dl>
    </div>
  );
}
