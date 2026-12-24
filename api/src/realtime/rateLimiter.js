import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

// Runs atomically and uses the Redis clock, so API replicas with skewed clocks still agree.
// Returns 0 when the hit is accepted, otherwise the milliseconds until a slot frees up.
const SLIDING_WINDOW = `
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - window)
if redis.call('ZCARD', KEYS[1]) < limit then
  redis.call('ZADD', KEYS[1], now, ARGV[3])
  redis.call('PEXPIRE', KEYS[1], window)
  return 0
end
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
return window - (now - tonumber(oldest[2]))
`;

/**
 * Creates a sliding-window rate limiter shared through Redis, with a per-process fallback.
 * Rejected hits do not extend the window.
 * @param {{ redisUrl: string, limit: number, windowMs: number, enabled?: boolean, now?: () => number, logger?: Pick<Console, 'warn'> }} options
 * @returns {{ consume: (key: string) => Promise<{ allowed: boolean, retryAfterMs: number }>, close: () => Promise<void> }}
 */
export function createRateLimiter({ redisUrl, limit, windowMs, enabled = true, now = Date.now, logger = console }) {
  const client = enabled ? new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 }) : null;
  if (client) {
    client.defineCommand('slidingWindow', { numberOfKeys: 1, lua: SLIDING_WINDOW });
    client.on('error', (error) => logger.warn('Redis rate limiter unavailable', error.message));
    void client.connect().catch((error) => logger.warn('Redis rate limiter fallback', error.message));
  }
  const localHits = new Map();

  function consumeLocally(key) {
    const cutoff = now() - windowMs;
    if (localHits.size > 1000) {
      for (const [other, hits] of localHits) if (hits.at(-1) <= cutoff) localHits.delete(other);
    }
    const hits = (localHits.get(key) ?? []).filter((time) => time > cutoff);
    localHits.set(key, hits);
    if (hits.length >= limit) return { allowed: false, retryAfterMs: hits[0] - cutoff };
    hits.push(now());
    return { allowed: true, retryAfterMs: 0 };
  }

  return {
    async consume(key) {
      if (client?.status === 'ready') {
        try {
          const retryAfterMs = await client.slidingWindow(key, limit, windowMs, randomUUID());
          return { allowed: retryAfterMs === 0, retryAfterMs };
        } catch (error) {
          logger.warn('Redis rate limit check failed', error.message);
        }
      }
      return consumeLocally(key);
    },
    async close() {
      await client?.quit().catch(() => {});
    },
  };
}
