import { parseArgs } from 'node:util';
import { assertLocalDatabaseUrl, createDb, schema, sql } from '@job-alerts/db';
import { newWatchSchema } from '@job-alerts/shared';
import { z } from 'zod';

// `pnpm watch:add` (docs/specs/watch-management.md): creates a watch in the local database, until
// the API and web app can.

const USAGE = 'Usage: pnpm watch:add <email> <url> [--include a,b] [--exclude c,d]';

const inputSchema = newWatchSchema.extend({ email: z.string().trim().pipe(z.email()) });

export type AddWatchInput = z.input<typeof inputSchema>;

/** Command-line arguments to `addWatch` input. Values are validated by `addWatch`. */
export function parseAddWatchArgs(args: string[]): AddWatchInput {
  const list = (value: string | undefined) =>
    (value ?? '')
      .split(',')
      .map((keyword) => keyword.trim())
      .filter((keyword) => keyword !== '');
  let parsed;
  try {
    parsed = parseArgs({
      args: args.filter((arg) => arg !== '--'),
      options: { include: { type: 'string' }, exclude: { type: 'string' } },
      allowPositionals: true,
    });
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`, {
      cause: error,
    });
  }
  const [email, url, ...extra] = parsed.positionals;
  if (!email || !url || extra.length > 0) throw new Error(USAGE);
  return {
    email,
    url,
    include: list(parsed.values.include),
    exclude: list(parsed.values.exclude),
  };
}

/** Creates the watch, and its user if the email is new. Local databases only. */
export async function addWatch({
  databaseUrl,
  input,
}: {
  databaseUrl: string;
  input: AddWatchInput;
}): Promise<{ watchId: string }> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid watch. ${problems.join('; ')}`);
  }
  const { email, url, include, exclude } = parsed.data;
  assertLocalDatabaseUrl(databaseUrl);

  const { db, close } = createDb(databaseUrl);
  try {
    return await db.transaction(async (tx) => {
      // The unique index is on lower(email), so another case of the same email is the same user.
      await tx.insert(schema.user).values({ email }).onConflictDoNothing();
      const [owner] = await tx
        .select({ id: schema.user.id })
        .from(schema.user)
        .where(sql`lower(${schema.user.email}) = lower(${email})`);
      const [created] = await tx
        .insert(schema.watch)
        .values({ userId: owner!.id, url, includeKeywords: include, excludeKeywords: exclude })
        .returning({ id: schema.watch.id });
      return { watchId: created!.id };
    });
  } finally {
    await close();
  }
}
