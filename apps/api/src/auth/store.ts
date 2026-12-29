import { and, eq, isNull, schema, sql, type Db } from '@job-alerts/db';
import {
  MAX_LINKS_PER_EMAIL,
  MAX_LINKS_PER_IP,
  SIGN_IN_LIMIT_WINDOW_MS,
  type AuthStore,
} from './auth.ts';

const { session, signInToken, user } = schema;

export function createAuthStore(db: Db): AuthStore {
  return {
    async createSignInToken({ email, ...token }) {
      try {
        return await db.transaction(async (tx) => {
          const { requestIp, createdAt } = token;
          const since = new Date(createdAt.getTime() - SIGN_IN_LIMIT_WINDOW_MS).toISOString();
          const recent = sql`${signInToken.createdAt} > ${since}`;

          // Parallel requests must not pass a count together: one at a time per IP here, and
          // per user through the row lock below.
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${requestIp}))`);
          const fromIp = and(eq(signInToken.requestIp, requestIp), recent);
          if ((await tx.$count(signInToken, fromIp)) >= MAX_LINKS_PER_IP) return null;

          // The unique index is on lower(email), so another case of an email is the same user.
          await tx.insert(user).values({ email }).onConflictDoNothing();
          const [owner] = await tx
            .select({ id: user.id })
            .from(user)
            .where(sql`lower(${user.email}) = lower(${email})`)
            .for('no key update');
          const forUser = and(eq(signInToken.userId, owner!.id), recent);
          if ((await tx.$count(signInToken, forUser)) >= MAX_LINKS_PER_EMAIL) return null;

          const [row] = await tx
            .insert(signInToken)
            .values({ userId: owner!.id, ...token })
            .returning({ id: signInToken.id });
          return row!;
        });
      } catch {
        // No cause: Drizzle's message quotes the parameters (email and IP), and errors are logged.
        throw new Error('auth store: could not create a sign-in token');
      }
    },

    async findSignInToken(tokenHash) {
      try {
        const [row] = await db
          .select({ usedAt: signInToken.usedAt, expiresAt: signInToken.expiresAt })
          .from(signInToken)
          .where(eq(signInToken.tokenHash, tokenHash));
        return row ?? null;
      } catch {
        throw new Error('auth store: could not read a sign-in token');
      }
    },

    async startSession({ signInTokenHash, sessionTokenHash, now, expiresAt }) {
      try {
        return await db.transaction(async (tx) => {
          // The row lock makes a parallel post wait, then see usedAt set and update nothing.
          const [used] = await tx
            .update(signInToken)
            .set({ usedAt: now })
            .where(
              and(
                eq(signInToken.tokenHash, signInTokenHash),
                isNull(signInToken.usedAt),
                sql`${signInToken.expiresAt} > ${now.toISOString()}`,
              ),
            )
            .returning({ userId: signInToken.userId });
          if (!used) return false;
          await tx.insert(session).values({
            userId: used.userId,
            tokenHash: sessionTokenHash,
            createdAt: now,
            expiresAt,
          });
          return true;
        });
      } catch {
        throw new Error('auth store: could not start a session');
      }
    },

    async findSession(tokenHash) {
      try {
        const [row] = await db
          .select({ userId: session.userId, expiresAt: session.expiresAt })
          .from(session)
          .where(eq(session.tokenHash, tokenHash));
        return row ?? null;
      } catch {
        throw new Error('auth store: could not read a session');
      }
    },

    async endSession(tokenHash) {
      try {
        await db.delete(session).where(eq(session.tokenHash, tokenHash));
      } catch {
        throw new Error('auth store: could not end a session');
      }
    },

    async deleteUser(userId) {
      try {
        await db.delete(user).where(eq(user.id, userId));
      } catch {
        throw new Error('auth store: could not delete a user');
      }
    },
  };
}
