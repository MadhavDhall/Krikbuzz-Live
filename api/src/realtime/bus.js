import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

/**
 * Creates a Redis-backed event bus with an in-process fallback.
 * @param {{ redisUrl: string, logger?: Pick<Console, 'error'|'warn'>, enabled?: boolean }} options
 * @returns {{ publish: (channel: string, event: object) => Promise<void>, subscribe: (handler: (channel: string, event: object) => void) => Promise<void>, close: () => Promise<void> }}
 */
export function createEventBus({ redisUrl, logger = console, enabled = true }) {
  const listeners = new Set();
  // Local listeners are called directly, so Redis echoes of our own events must be skipped.
  const origin = randomUUID();
  let publisher = null;
  let subscriber = null;

  if (enabled) {
    publisher = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
    subscriber = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
    publisher.on('error', (error) => logger.warn('Redis publish unavailable', error.message));
    subscriber.on('error', (error) => logger.warn('Redis subscribe unavailable', error.message));
  }

  async function connect() {
    if (!publisher || !subscriber) return;
    await Promise.all([
      publisher.connect().catch((error) => logger.warn('Redis publisher fallback', error.message)),
      subscriber.connect().catch((error) => logger.warn('Redis subscriber fallback', error.message)),
    ]);
    await subscriber.psubscribe('match:*').catch((error) => logger.warn('Redis pattern subscribe fallback', error.message));
  }

  void connect();

  if (subscriber) {
    subscriber.on('pmessage', (_pattern, channel, payload) => {
      try {
        const message = JSON.parse(payload);
        if (message.origin === origin) return;
        for (const listener of listeners) listener(channel, message.event);
      } catch (error) {
        logger.warn('Ignoring malformed realtime event', error.message);
      }
    });
  }

  return {
    async publish(channel, event) {
      for (const listener of listeners) listener(channel, event);
      if (publisher?.status === 'ready') {
        await publisher.publish(channel, JSON.stringify({ origin, event })).catch((error) => {
          logger.warn('Redis publish failed', error.message);
        });
      }
    },
    async subscribe(handler) {
      listeners.add(handler);
    },
    async close() {
      listeners.clear();
      await Promise.all([publisher?.quit(), subscriber?.quit()].filter(Boolean)).catch(() => {});
    },
  };
}
