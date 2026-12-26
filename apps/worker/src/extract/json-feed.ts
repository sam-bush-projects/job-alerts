import type { JobPlatform, Posting } from '@job-alerts/shared';
import { asString, isRecord, toPostings } from './normalise.ts';

interface Fields {
  list: string | null;
  title: string;
  link: string;
  listedFlag?: string;
}

/**
 * Where each platform's feed keeps its jobs (`null`: the feed is the list itself), and each
 * job's title and public link. A job whose `listedFlag` field is `false` is not public.
 */
const FIELDS = {
  greenhouse: { list: 'jobs', title: 'title', link: 'absolute_url' },
  lever: { list: null, title: 'text', link: 'hostedUrl' },
  ashby: { list: 'jobs', title: 'title', link: 'jobUrl', listedFlag: 'isListed' },
} satisfies Record<JobPlatform, Fields>;

export type FeedResult = { ok: true; postings: Posting[] } | { ok: false; message: string };

/** Reads a platform's JSON job list. `feedUrl` is the address that was requested. */
export function extractJsonFeed(body: string, feedUrl: string, platform: JobPlatform): FeedResult {
  const fields: Fields = FIELDS[platform];
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return { ok: false, message: `the ${platform} feed is not valid JSON` };
  }
  const jobs = fields.list === null ? data : isRecord(data) ? data[fields.list] : undefined;
  if (!Array.isArray(jobs)) return { ok: false, message: `the ${platform} feed has no job list` };

  const { listedFlag } = fields;
  const listed = jobs.filter(
    (job) => !(listedFlag !== undefined && isRecord(job) && job[listedFlag] === false),
  );
  const raw = listed.filter(isRecord).map((job) => ({
    title: asString(job[fields.title]),
    href: asString(job[fields.link]),
  }));
  const postings = toPostings(raw, feedUrl);
  if (listed.length > 0 && postings.length === 0) {
    return { ok: false, message: `no job in the ${platform} feed has a title and a link` };
  }
  return { ok: true, postings };
}
