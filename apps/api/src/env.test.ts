import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';

const VALID = {
  DATABASE_URL: 'postgres://user:pw@localhost:5432/db',
  UNSUBSCRIBE_SECRET: 'test-unsubscribe-secret-0123456789abcdef',
};

function errorMessage(source: Record<string, string | undefined>): string {
  try {
    parseEnv(source);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('parseEnv did not throw');
}

describe('api env', () => {
  it('returns typed env with defaults for LOG_LEVEL, PORT and HOST', () => {
    expect(parseEnv(VALID)).toEqual({ ...VALID, LOG_LEVEL: 'info', PORT: 3001, HOST: '127.0.0.1' });
  });

  it('coerces PORT', () => {
    expect(parseEnv({ ...VALID, PORT: '4100' }).PORT).toBe(4100);
  });

  it('names a short UNSUBSCRIBE_SECRET without printing it', () => {
    const message = errorMessage({ ...VALID, UNSUBSCRIBE_SECRET: 'SHORTSECRET' });
    expect(message).toContain('UNSUBSCRIBE_SECRET');
    expect(message).not.toContain('SHORTSECRET');
  });

  it('names an invalid DATABASE_URL without printing it', () => {
    const message = errorMessage({ ...VALID, DATABASE_URL: 'http://u:SECRETPW@SECRETDB/db' });
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('SECRETPW');
    expect(message).not.toContain('SECRETDB');
  });

  it('names an invalid PORT', () => {
    expect(errorMessage({ ...VALID, PORT: '70000' })).toContain('PORT');
  });
});
