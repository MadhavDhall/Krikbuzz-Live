import { spawnSync } from 'node:child_process';
import { generateVAPIDKeys } from 'web-push';
import { describe, expect, it } from 'vitest';

const password = 'a'.repeat(64);
const valid = {
  DATABASE_URL: `postgresql://krikbuzz:${password}@postgres:5432/krikbuzz`,
  POSTGRES_PASSWORD: password,
  JWT_SECRET: 'b'.repeat(64),
  CORS_ORIGIN: 'https://example.test',
  VAPID_PUBLIC_KEY: '',
  VAPID_PRIVATE_KEY: '',
  VAPID_SUBJECT: '',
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

  it('accepts a complete VAPID configuration', () => {
    const keys = generateVAPIDKeys();
    expect(check({
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_KEY: keys.privateKey,
      VAPID_SUBJECT: 'mailto:admin@example.test',
    }).status).toBe(0);
  });

  it('rejects mismatched VAPID keys and a missing subject', () => {
    const first = generateVAPIDKeys();
    const second = generateVAPIDKeys();
    expect(check({
      VAPID_PUBLIC_KEY: first.publicKey,
      VAPID_PRIVATE_KEY: second.privateKey,
      VAPID_SUBJECT: 'mailto:admin@example.test',
    }).status).not.toBe(0);
    expect(check({
      VAPID_PUBLIC_KEY: first.publicKey,
      VAPID_PRIVATE_KEY: first.privateKey,
    }).status).not.toBe(0);
  });

  it.each([
    { POSTGRES_PASSWORD: 'short' },
    { DATABASE_URL: 'postgresql://krikbuzz:different@postgres:5432/krikbuzz' },
    { JWT_SECRET: 'short' },
    { CORS_ORIGIN: 'http://example.test' },
    { CORS_ORIGIN: 'https://example.test/path' },
    { VAPID_PUBLIC_KEY: 'incomplete' },
    { VAPID_PRIVATE_KEY: 'incomplete' },
    { VAPID_PUBLIC_KEY: 'invalid', VAPID_PRIVATE_KEY: 'invalid', VAPID_SUBJECT: 'mailto:admin@example.test' },
  ])('rejects unsafe or inconsistent settings', (overrides) => {
    expect(check(overrides).status).not.toBe(0);
  });
});
