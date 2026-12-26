import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { isAllowedPushEndpoint } from '../services/pushEndpoint.js';

export const pushRouter = Router();

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).refine(isAllowedPushEndpoint),
  keys: z.object({
    p256dh: z.string().min(1).max(2048),
    auth: z.string().min(1).max(512),
  }),
}).strict();

pushRouter.get('/vapid-public-key', (_request, response) => {
  if (!config.VAPID_PUBLIC_KEY) return response.status(503).json({ error: 'Push notifications are not configured' });
  response.json({ publicKey: config.VAPID_PUBLIC_KEY });
});

pushRouter.post('/subscriptions', requireAuth, asyncHandler(async (request, response) => {
  const parsed = subscriptionSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ error: 'Invalid push subscription' });
  if (!config.VAPID_PUBLIC_KEY || !config.VAPID_PRIVATE_KEY) {
    return response.status(503).json({ error: 'Push notifications are not configured' });
  }
  const { endpoint, keys } = parsed.data;
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    update: { userId: BigInt(request.userId), p256dh: keys.p256dh, auth: keys.auth },
    create: { userId: BigInt(request.userId), endpoint, p256dh: keys.p256dh, auth: keys.auth },
  });
  response.status(201).json({ subscribed: true });
}));

pushRouter.delete('/subscriptions', requireAuth, asyncHandler(async (request, response) => {
  const endpoint = request.body?.endpoint;
  if (typeof endpoint !== 'string' || !endpoint) return response.status(400).json({ error: 'endpoint is required' });
  await prisma.pushSubscription.deleteMany({
    where: { endpoint, userId: BigInt(request.userId) },
  });
  response.json({ subscribed: false });
}));
