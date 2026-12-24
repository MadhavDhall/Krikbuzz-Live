import { config } from '../config.js';
import { createEventBus } from './bus.js';
import { createMatchCache } from './cache.js';
import { createRateLimiter } from './rateLimiter.js';

export const realtimeBus = createEventBus({
  redisUrl: config.REDIS_URL,
  enabled: config.NODE_ENV !== 'test',
});

export const matchCache = createMatchCache({
  redisUrl: config.REDIS_URL,
  enabled: config.NODE_ENV !== 'test',
});

export const chatRateLimiter = createRateLimiter({
  redisUrl: config.REDIS_URL,
  limit: 5,
  windowMs: 10_000,
  enabled: config.NODE_ENV !== 'test',
});
