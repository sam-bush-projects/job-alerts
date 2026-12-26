import { describe, expect, it } from 'vitest';
import { findJobBoard, jobFeedPlatform } from './job-board.ts';

const FEED = 'https://boards-api.greenhouse.io/v1/boards/acme/jobs';

describe('platform-feeds', () => {
  it.each([
    'https://boards.greenhouse.io/acme',
    'https://boards.greenhouse.io/acme/',
    'https://job-boards.greenhouse.io/acme',
    'https://job-boards.greenhouse.io/acme/',
    'https://boards.greenhouse.io/embed/job_board?for=acme',
    'https://boards.greenhouse.io/embed/job_board/?for=acme',
    'http://boards.greenhouse.io/acme',
  ])('AC-1: %s is a Greenhouse job list', (url) => {
    expect(findJobBoard(url)).toMatchObject({ platform: 'greenhouse', feedUrl: FEED });
    expect(jobFeedPlatform(FEED)).toBe('greenhouse');
  });

  it.each([
    'https://www.example.org/careers',
    'https://boards.greenhouse.io.example.org/acme',
    'https://boards.greenhouse.io/',
    'https://boards.greenhouse.io/%E0%A4%A',
    'not a url',
    'https://boards.greenhouse.io/embed',
    'https://boards.greenhouse.io/embed/job_board',
    'https://boards.greenhouse.io/embed/job_board?for=',
    'https://boards.greenhouse.io/embed/job_board?for=..',
  ])('AC-1: %s is not a job board', (url) => {
    expect(findJobBoard(url)).toBeNull();
  });

  it.each([
    'https://boards.greenhouse.io/acme/jobs/4001001',
    'https://boards.greenhouse.io/acme?gh_jid=4001001',
  ])('AC-1: %s, a single job, has no feed address', (url) => {
    expect(findJobBoard(url)?.feedUrl).toBeUndefined();
  });

  const LEVER_LIST = 'https://jobs.lever.co/acme';
  const LEVER_FEED = 'https://api.lever.co/v0/postings/acme?mode=json';
  const LEVER_EU_FEED = 'https://api.eu.lever.co/v0/postings/acme?mode=json';

  it.each([
    [LEVER_LIST, LEVER_FEED],
    ['https://jobs.lever.co/acme/', LEVER_FEED],
    ['http://jobs.lever.co/acme', LEVER_FEED],
    ['https://jobs.eu.lever.co/acme', LEVER_EU_FEED],
    ['https://jobs.eu.lever.co/acme/', LEVER_EU_FEED],
    // Only Greenhouse has an /embed path: on Lever it is a company's name.
    ['https://jobs.lever.co/embed', 'https://api.lever.co/v0/postings/embed?mode=json'],
  ])('AC-9: %s is a Lever job list with its feed on its own host', (url, feedUrl) => {
    expect(findJobBoard(url)).toMatchObject({ platform: 'lever', feedUrl });
    expect(jobFeedPlatform(feedUrl)).toBe('lever');
  });

  it.each([
    'https://jobs.lever.co/',
    'https://jobs.eu.lever.co/',
    'https://jobs.lever.co.example.org/acme',
    'https://jobs.lever.co/%E0%A4%A',
    'https://jobs.lever.co/.',
    'https://jobs.lever.co/..',
    'https://jobs.eu.lever.co/%2E%2E',
  ])('AC-9: %s is not a job board, unlike a company link', (url) => {
    expect(findJobBoard(LEVER_LIST)?.platform).toBe('lever');
    expect(findJobBoard(url)).toBeNull();
  });

  it.each([
    'https://jobs.lever.co/acme/1a2b3c4d-0001-4a5b-8c9d-000000000001',
    'https://jobs.lever.co/acme/1a2b3c4d-0001-4a5b-8c9d-000000000001/apply',
    'https://jobs.eu.lever.co/acme/1a2b3c4d-0001-4a5b-8c9d-000000000001',
  ])('AC-9: %s, a single job, has no feed address, unlike the job list', (url) => {
    expect(findJobBoard(LEVER_LIST)?.feedUrl).toBe(LEVER_FEED);
    expect(findJobBoard(url)?.feedUrl).toBeUndefined();
  });

  const ASHBY_LIST = 'https://jobs.ashbyhq.com/acme';
  const ASHBY_FEED = 'https://api.ashbyhq.com/posting-api/job-board/acme';
  const ASHBY_SPACED_FEED = 'https://api.ashbyhq.com/posting-api/job-board/Acme%20Labs';

  it.each([
    [ASHBY_LIST, ASHBY_FEED],
    ['https://jobs.ashbyhq.com/acme/', ASHBY_FEED],
    ['http://jobs.ashbyhq.com/acme', ASHBY_FEED],
    // Encoded exactly once: not `Acme%2520Labs`, and not a bare space.
    ['https://jobs.ashbyhq.com/Acme%20Labs', ASHBY_SPACED_FEED],
  ])('AC-12: %s is an Ashby job list', (url, feedUrl) => {
    expect(findJobBoard(url)).toMatchObject({ platform: 'ashby', feedUrl });
    expect(jobFeedPlatform(feedUrl)).toBe('ashby');
  });

  it.each([
    'https://jobs.ashbyhq.com/',
    'https://jobs.ashbyhq.com.example.org/acme',
    'https://jobs.ashbyhq.com/%E0%A4%A',
    'https://jobs.ashbyhq.com/.',
    'https://jobs.ashbyhq.com/..',
    'https://jobs.ashbyhq.com/%2E%2E',
  ])('AC-12: %s is not a job board, unlike a company link', (url) => {
    expect(findJobBoard(ASHBY_LIST)?.platform).toBe('ashby');
    expect(findJobBoard(url)).toBeNull();
  });

  it.each([
    'https://jobs.ashbyhq.com/acme/9f8e7d6c-0001-4b1a-9c2d-000000000001',
    'https://jobs.ashbyhq.com/acme/9f8e7d6c-0001-4b1a-9c2d-000000000001/application',
  ])('AC-12: %s, a single job, has no feed address, unlike the job list', (url) => {
    expect(findJobBoard(ASHBY_LIST)?.feedUrl).toBe(ASHBY_FEED);
    expect(findJobBoard(url)?.feedUrl).toBeUndefined();
  });

  const SINGLE_JOB = 'https://boards.greenhouse.io/acme/jobs/4001001';
  const LEVER_JOB = '1a2b3c4d-0001-4a5b-8c9d-000000000001';
  const ASHBY_JOB = '9f8e7d6c-0001-4b1a-9c2d-000000000001';

  it.each([
    ['greenhouse', SINGLE_JOB],
    ['greenhouse', 'https://job-boards.greenhouse.io/acme/jobs/4001001'],
    ['greenhouse', 'https://boards.greenhouse.io/acme/jobs/4001001/'],
    ['greenhouse', 'https://boards.greenhouse.io/acme?gh_jid=4001001'],
    ['greenhouse', 'https://boards.greenhouse.io/embed/job_board?for=acme&gh_jid=4001001'],
    ['greenhouse', 'http://boards.greenhouse.io/jobs/jobs/4001001'],
    ['lever', `https://jobs.lever.co/acme/${LEVER_JOB}`],
    ['lever', `https://jobs.lever.co/acme/${LEVER_JOB}/apply`],
    ['lever', `https://jobs.eu.lever.co/acme/${LEVER_JOB}`],
    ['lever', `https://jobs.lever.co/jobs/${LEVER_JOB}`],
    ['ashby', `https://jobs.ashbyhq.com/acme/${ASHBY_JOB}`],
    ['ashby', `https://jobs.ashbyhq.com/acme/${ASHBY_JOB}/application`],
  ])('AC-16: a %s link to one job, %s, is a single job with no feed address', (platform, url) => {
    const board = findJobBoard(url);

    expect(board).toMatchObject({ platform, singleJob: true });
    expect(board?.feedUrl).toBeUndefined();
  });

  it.each([
    ['https://boards.greenhouse.io/acme', FEED],
    ['https://boards.greenhouse.io/embed/job_board?for=acme', FEED],
    ['https://jobs.lever.co/acme', LEVER_FEED],
    ['https://jobs.eu.lever.co/acme/', LEVER_EU_FEED],
    ['https://jobs.ashbyhq.com/acme', ASHBY_FEED],
    // A company may be called `jobs`.
    ['https://boards.greenhouse.io/jobs', 'https://boards-api.greenhouse.io/v1/boards/jobs/jobs'],
    ['https://jobs.lever.co/jobs', 'https://api.lever.co/v0/postings/jobs?mode=json'],
  ])('AC-16: %s is a list, not a single job', (url, feedUrl) => {
    expect(findJobBoard(url)).toMatchObject({ feedUrl, singleJob: false, filtered: false });
  });

  it.each([
    'https://boards.greenhouse.io/embed/job_app?for=acme&token=4001001',
    'https://boards.greenhouse.io/embed/jobs/4001001',
    'https://boards.greenhouse.io/%E0%A4%A/jobs/4001001',
    `https://jobs.lever.co/%E0%A4%A/${LEVER_JOB}`,
    `https://jobs.ashbyhq.com/%E0%A4%A/${ASHBY_JOB}`,
  ])('AC-16: %s is still not a job board, unlike a single-job link', (url) => {
    expect(findJobBoard(SINGLE_JOB)?.singleJob).toBe(true);
    expect(findJobBoard(url)).toBeNull();
  });

  it.each([
    ['https://jobs.lever.co/acme?team=Engineering', LEVER_FEED],
    ['https://jobs.eu.lever.co/acme?location=Berlin', LEVER_EU_FEED],
    ['https://boards.greenhouse.io/acme?offices%5B%5D=1', FEED],
    ['https://boards.greenhouse.io/embed/job_board?for=acme&departments%5B%5D=1', FEED],
    ['https://jobs.ashbyhq.com/acme?departmentId=1', ASHBY_FEED],
    ['https://jobs.lever.co/acme?utm_source=x&team=Engineering', LEVER_FEED],
  ])('AC-19: %s is a filtered job list that keeps its feed address', (url, feedUrl) => {
    expect(findJobBoard(url)).toMatchObject({ feedUrl, singleJob: false, filtered: true });
  });

  it.each([
    'utm_source=x',
    'utm_medium=email&utm_campaign=y',
    'gh_src=abc',
    'lever-source=LinkedIn',
    'lever-origin=applied',
    'source=newsletter',
    'ref=friend',
  ])('AC-19: the query %s does not make a job list filtered', (query) => {
    for (const [list, feedUrl] of [
      ['https://boards.greenhouse.io/acme', FEED],
      [LEVER_LIST, LEVER_FEED],
      [ASHBY_LIST, ASHBY_FEED],
    ]) {
      expect(findJobBoard(`${list}?${query}`)).toMatchObject({ feedUrl, filtered: false });
    }
  });
});
