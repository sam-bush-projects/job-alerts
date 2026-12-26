import type { JobPlatform, Posting } from '@job-alerts/shared';
import { asString, isRecord, toPostings } from './normalise.ts';

/**
 * Where each platform's feed keeps its jobs (`null`: the feed is the list itself), and each
 * job's title and public link.
 */
const FIELDS = {
  greenhouse: { list: 'jobs', title: 'title', link: 'absolute_url' },
  lever: { list: null, title: 'text', link: 'hostedUrl' },
} satisfies Record<JobPlatform, { list: string | null; title: string; link: string }>;

export type FeedResult = { ok: true; postings: Posting[] } | { ok: false; message: string };

/** Reads a platform's JSON job list. `feedUrl` is the address that was requested. */
export function extractJsonFeed(body: string, feedUrl: string, platform: JobPlatform): FeedResult {
  const fields = FIELDS[platform];
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return { ok: false, message: `the ${platform} feed is not valid JSON` };
  }
  const jobs = fields.list === null ? data : isRecord(data) ? data[fields.list] : undefined;
  if (!Array.isArray(jobs)) return { ok: false, message: `the ${platform} feed has no job list` };

  const raw = jobs.filter(isRecord).map((job) => ({
    title: asString(job[fields.title]),
    href: asString(job[fields.link]),
  }));
  const postings = toPostings(raw, feedUrl);
  if (jobs.length > 0 && postings.length === 0) {
    return { ok: false, message: `no job in the ${platform} feed has a title and a link` };
  }
  return { ok: true, postings };
}
