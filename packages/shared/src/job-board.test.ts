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
});
