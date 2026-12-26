import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  newWatchSchema,
  watchIdParamsSchema,
  watchPatchSchema,
  watchSchema,
  watchUrlSchema,
} from './watch.ts';

const health = {
  status: 'ok',
  consecutiveFailures: 0,
  lastCheckedAt: null,
  lastSucceededAt: null,
  lastChangedAt: null,
  lastPostingCount: null,
};

describe('watch-management', () => {
  it.each(['https://example.com/careers', 'http://example.com/jobs?team=eng#open'])(
    'AC-12: accepts the page URL %s',
    (url) => {
      expect(watchUrlSchema.parse(url)).toBe(url);
    },
  );

  it.each([
    ['another scheme', 'ftp://example.com/jobs'],
    ['a script URL', 'javascript:alert(1)'],
    ['a username', 'https://user@example.com/jobs'],
    ['a password', 'https://user:pw@example.com/jobs'],
    ['over 2048 characters', `https://example.com/${'a'.repeat(2048)}`],
    ['not a URL', 'example'],
    ['empty', ''],
  ])('AC-12: refuses a page URL with %s', (_case, url) => {
    expect(watchUrlSchema.safeParse(url).success).toBe(false);
  });

  it('AC-12: refuses more than 20 keywords in a list', () => {
    const include = Array.from({ length: 21 }, (_, i) => `word${i}`);
    const result = newWatchSchema.safeParse({ url: 'https://example.com', include, exclude: [] });
    expect(result.success).toBe(false);
  });

  it('AC-10: trims the URL and keywords', () => {
    expect(
      newWatchSchema.parse({
        url: ' https://example.com/careers ',
        include: [' engineer '],
        exclude: [],
      }),
    ).toEqual({ url: 'https://example.com/careers', include: ['engineer'], exclude: [] });
  });
  it('AC-17: the patch schema refuses a url', () => {
    expect(watchPatchSchema.safeParse({ url: 'https://example.com/other' }).success).toBe(false);
    expect(watchPatchSchema.safeParse({ paused: true, url: 'https://example.com' }).success).toBe(
      false,
    );
  });

  it('AC-17: the patch schema refuses unknown keys', () => {
    expect(watchPatchSchema.safeParse({ paused: true, userId: 'x' }).success).toBe(false);
  });

  it('AC-17: the patch schema refuses an empty patch', () => {
    expect(watchPatchSchema.safeParse({}).success).toBe(false);
  });

  it.each([
    [{ include: ['engineer'] }],
    [{ exclude: ['senior'] }],
    [{ paused: true }],
    [{ paused: false }],
    [{ include: [], exclude: [], paused: true }],
  ])('AC-15: the patch schema accepts %j', (patch) => {
    expect(watchPatchSchema.safeParse(patch).success).toBe(true);
  });

  it('AC-12: the patch schema trims keywords and refuses more than 20', () => {
    expect(watchPatchSchema.parse({ include: [' engineer '] })).toEqual({ include: ['engineer'] });
    const include = Array.from({ length: 21 }, (_, i) => `word${i}`);
    expect(watchPatchSchema.safeParse({ include }).success).toBe(false);
  });

  it('AC-15: the patch schema refuses a paused value that is not a boolean', () => {
    expect(watchPatchSchema.safeParse({ paused: 'true' }).success).toBe(false);
  });

  it('AC-14: the id params schema accepts a uuid and refuses anything else', () => {
    const id = '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    expect(watchIdParamsSchema.safeParse({ id }).success).toBe(true);
    expect(watchIdParamsSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
    expect(watchIdParamsSchema.safeParse({}).success).toBe(false);
  });

  it('AC-10: the watch schema accepts the response shape', () => {
    const watch = {
      id: '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      url: 'https://example.com/careers',
      include: ['engineer'],
      exclude: [],
      paused: false,
      createdAt: '2026-12-01T10:00:00.000Z',
      health,
    };
    expect(watchSchema.parse(watch)).toEqual(watch);
  });

  it('AC-10: the watch schema refuses a missing paused flag', () => {
    expect(
      watchSchema.safeParse({
        id: '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
        url: 'https://example.com/careers',
        include: [],
        exclude: [],
        createdAt: '2026-12-01T10:00:00.000Z',
        health,
      }).success,
    ).toBe(false);
  });
});

describe('watch-dashboard', () => {
  it('AC-1: the watch schema refuses an unknown health status', () => {
    const watch = {
      id: '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      url: 'https://example.com/careers',
      include: [],
      exclude: [],
      paused: false,
      createdAt: '2026-12-01T10:00:00.000Z',
      health,
    };
    expect(watchSchema.safeParse(watch).success).toBe(true);
    const broken = { ...watch, health: { ...health, status: 'broken' } };
    expect(watchSchema.safeParse(broken).success).toBe(false);
  });
});

describe('platform-feeds', () => {
  const MESSAGE = "This link is for one job. Paste the link to the company's job list.";
  const LEVER_JOB = 'https://jobs.lever.co/acme/1a2b3c4d-0001-4a5b-8c9d-000000000001';
  const parse = (url: string) => newWatchSchema.safeParse({ url, include: [], exclude: [] });
  const singleJobIssue = expect.objectContaining({
    path: ['url'],
    message: MESSAGE,
    params: { reason: 'single-job' },
  });

  it.each([
    ['Greenhouse', 'https://boards.greenhouse.io/acme/jobs/4001001'],
    ['Greenhouse gh_jid', 'https://job-boards.greenhouse.io/acme?gh_jid=4001001'],
    ['Lever', LEVER_JOB],
    ['Lever (EU)', 'https://jobs.eu.lever.co/acme/1a2b3c4d-0001-4a5b-8c9d-000000000001/apply'],
    ['Ashby', 'https://jobs.ashbyhq.com/acme/9f8e7d6c-0001-4b1a-9c2d-000000000001'],
  ])('AC-16: refuses a single-job %s link on url', (_platform, url) => {
    const result = parse(url);

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([singleJobIssue]);
  });

  it('AC-16: a company named jobs on Lever passes, and one of its jobs does not', () => {
    expect(parse('https://jobs.lever.co/jobs').success).toBe(true);
    expect(parse('https://jobs.lever.co/jobs/1a2b3c4d-0001').error?.issues).toEqual([
      singleJobIssue,
    ]);
  });

  it('AC-16: a schema extended from it, as `watch:add` does, refuses with the same message', () => {
    const extended = newWatchSchema.extend({ email: z.email() });

    const result = extended.safeParse({
      url: LEVER_JOB,
      include: [],
      exclude: [],
      email: 'someone@example.com',
    });

    expect(result.error?.issues).toEqual([singleJobIssue]);
  });

  it('AC-16: an invalid URL raises no single-job issue and does not throw', () => {
    // The refusal must be there, or the assertions below prove nothing.
    expect(parse(LEVER_JOB).error?.issues).toEqual([singleJobIssue]);
    for (const url of ['not a url', '', 'https://', 'jobs.lever.co/acme/1a2b3c4d']) {
      const result = parse(url);
      expect(result.success).toBe(false);
      expect(result.error?.issues).not.toContainEqual(singleJobIssue);
    }
  });
});
