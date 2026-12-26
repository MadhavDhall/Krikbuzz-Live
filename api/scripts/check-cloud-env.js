import { createECDH } from 'node:crypto';
import { setVapidDetails } from 'web-push';

const { DATABASE_URL, POSTGRES_PASSWORD, JWT_SECRET, CORS_ORIGIN, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;

if (!POSTGRES_PASSWORD || POSTGRES_PASSWORD.length < 32) {
  throw new Error('Production PostgreSQL password must contain at least 32 characters');
}
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('Production JWT secret must contain at least 32 characters');
}

let database;
try {
  database = new URL(DATABASE_URL);
} catch {
  throw new Error('Production DATABASE_URL must be a valid PostgreSQL URL');
}
if (!['postgres:', 'postgresql:'].includes(database.protocol)
  || database.hostname !== 'postgres'
  || database.username !== 'krikbuzz'
  || database.pathname !== '/krikbuzz'
  || (database.port && database.port !== '5432')
  || decodeURIComponent(database.password) !== POSTGRES_PASSWORD) {
  throw new Error('Production DATABASE_URL must use the configured PostgreSQL service and password');
}

let origin;
try {
  origin = new URL(CORS_ORIGIN);
} catch {
  throw new Error('Production origin must be a valid HTTPS origin');
}
if (origin.protocol !== 'https:' || origin.origin !== CORS_ORIGIN) {
  throw new Error('Production origin must be an HTTPS origin without a path');
}

if (VAPID_PUBLIC_KEY || VAPID_PRIVATE_KEY) {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    throw new Error('Production push requires VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT');
  }
  try {
    setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const keyPair = createECDH('prime256v1');
    keyPair.setPrivateKey(Buffer.from(VAPID_PRIVATE_KEY, 'base64url'));
    if (!keyPair.getPublicKey().equals(Buffer.from(VAPID_PUBLIC_KEY, 'base64url'))) {
      throw new Error('VAPID keys do not match');
    }
  } catch {
    throw new Error('Production VAPID settings are invalid');
  }
}
