import { resolve } from 'node:path';
import Redis from 'ioredis';
import { config } from '../src/config.js';
import { createGroqPool } from '../src/ai/llmClient.js';
import { createReplayAttemptGate, createReplayGenerationLock, generateReplayCommentary } from '../src/simulator/replayCommentary.js';

async function main() {
  if (!process.argv.includes('--allow-live-groq')) {
    throw new Error('Live Groq generation is disabled; pass --allow-live-groq only after owner approval');
  }
  const inputPath = resolve(process.argv[2] ?? 'samples/sample-match.json');
  const outputPath = resolve(process.argv[3] ?? 'samples/sample-match-commentary.json');
  const checkpointPath = resolve(process.argv[4] ?? `${outputPath}.checkpoint.json`);
  const redis = new Redis(config.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  redis.on('error', () => {});
  try {
    const waitForAttempt = createReplayAttemptGate({ redis });
    const llm = createGroqPool({
      apiKeys: [config.GROQ_API_KEY, config.GROQ_API_KEY_2],
      model: config.GROQ_COMMENTARY_MODEL,
      redisUrl: config.REDIS_URL,
      dailyLimit: config.GROQ_DAILY_REQUEST_LIMIT,
      timeoutMs: 15_000,
      maxCompletionTokens: 1_200,
      beforeRequest: waitForAttempt,
    });
    const lock = createReplayGenerationLock({ redis });
    const result = await lock.run(() => generateReplayCommentary({
      inputPath, outputPath, checkpointPath, llm,
    }));
    console.log(`Created unactivated replay commentary output: ${JSON.stringify(result)}`);
  } finally {
    await redis.quit();
  }
}

main().catch((error) => {
  console.error('Replay commentary generation paused:', error.message);
  process.exitCode = 1;
});
