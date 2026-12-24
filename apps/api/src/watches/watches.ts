import type { NewWatch, Watch, WatchPatch } from '@job-alerts/shared';
import type { FastifyRequest } from 'fastify';

export const MAX_WATCHES_PER_USER = 20;

/** The flood limit per client IP, counted across all the watch routes. */
export const MAX_WATCH_REQUESTS_PER_MINUTE = 120;

/** The signed-in user's id for a request, or null when there is none. */
export type Authenticate = (request: FastifyRequest) => Promise<string | null>;

export type WatchStore = {
  list(userId: string): Promise<Watch[]>;
  /** 'limit' when the user already has MAX_WATCHES_PER_USER watches. */
  create(userId: string, input: NewWatch): Promise<Watch | 'limit'>;
  /** Null when the user has no such watch. */
  update(userId: string, id: string, patch: WatchPatch, now: Date): Promise<Watch | null>;
  /** False when the user has no such watch. */
  remove(userId: string, id: string): Promise<boolean>;
};

type WatchRow = {
  id: string;
  url: string;
  includeKeywords: string[];
  excludeKeywords: string[];
  pausedAt: Date | null;
  createdAt: Date;
  status: Watch['health']['status'];
  consecutiveFailures: number;
  lastCheckedAt: Date | null;
  lastSucceededAt: Date | null;
  lastChangedAt: Date | null;
  lastPostingCount: number | null;
};

export function toWatch(row: WatchRow): Watch {
  return {
    id: row.id,
    url: row.url,
    include: row.includeKeywords,
    exclude: row.excludeKeywords,
    paused: row.pausedAt !== null,
    createdAt: row.createdAt.toISOString(),
    // Field by field: spreading the row would leak lastError.
    health: {
      status: row.status,
      consecutiveFailures: row.consecutiveFailures,
      lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
      lastSucceededAt: row.lastSucceededAt?.toISOString() ?? null,
      lastChangedAt: row.lastChangedAt?.toISOString() ?? null,
      lastPostingCount: row.lastPostingCount,
    },
  };
}
