import 'dotenv/config';
import { resolve } from 'node:path';

const requiredVariables = ['PORT', 'DATABASE_URL', 'REDIS_URL', 'JWT_SECRET'];
const missingVariables = requiredVariables.filter((name) => !process.env[name]);

if (missingVariables.length > 0) {
  throw new Error(`Missing required environment variables: ${missingVariables.join(', ')}`);
}

/** @returns {{ PORT: number, DATABASE_URL: string, REDIS_URL: string, JWT_SECRET: string, CORS_ORIGIN: string, NODE_ENV: string, SIMULATOR_INTERVAL_MS: number, RUN_SIMULATOR: boolean, REPLAY_DIR: string, REPLAY_INPUT_PATH: string, REPLAY_WORKER_ENABLED: boolean, REPLAY_ALLOW_LIVE_GROQ: boolean, REPLAY_WORKER_INTERVAL_MS: number, GEMINI_API_KEY: string|null, GROQ_API_KEY: string|null, GROQ_API_KEY_2: string|null, GROQ_API_KEY_3: string|null, GROQ_DAILY_REQUEST_LIMIT: number, GROQ_MODERATION_MODEL: string, GROQ_COMMENTARY_MODEL: string, GROQ_ANSWER_MODEL: string, VAPID_PUBLIC_KEY: string|null, VAPID_PRIVATE_KEY: string|null, VAPID_SUBJECT: string }} */
export function getConfig() {
  const simulatorIntervalMs = Number(process.env.SIMULATOR_INTERVAL_MS ?? 3000);
  if (!Number.isInteger(simulatorIntervalMs) || simulatorIntervalMs < 250 || simulatorIntervalMs > 3000) {
    throw new Error('SIMULATOR_INTERVAL_MS must be an integer between 250 and 3000');
  }
  const runSimulator = process.env.RUN_SIMULATOR ?? 'false';
  if (!['true', 'false'].includes(runSimulator)) {
    throw new Error('RUN_SIMULATOR must be either true or false');
  }
  const groqDailyRequestLimit = Number(process.env.GROQ_DAILY_REQUEST_LIMIT ?? 90);
  if (!Number.isInteger(groqDailyRequestLimit) || groqDailyRequestLimit < 1) {
    throw new Error('GROQ_DAILY_REQUEST_LIMIT must be a positive integer');
  }
  const replayWorkerIntervalMs = Number(process.env.REPLAY_WORKER_INTERVAL_MS ?? 60_000);
  if (!Number.isInteger(replayWorkerIntervalMs) || replayWorkerIntervalMs < 10_000 || replayWorkerIntervalMs > 3_600_000) {
    throw new Error('REPLAY_WORKER_INTERVAL_MS must be an integer between 10000 and 3600000');
  }
  for (const [name, value] of [
    ['REPLAY_WORKER_ENABLED', process.env.REPLAY_WORKER_ENABLED ?? 'false'],
    ['REPLAY_ALLOW_LIVE_GROQ', process.env.REPLAY_ALLOW_LIVE_GROQ ?? 'false'],
  ]) {
    if (!['true', 'false'].includes(value)) throw new Error(`${name} must be either true or false`);
  }

  return {
    PORT: Number(process.env.PORT),
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    SIMULATOR_INTERVAL_MS: simulatorIntervalMs,
    RUN_SIMULATOR: runSimulator === 'true',
    REPLAY_DIR: resolve(process.env.REPLAY_DIR || 'replay-data'),
    REPLAY_INPUT_PATH: resolve(process.env.REPLAY_INPUT_PATH || 'samples/sample-match.json'),
    REPLAY_WORKER_ENABLED: (process.env.REPLAY_WORKER_ENABLED ?? 'false') === 'true',
    REPLAY_ALLOW_LIVE_GROQ: (process.env.REPLAY_ALLOW_LIVE_GROQ ?? 'false') === 'true',
    REPLAY_WORKER_INTERVAL_MS: replayWorkerIntervalMs,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || null,
    GROQ_API_KEY: process.env.GROQ_API_KEY || null,
    GROQ_API_KEY_2: process.env.GROQ_API_KEY_2 || null,
    GROQ_API_KEY_3: process.env.GROQ_API_KEY_3 || null,
    GROQ_DAILY_REQUEST_LIMIT: groqDailyRequestLimit,
    GROQ_MODERATION_MODEL: process.env.GROQ_MODERATION_MODEL || 'openai/gpt-oss-20b',
    GROQ_COMMENTARY_MODEL: process.env.GROQ_COMMENTARY_MODEL || 'openai/gpt-oss-20b',
    GROQ_ANSWER_MODEL: process.env.GROQ_ANSWER_MODEL || 'openai/gpt-oss-20b',
    VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY || null,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY || null,
    VAPID_SUBJECT: process.env.VAPID_SUBJECT || 'mailto:admin@localhost',
  };
}

export const config = getConfig();

