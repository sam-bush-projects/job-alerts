// pnpm watch:add <email> <url> [--include a,b] [--exclude c,d]
// Creates a watch in the local database. A running worker (`pnpm dev`) checks it within a minute.
import { addWatch, parseAddWatchArgs } from '../watches/add-watch.ts';

const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl) {
  console.error('DATABASE_URL is required (copy .env.example to .env).');
  process.exit(1);
}

try {
  const { watchId } = await addWatch({
    databaseUrl,
    input: parseAddWatchArgs(process.argv.slice(2)),
  });
  console.log(`Watch ${watchId} added.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
