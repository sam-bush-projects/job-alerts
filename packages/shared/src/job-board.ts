// Which links are a hiring platform's job list, and where its JSON feed is
// (docs/specs/platform-feeds.md).

export type JobPlatform = 'greenhouse';

export interface JobBoard {
  platform: JobPlatform;
  feedUrl: string;
}

const GREENHOUSE_HOSTS = new Set(['boards.greenhouse.io', 'job-boards.greenhouse.io']);
const GREENHOUSE_FEED = /^https:\/\/boards-api\.greenhouse\.io\/v1\/boards\/[^/?#]+\/jobs$/;

/** The company's name from a Greenhouse job-list link, still percent-encoded as in a path. */
function greenhouseName({ host, pathname, searchParams }: URL): string | undefined {
  // A single job (`gh_jid`) is not a job list.
  if (!GREENHOUSE_HOSTS.has(host) || searchParams.has('gh_jid')) return undefined;
  const path = pathname.replace(/\/$/, '');
  if (host === 'boards.greenhouse.io' && path === '/embed/job_board') {
    return encodeURIComponent(searchParams.get('for') ?? '');
  }
  return /^\/([^/]+)$/.exec(path)?.[1];
}

/** The job list a link points to, or `null` for any other link. Never throws. */
export function findJobBoard(url: string): JobBoard | null {
  if (!URL.canParse(url)) return null;
  const link = new URL(url);
  if (link.protocol !== 'https:' && link.protocol !== 'http:') return null;
  let name: string;
  try {
    name = decodeURIComponent(greenhouseName(link) ?? '');
  } catch {
    return null;
  }
  if (['', '.', '..', 'embed'].includes(name)) return null;
  return {
    platform: 'greenhouse',
    feedUrl: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(name)}/jobs`,
  };
}

/** The platform whose feed address this is, or `null`. */
export function jobFeedPlatform(url: string): JobPlatform | null {
  return GREENHOUSE_FEED.test(url) ? 'greenhouse' : null;
}
