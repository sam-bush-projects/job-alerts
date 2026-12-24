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

export async function listWatches(): Promise<Watch[]> {
  const response = await fetch('/watches');
  if (!response.ok) throw new ApiError(response.status);
  return z.array(watchSchema).parse(await response.json());
}
