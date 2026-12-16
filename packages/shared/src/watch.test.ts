import { describe, expect, it } from 'vitest';
import { newWatchSchema, watchUrlSchema } from './watch.ts';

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
});
