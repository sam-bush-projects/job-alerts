import { watchSchema, type NewWatch, type Watch, type WatchPatch } from '@job-alerts/shared';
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

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const response = await fetch(path, {
    method,
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) throw new ApiError(response.status);
  return response;
}

export const addWatch = async (watch: NewWatch) =>
  watchSchema.parse(await (await send('POST', '/watches', watch)).json());

export const changeWatch = async (id: string, patch: WatchPatch) =>
  watchSchema.parse(await (await send('PATCH', `/watches/${id}`, patch)).json());

export const deleteWatch = (id: string) => send('DELETE', `/watches/${id}`);

export const requestSignInLink = (email: string) => send('POST', '/auth/sign-in', { email });

export const signOut = () => send('POST', '/auth/sign-out');

export const deleteAccount = () => send('DELETE', '/auth/account');
