import { eq, schema, type DbExecutor } from '@job-alerts/db';

const { signInToken, user } = schema;

export interface SignInTokenStore {
  /** The row with its user's address, or null when the row (or its user) is gone. */
  loadSignInToken(
    id: string,
  ): Promise<{ id: string; email: string; expiresAt: Date; usedAt: Date | null } | null>;
  saveTokenHash(id: string, tokenHash: string): Promise<void>;
}

export function createSignInTokenStore(db: DbExecutor): SignInTokenStore {
  // Drizzle's message quotes the parameters, and failed jobs are logged, so drop the cause.
  const hideCause = () => {
    throw new Error('sign-in token store: query failed');
  };

  return {
    async loadSignInToken(id) {
      const { id: rowId, expiresAt, usedAt } = signInToken;
      const [row] = await db
        .select({ id: rowId, email: user.email, expiresAt, usedAt })
        .from(signInToken)
        .innerJoin(user, eq(user.id, signInToken.userId))
        .where(eq(signInToken.id, id))
        .catch(hideCause);
      return row ?? null;
    },

    async saveTokenHash(id, tokenHash) {
      const update = db.update(signInToken).set({ tokenHash });
      await update.where(eq(signInToken.id, id)).catch(hideCause);
    },
  };
}
