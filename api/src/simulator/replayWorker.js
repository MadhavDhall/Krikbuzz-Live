import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import Redis from 'ioredis';
import { createGroqPool } from '../ai/llmClient.js';
import { createSimulatorRunner } from './runner.js';
import { createSampleMatch, deriveSlotSeed } from './sampleMatch.js';
import {
  createReplayAttemptGate,
  createReplayGenerationLock,
  generateReplayCommentary,
  runReplayJobTick,
} from './replayCommentary.js';

/**
 * Ensures each job run and slot has its own deterministic, unique match input file.
 * @param {string} runDirectory
 * @param {object} job
 * @param {Date} runAt
 * @param {number} slotId
 * @returns {Promise<string>}
 */
export async function ensureSlotInputFile(runDirectory, job, runAt, slotId) {
  const slotInputPath = resolve(runDirectory, `slot-${slotId}.input.json`);
  await mkdir(runDirectory, { recursive: true });
  try {
    const sample = createSampleMatch(deriveSlotSeed(job.id, runAt, slotId));
    await writeFile(slotInputPath, `${JSON.stringify(sample, null, 2)}\n`, { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  return slotInputPath;
}

/**
 * Starts the replay candidate-generation worker when both explicit opt-ins are enabled.
 * Candidates are never activated into replay slots.
 * @param {{ enabled: boolean, allowLiveGroq: boolean, redisUrl: string, directory: string, inputPath: string, apiKeys: Array<string|null>, model: string, dailyLimit: number, intervalMs?: number, logger?: Pick<Console, 'error'|'warn'> }} options
 * @returns {() => void}
 */
export function startReplayWorker({
  enabled,
  allowLiveGroq,
  redisUrl,
  directory,
  inputPath,
  apiKeys,
  model,
  dailyLimit,
  intervalMs = 60_000,
  logger = console,
}) {
  if (!enabled) return () => {};
  if (!allowLiveGroq) {
    logger.warn('Replay worker is enabled but live Groq is disabled; no provider calls or slot activation will occur');
    return () => {};
  }

  const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  redis.on('error', (error) => logger.error('Replay worker Redis unavailable', error));
  void redis.connect().catch((error) => logger.error('Replay worker Redis connection failed', error));

  const waitForAttempt = createReplayAttemptGate({ redis });
  const llm = createGroqPool({
    apiKeys,
    model,
    redisUrl,
    dailyLimit,
    timeoutMs: 15_000,
    maxCompletionTokens: 1536,
    beforeRequest: waitForAttempt,
  });
  const generationLock = createReplayGenerationLock({ redis });

  const runner = createSimulatorRunner({
    intervalMs,
    logger,
    tick: async () => {
      await runReplayJobTick({
        directory,
        redis,
        generate: async (job, runAt) => generationLock.run(async () => {
          for (const slotId of job.slotIds) {
            const runDirectory = resolve(directory, 'candidates', job.id, runAt.toISOString().replaceAll(':', '-'));
            const slotInputPath = await ensureSlotInputFile(runDirectory, job, runAt, slotId);
            await generateReplayCommentary({
              inputPath: slotInputPath,
              outputPath: resolve(runDirectory, `slot-${slotId}.json`),
              checkpointPath: resolve(runDirectory, `slot-${slotId}.checkpoint.json`),
              llm,
            });
          }
        }),
        logger,
      });
    },
  });
  redis.once('ready', () => void runner.runOnce());
  runner.start();
  return () => {
    runner.stop();
    redis.quit().catch(() => {});
  };
}
