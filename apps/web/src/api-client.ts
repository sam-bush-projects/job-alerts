import { watchSchema, type Watch } from '@job-alerts/shared';
import { z } from 'zod';

/** The API answered with an error status. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`The API answered ${status}`);
    this.status = status;
  }
}

export const isSignedOut = (error: Error | null) =>
  error instanceof ApiError && error.status === 401;

export async function listWatches(): Promise<Watch[]> {
  const response = await fetch('/watches');
  if (!response.ok) throw new ApiError(response.status);
  return z.array(watchSchema).parse(await response.json());
}

async function post(path: string, body?: unknown): Promise<void> {
  const response = await fetch(path, {
    method: 'POST',
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) throw new ApiError(response.status);
}

export const requestSignInLink = (email: string) => post('/auth/sign-in', { email });

export const signOut = () => post('/auth/sign-out');
