import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { chatRateLimiter } from '../realtime/index.js';
import { CHAT_HISTORY_DEFAULT_LIMIT, getMessages, postMessage } from '../services/chatService.js';
import { moderateMessage } from '../services/moderationService.js';

const MAX_MESSAGE_LENGTH = 280;

const messageSchema = z.object({
  // Control characters are flattened first; PostgreSQL rejects NUL bytes outright.
  text: z.string()
    .transform((value) => value.replace(/\p{Cc}+/gu, ' ').trim())
    .pipe(z.string().max(MAX_MESSAGE_LENGTH)),
  // Echoed back so the sender can match the stored message to the one already on screen.
  clientId: z.string().max(40).optional(),
  cycle: z.number().int().positive().optional(),
});
const limitSchema = z.coerce.number().int().min(1).max(100).default(CHAT_HISTORY_DEFAULT_LIMIT);

/**
 * Builds the chat routes mounted under `/api/matches`.
 * @param {{ limiter?: { consume: Function }, moderate?: Function }} [options]
 * @returns {import('express').Router}
 */
export function createChatRouter({ limiter = chatRateLimiter, moderate = moderateMessage } = {}) {
  const router = Router();

  router.get('/:id/chat', asyncHandler(async (request, response) => {
    const limit = limitSchema.safeParse(request.query.limit);
    if (!limit.success) return response.status(400).json({ error: 'limit must be between 1 and 100' });
    response.json(await getMessages(request.params.id, limit.data));
  }));

  router.post('/:id/chat', requireAuth, asyncHandler(async (request, response) => {
    const parsed = messageSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return response.status(400).json({ error: `text is required, up to ${MAX_MESSAGE_LENGTH} characters` });
    }

    // Counted before moderation so abusive floods cannot run up LLM calls.
    const { allowed, retryAfterMs } = await limiter.consume(`chat-rate:${request.userId}`);
    if (!allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
      return response.status(429).set('Retry-After', String(retryAfterSeconds)).json({
        error: `You're sending messages too quickly. Try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      });
    }

    const message = await postMessage(request.userId, request.params.id, parsed.data, moderate);
    response.status(201).json({ message });
  }));

  return router;
}

export const chatRouter = createChatRouter();
