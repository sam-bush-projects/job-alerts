import { randomUUID } from 'node:crypto';
import { createDb, schema, sql } from '@job-alerts/db';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { addWatch } from './add-watch.ts';

// `pnpm watch:add` against real Postgres (docs/specs/watch-management.md). It opens its own
// connection, so rows are committed: each test uses a unique email and deletes its users.

describe('watch-management', () => {
  const databaseUrl = inject('databaseUrl');
  const { db, close } = createDb(databaseUrl);
  const emails: string[] = [];
  afterAll(async () => {
    for (const email of emails) {
      await db.delete(schema.user).where(sql`lower(${schema.user.email}) = ${email}`);
    }
    await close();
  });

  const newEmail = () => {
    const email = `add-watch-${randomUUID()}@example.com`;
    emails.push(email);
    return email;
  };
  const usersOf = (email: string) =>
    db
      .select()
      .from(schema.user)
      .where(sql`lower(${schema.user.email}) = ${email.toLowerCase()}`);
  const watchesOf = (userId: string) =>
    db
      .select()
      .from(schema.watch)
      .where(sql`${schema.watch.userId} = ${userId}`);

  it('AC-7: creates the user and the watch, and reuses the user for another case of the email', async () => {
    const email = newEmail();

    const first = await addWatch({
      databaseUrl,
      input: {
        email,
        url: 'https://example.com/careers',
        include: ['engineer'],
        exclude: ['intern'],
      },
    });

    const [user, ...others] = await usersOf(email);
    expect(others).toEqual([]);
    const [watch, ...moreWatches] = await watchesOf(user!.id);
    expect(moreWatches).toEqual([]);
    expect(watch).toMatchObject({
      id: first.watchId,
      url: 'https://example.com/careers',
      includeKeywords: ['engineer'],
      excludeKeywords: ['intern'],
      pausedAt: null,
      baselinedAt: null,
      lastCheckedAt: null,
    });

    await addWatch({
      databaseUrl,
      input: {
        email: email.toUpperCase(),
        url: 'https://example.org/jobs',
        include: [],
        exclude: [],
      },
    });

    expect(await usersOf(email)).toHaveLength(1);
    expect(await watchesOf(user!.id)).toHaveLength(2);
  });

  it.each([
    ['email', { email: 'not-an-email' }],
    ['url', { url: 'ftp://example.com/jobs' }],
    ['include', { include: ['a'.repeat(51)] }],
  ])('AC-8: an invalid %s is named and nothing is inserted', async (field, override) => {
    const email = newEmail();

    await expect(
      addWatch({
        databaseUrl,
        input: { email, url: 'https://example.com/careers', include: [], exclude: [], ...override },
      }),
    ).rejects.toThrow(field);

    expect(await usersOf(email)).toHaveLength(0);
  });
});
