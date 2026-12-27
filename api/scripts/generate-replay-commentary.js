import { resolve } from 'node:path';
import Redis from 'ioredis';
import { config } from '../src/config.js';
import { createGroqPool } from '../src/ai/llmClient.js';
import { createReplayAttemptGate, createReplayGenerationLock, generateReplayCommentary } from '../src/simulator/replayCommentary.js';

async function main() {
  if (!process.argv.includes('--allow-live-groq')) {
    throw new Error('Live Groq generation is disabled; pass --allow-live-groq only after owner approval');
  }
  const selectedKey = process.argv.includes('--use-tertiary-groq') ? 3
    : process.argv.includes('--use-secondary-groq') ? 2 : null;
  const args = process.argv.slice(2).filter((argument) => (
    argument !== '--allow-live-groq' && argument !== '--use-secondary-groq' && argument !== '--use-tertiary-groq'
  ));
  const inputPath = resolve(args[0] ?? 'samples/sample-match.json');
  const outputPath = resolve(args[1] ?? 'samples/sample-match-commentary.json');
  const checkpointPath = resolve(args[2] ?? `${outputPath}.checkpoint.json`);
  const summariesPath = resolve(args[3] ?? `${outputPath}.innings-summaries.json`);
  const selectedApiKey = selectedKey === 3 ? config.GROQ_API_KEY_3
    : selectedKey === 2 ? config.GROQ_API_KEY_2 : null;
  const apiKeys = selectedKey ? [selectedApiKey] : [config.GROQ_API_KEY, config.GROQ_API_KEY_2, config.GROQ_API_KEY_3];
  const keyName = selectedKey === 3 ? 'GROQ_API_KEY_3' : 'GROQ_API_KEY_2';
  if (selectedKey && !selectedApiKey) {
    throw new Error(`${keyName} is required for the approved, bounded replay generation run`);
  }
  if (!apiKeys.some(Boolean)) {
    throw new Error('At least one Groq API key is required for the approved, bounded replay generation run');
  }
  const redis = new Redis(config.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  redis.on('error', () => {});
  try {
    const waitForAttempt = createReplayAttemptGate({ redis });
    const llm = createGroqPool({
      apiKeys,
      model: config.GROQ_COMMENTARY_MODEL,
      redisUrl: config.REDIS_URL,
      dailyLimit: config.GROQ_DAILY_REQUEST_LIMIT,
      timeoutMs: 15_000,
      maxCompletionTokens: 1_536,
      beforeRequest: waitForAttempt,
    });
    try {
      const lock = createReplayGenerationLock({ redis });
      const result = await lock.run(() => generateReplayCommentary({
        inputPath, outputPath, checkpointPath, summariesPath, llm,
      }));
      console.log(`Created unactivated replay candidate and innings summaries: ${JSON.stringify(result)}`);
    } finally {
      await llm.close();
    }
  } finally {
    await redis.quit();
  }
}

main().catch((error) => {
  console.error('Replay commentary generation paused:', error.message);
  process.exitCode = 1;
});
