import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

// The `unsupported` status migration (docs/specs/unsupported-sites.md), applied to a scratch
// database that already holds watches. The journal is cut to a number of entries, so the test
// sees the database just before and just after this migration, whatever is added later.

const MIGRATIONS = join(import.meta.dirname, '../migrations');
const BEFORE = 4;
const AFTER = 5;

function withDatabase(url: string, name: string): string {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

describe('unsupported-sites', () => {
  const testUrl = inject('databaseUrl');
  const scratchName = `scratch_${Math.random().toString(36).slice(2, 10)}`;
  const admin = new pg.Client({ connectionString: testUrl });
  const client = new pg.Client({ connectionString: withDatabase(testUrl, scratchName) });
  let folder: string;

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`create database ${scratchName}`);
    await client.connect();
    folder = await mkdtemp(join(tmpdir(), 'watch-status-migrations-'));
    await cp(MIGRATIONS, folder, { recursive: true });
  });

  afterAll(async () => {
    await client.end();
    await admin.query(`drop database if exists ${scratchName} with (force)`);
    await admin.end();
    if (folder) await rm(folder, { recursive: true, force: true });
  });

  /** Applies the first `count` migrations of the journal that aren't applied yet. */
  const migrateTo = async (count: number) => {
    const journal = JSON.parse(await readFile(join(MIGRATIONS, 'meta/_journal.json'), 'utf8')) as {
      entries: unknown[];
    };
    await writeFile(
      join(folder, 'meta/_journal.json'),
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, count) }),
    );
    await migrate(drizzle(client), { migrationsFolder: folder });
  };

  it('AC-1: the migration leaves 3 existing watches unchanged, allows status unsupported and refuses other', async () => {
    await migrateTo(BEFORE);
    const userId = (
      await client.query<{ id: string }>(
        `insert into "user" (email) values ('watch-status@example.com') returning id`,
      )
    ).rows[0]!.id;
    const addWatch = (status: string, failures: number, lastError: string | null) =>
      client.query(
        `insert into watch (user_id, url, include_keywords, status, consecutive_failures,
                            last_error, baselined_at, last_checked_at, last_posting_count)
         values ($1, 'https://example.com/careers', '{engineer}', $2, $3, $4,
                 '2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z', 3)`,
        [userId, status, failures, lastError],
      );
    await addWatch('ok', 0, null);
    await addWatch('failing', 3, 'connect ECONNREFUSED');
    await addWatch('empty', 0, null);
    const rows = async () => (await client.query('select * from watch order by id')).rows;
    const before = await rows();
    expect(before).toHaveLength(3);

    await migrateTo(AFTER);

    expect(await rows()).toEqual(before);
    await expect(addWatch('unsupported', 0, null)).resolves.toMatchObject({ rowCount: 1 });
    await expect(addWatch('other', 0, null)).rejects.toMatchObject({ code: '23514' });
  });
});
