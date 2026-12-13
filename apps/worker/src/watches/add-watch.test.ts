import type * as DbModule from '@job-alerts/db';
import { describe, expect, it, vi } from 'vitest';

const createDb = vi.hoisted(() => vi.fn());

vi.mock('@job-alerts/db', async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  createDb,
}));

const { addWatch, parseAddWatchArgs } = await import('./add-watch.ts');

describe('watch-management', () => {
  it('AC-9: refuses a non-local database before opening a connection', async () => {
    const error = await addWatch({
      databaseUrl: 'postgres://u:s3cretpw@db.example.com/x',
      input: {
        email: 'me@example.com',
        url: 'https://example.com/careers',
        include: [],
        exclude: [],
      },
    }).then(
      () => undefined,
      (e: unknown) => e as Error,
    );

    expect(error?.message).toContain('Refusing to use a non-local database host: db.example.com');
    expect(error?.message).not.toContain('s3cretpw');
    expect(createDb).not.toHaveBeenCalled();
  });

  it('AC-7: reads the email, the URL and comma-separated keywords from the command line', () => {
    expect(
      parseAddWatchArgs([
        '--',
        'me@example.com',
        'https://example.com/careers',
        '--include',
        'engineer, data scientist,',
        '--exclude',
        'intern',
      ]),
    ).toEqual({
      email: 'me@example.com',
      url: 'https://example.com/careers',
      include: ['engineer', 'data scientist'],
      exclude: ['intern'],
    });
  });

  it.each([
    [[]],
    [['me@example.com']],
    [['me@example.com', 'https://example.com', 'extra']],
    [['me@example.com', 'https://example.com', '--inclde', 'a']],
  ])('AC-8: refuses the arguments %j with the usage', (args) => {
    expect(() => parseAddWatchArgs(args)).toThrow('Usage: pnpm watch:add');
  });
});
