const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
import Redis from 'ioredis';
import { createHash } from 'node:crypto';

const DAILY_RESERVATION = `
local used = tonumber(redis.call('GET', KEYS[1]) or '0')
local limit = tonumber(ARGV[1])
if used >= limit then return 0 end
used = redis.call('INCR', KEYS[1])
if used == 1 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
return 1
`;

/**
 * Creates a minimal Groq client. Other providers only need to implement `completeJson`.
 * @param {{ apiKey: string, model: string, timeoutMs?: number, maxCompletionTokens?: number, fetchImpl?: typeof fetch }} options
 * @returns {{ completeJson: (prompt: { system: string, user: string, jsonArray?: boolean }) => Promise<object|Array<object>> }}
 */
export function createGroqClient({ apiKey, model, timeoutMs = 1500, maxCompletionTokens = 512, fetchImpl = fetch }) {
  return {
    async completeJson({ system, user, jsonArray = false, maxCompletionTokens: requestMaxTokens = maxCompletionTokens }) {
      const response = await fetchImpl(GROQ_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_completion_tokens: requestMaxTokens,
          ...(!jsonArray && { response_format: { type: 'json_object' } }),
          // Only the reasoning models accept this; low effort keeps chat responsive.
          ...(model.includes('gpt-oss') && { reasoning_effort: 'low' }),
          messages: [
            { role: 'system', content: `${system}\nRespond with ${jsonArray ? 'a JSON array' : 'a JSON object'}.` },
            { role: 'user', content: user },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const error = new Error(`Groq request failed with status ${response.status}`);
        error.status = response.status;
        throw error;
      }
      const data = await response.json();
      return JSON.parse(data.choices?.[0]?.message?.content);
    },
  };
}

/**
 * Creates a round-robin Groq client with a shared per-key daily reservation cap.
 * Redis failures fail closed so multiple API replicas cannot silently bypass the cap.
 * @param {{ apiKeys: string[], model: string, redisUrl: string, dailyLimit?: number, timeoutMs?: number, maxCompletionTokens?: number, fetchImpl?: typeof fetch, now?: () => number, beforeRequest?: () => Promise<void> }} options
 * @returns {{ completeJson: (prompt: { system: string, user: string, jsonArray?: boolean }) => Promise<object|Array<object>>, close: () => Promise<void> }}
 */
export function createGroqPool({ apiKeys, model, redisUrl, dailyLimit = 90, timeoutMs = 1500, maxCompletionTokens = 512, fetchImpl = fetch, now = Date.now, beforeRequest = async () => {} }) {
  const keys = [...new Set(apiKeys.filter(Boolean))];
  const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  redis.on('error', () => {});
  let nextKey = 0;
  let connectPromise;
  const exhaustedUntil = new Map();

  async function reserve(apiKey) {
    if (redis.status === 'wait') {
      connectPromise ??= redis.connect();
      await connectPromise;
    }
    if (redis.status !== 'ready') throw new Error('Groq quota tracker unavailable');
    const day = Math.floor(now() / 86_400_000);
    const secondsLeft = Math.ceil(((day + 1) * 86_400_000 - now()) / 1000);
    const fingerprint = createHash('sha256').update(apiKey).digest('hex').slice(0, 24);
    return Number(await redis.eval(DAILY_RESERVATION, 1, `groq:rpd:${fingerprint}:${day}`, dailyLimit, secondsLeft)) === 1;
  }

  return {
    async close() {
      if (redis.status === 'end') return;
      if (redis.status === 'wait') {
        redis.disconnect();
        return;
      }
      await redis.quit();
    },
    async completeJson(prompt) {
      if (!keys.length) throw new Error('No Groq API keys configured');
      let lastError;
      for (let offset = 0; offset < keys.length; offset += 1) {
        const index = (nextKey + offset) % keys.length;
        const apiKey = keys[index];
        if ((exhaustedUntil.get(index) ?? 0) > now()) continue;
        if (!(await reserve(apiKey))) continue;
        const client = createGroqClient({ apiKey, model, timeoutMs, maxCompletionTokens, fetchImpl });
        try {
          await beforeRequest();
          const result = await client.completeJson(prompt);
          nextKey = (index + 1) % keys.length;
          return result;
        } catch (error) {
          lastError = error;
          if (error.status === 429) exhaustedUntil.set(index, (Math.floor(now() / 86_400_000) + 1) * 86_400_000);
          else throw error;
        }
      }
      if (lastError) throw lastError;
      throw new Error('Groq daily request allowance is exhausted for all configured keys');
    },
  };
}

/**
 * Creates a deterministic mock for tests and no-key local runs.
 * @param {{ mode?: 'commentary'|'answer'|'summary', value?: object }} [options]
 * @returns {{ completeJson: (prompt: { system: string, user: string, jsonArray?: boolean }) => Promise<object|Array<object>> }}
 */
export function createMockLlmClient({ mode = 'commentary', value } = {}) {
  return {
    async completeJson({ user, jsonArray = false }) {
      if (value) return value;
      if (mode === 'answer') return { answer: 'That fact is available in the current match fact sheet.' };
      if (mode === 'summary') return { summary: 'A competitive innings.', highlights: ['Runs were scored', 'Wickets fell', 'The innings ended'] };
      const parsed = JSON.parse(user);
      const line = parsed.wicketType ? `Wicket. ${parsed.wicketType.replaceAll('_', ' ')}.`
        : parsed.runsOffBat === 6 ? 'A clean six.'
          : parsed.runsOffBat === 4 ? 'Driven to the boundary.' : 'Ball played.';
      return jsonArray ? [{ idx: parsed.idx, line }] : { commentary: line };
    },
  };
}
