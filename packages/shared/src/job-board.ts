// Which links are a hiring platform's job list, and where its JSON feed is
// (docs/specs/platform-feeds.md).

export type JobPlatform = 'greenhouse' | 'lever' | 'ashby';

/** A company's job list, with its feed address, or a single job, which has none. */
export type JobBoard = { platform: JobPlatform } & (
  | { singleJob: false; feedUrl: string; filtered: boolean }
  | { singleJob: true; feedUrl?: never; filtered: false }
);

interface Platform {
  platform: JobPlatform;
  /** Each job-list host, and the feed address of a company on it. `name` is URL-encoded. */
  feeds: ReadonlyMap<string, (name: string) => string>;
  /** Matches the feed addresses above. */
  feedPattern: RegExp;
  /** The company's name in a link, still percent-encoded. `undefined`: not a job list. */
  linkName: (link: URL) => string | undefined;
  /** Matches the path of one job. Captures the company's name. */
  jobPath: RegExp;
  /** A query parameter that turns a job-list link into one job's. */
  jobParam?: string;
  /** Names that are a path of the platform itself, not a company. */
  reservedNames: readonly string[];
}

/** The path's only segment, a trailing slash aside. */
function onlySegment({ pathname }: URL): string | undefined {
  return /^\/([^/]+)\/?$/.exec(pathname)?.[1];
}

function greenhouseName(link: URL): string | undefined {
  if (link.host === 'boards.greenhouse.io' && /^\/embed\/job_board\/?$/.test(link.pathname)) {
    return encodeURIComponent(link.searchParams.get('for') ?? '');
  }
  return onlySegment(link);
}

/** `/<name>/<id>`, with anything after it. */
const JOB_PATH = /^\/([^/]+)\/[^/]+/;

/** Query parameters that don't narrow a job list, besides `utm_*`. */
const UNFILTERING_PARAMS = new Set([
  'for',
  'gh_src',
  'lever-source',
  'lever-origin',
  'source',
  'ref',
]);

const greenhouseFeed = (name: string) => `https://boards-api.greenhouse.io/v1/boards/${name}/jobs`;

const PLATFORMS: readonly Platform[] = [
  {
    platform: 'greenhouse',
    feeds: new Map([
      ['boards.greenhouse.io', greenhouseFeed],
      ['job-boards.greenhouse.io', greenhouseFeed],
    ]),
    feedPattern: /^https:\/\/boards-api\.greenhouse\.io\/v1\/boards\/[^/?#]+\/jobs$/,
    linkName: greenhouseName,
    jobPath: /^\/([^/]+)\/jobs\/[^/]+/,
    jobParam: 'gh_jid',
    reservedNames: ['embed'],
  },
  {
    platform: 'lever',
    feeds: new Map([
      ['jobs.lever.co', (name) => `https://api.lever.co/v0/postings/${name}?mode=json`],
      ['jobs.eu.lever.co', (name) => `https://api.eu.lever.co/v0/postings/${name}?mode=json`],
    ]),
    feedPattern: /^https:\/\/api(\.eu)?\.lever\.co\/v0\/postings\/[^/?#]+\?mode=json$/,
    linkName: onlySegment,
    jobPath: JOB_PATH,
    reservedNames: [],
  },
  {
    platform: 'ashby',
    feeds: new Map([
      ['jobs.ashbyhq.com', (name) => `https://api.ashbyhq.com/posting-api/job-board/${name}`],
    ]),
    feedPattern: /^https:\/\/api\.ashbyhq\.com\/posting-api\/job-board\/[^/?#]+$/,
    linkName: onlySegment,
    jobPath: JOB_PATH,
    reservedNames: [],
  },
];

/** What a job-list or single-job link points to, or `null` for any other link. Never throws. */
export function findJobBoard(url: string): JobBoard | null {
  if (!URL.canParse(url)) return null;
  const link = new URL(url);
  if (link.protocol !== 'https:' && link.protocol !== 'http:') return null;
  for (const { platform, feeds, linkName, jobPath, jobParam, reservedNames } of PLATFORMS) {
    const feed = feeds.get(link.host);
    if (!feed) continue;
    const listName = linkName(link);
    let name: string;
    try {
      name = decodeURIComponent(listName ?? jobPath.exec(link.pathname)?.[1] ?? '');
    } catch {
      return null;
    }
    if (['', '.', '..', ...reservedNames].includes(name)) return null;
    if (listName === undefined || (jobParam && link.searchParams.has(jobParam))) {
      return { platform, singleJob: true, filtered: false };
    }
    const filtered = [...link.searchParams.keys()].some(
      (key) => !key.startsWith('utm_') && !UNFILTERING_PARAMS.has(key),
    );
    return { platform, feedUrl: feed(encodeURIComponent(name)), singleJob: false, filtered };
  }
  return null;
}

/** The platform whose feed address this is, or `null`. */
export function jobFeedPlatform(url: string): JobPlatform | null {
  return PLATFORMS.find(({ feedPattern }) => feedPattern.test(url))?.platform ?? null;
}
