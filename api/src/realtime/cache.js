import Redis from 'ioredis';

/**
 * Creates a hot-read cache for match details.
 * @param {{ redisUrl: string, logger?: Pick<Console, 'warn'>, enabled?: boolean }} options
 * @returns {{ getMatch: (matchId: string) => Promise<object|null>, setMatch: (matchId: string, value: object) => Promise<void>, invalidateMatch: (matchId: string) => Promise<void>, close: () => Promise<void> }}
 */
export function createMatchCache({ redisUrl, logger = console, enabled = true }) {
  const client = enabled ? new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 }) : null;
  if (client) {
    client.on('error', (error) => logger.warn('Redis match cache unavailable', error.message));
    void client.connect().catch((error) => logger.warn('Redis match cache fallback', error.message));
  }

  const keyFor = (matchId) => `match-detail:${matchId}`;

  return {
    async getMatch(matchId) {
      if (!client || client.status !== 'ready') return null;
      const payload = await client.get(keyFor(matchId)).catch((error) => {
        logger.warn('Redis cache read failed', error.message);
        return null;
      });
      return payload ? JSON.parse(payload) : null;
    },
    async setMatch(matchId, value) {
      if (!client || client.status !== 'ready') return;
      await client.set(keyFor(matchId), JSON.stringify(value), 'EX', 5).catch((error) => {
        logger.warn('Redis cache write failed', error.message);
      });
    },
    async invalidateMatch(matchId) {
      if (!client || client.status !== 'ready') return;
      await client.del(keyFor(matchId)).catch((error) => {
        logger.warn('Redis cache invalidation failed', error.message);
      });
    },
    async close() {
      await client?.quit().catch(() => {});
    },
  };
}
