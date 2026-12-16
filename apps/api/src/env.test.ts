import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';

const valid = {
  DATABASE_URL: 'postgres://u:s3cretpw@localhost:5433/job_alerts',
  UNSUBSCRIBE_SECRET: 'test-unsubscribe-secret-of-32-characters',
};

describe('watch-management', () => {
  it('api env: defaults to 127.0.0.1:3001', () => {
    expect(parseEnv(valid)).toMatchObject({ API_HOST: '127.0.0.1', API_PORT: 3001 });
  });

  it('api env: names each bad variable and never its value', () => {
    let message = '';
    try {
      parseEnv({
        DATABASE_URL: valid.DATABASE_URL.replace('postgres', 'http'),
        UNSUBSCRIBE_SECRET: 'short',
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).toContain('UNSUBSCRIBE_SECRET');
    expect(message).not.toContain('s3cretpw');
    expect(message).not.toContain('short');
  });
});
