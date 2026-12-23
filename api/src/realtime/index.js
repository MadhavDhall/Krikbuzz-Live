import { config } from '../config.js';
import { createEventBus } from './bus.js';
import { createMatchCache } from './cache.js';

export const realtimeBus = createEventBus({
  redisUrl: config.REDIS_URL,
  enabled: config.NODE_ENV !== 'test',
});

export const matchCache = createMatchCache({
  redisUrl: config.REDIS_URL,
  enabled: config.NODE_ENV !== 'test',
});
