import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const password = 'a'.repeat(64);
const valid = {
  DATABASE_URL: `postgresql://krikbuzz:${password}@postgres:5432/krikbuzz`,
  POSTGRES_PASSWORD: password,
  JWT_SECRET: 'b'.repeat(64),
  CORS_ORIGIN: 'https://example.test',
};

function check(overrides = {}) {
  return spawnSync(process.execPath, ['scripts/check-cloud-env.js'], {
    env: { ...process.env, ...valid, ...overrides },
    encoding: 'utf8',
  });
}

describe('cloud environment preflight', () => {
  it('accepts a matching database and HTTPS origin', () => {
    expect(check().status).toBe(0);
  });

  it.each([
    { POSTGRES_PASSWORD: 'short' },
    { DATABASE_URL: 'postgresql://krikbuzz:different@postgres:5432/krikbuzz' },
    { JWT_SECRET: 'short' },
    { CORS_ORIGIN: 'http://example.test' },
    { CORS_ORIGIN: 'https://example.test/path' },
  ])('rejects unsafe or inconsistent settings', (overrides) => {
    expect(check(overrides).status).not.toBe(0);
  });
});
