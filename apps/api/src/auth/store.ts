import { schema, sql, type Db } from '@job-alerts/db';
import type { AuthStore } from './auth.ts';

export function createAuthStore(db: Db): AuthStore {
  return {
    async createSignInToken({ email, ...token }) {
      try {
        return await db.transaction(async (tx) => {
          // The unique index is on lower(email), so another case of an email is the same user.
          await tx.insert(schema.user).values({ email }).onConflictDoNothing();
          const [owner] = await tx
            .select({ id: schema.user.id })
            .from(schema.user)
            .where(sql`lower(${schema.user.email}) = lower(${email})`);
          const [row] = await tx
            .insert(schema.signInToken)
            .values({ userId: owner!.id, ...token })
            .returning({ id: schema.signInToken.id });
          return row!;
        });
      } catch {
        // No cause: Drizzle's message quotes the parameters (email and IP), and errors are logged.
        throw new Error('auth store: could not create a sign-in token');
      }
    },
  };
}
