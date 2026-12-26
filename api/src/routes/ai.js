import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { answerMatchQuestion, getMatchSummaries } from '../services/aiService.js';
import { requireAuth } from '../auth.js';
import { requireAdmin } from '../middleware/roles.js';
import { prisma } from '../db.js';
import { matchCache, realtimeBus } from '../realtime/index.js';

const questionSchema = z.object({
  question: z.string().min(1).max(500),
}).strict();
const commentarySettingsSchema = z.object({
  enabled: z.boolean(),
  cycle: z.number().int().positive(),
}).strict();

/**
 * Builds grounded match AI routes mounted under `/api/matches`.
 * @param {{ answer?: Function, summaries?: Function }} [options]
 * @returns {import('express').Router}
 */
export function createAIRouter({ answer = answerMatchQuestion, summaries = getMatchSummaries } = {}) {
  const router = Router();

  router.put('/:id/commentary-settings', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
    const parsed = commentarySettingsSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: 'enabled and the current cycle are required' });
    const user = await prisma.user.findUnique({ where: { id: BigInt(request.userId) }, select: { id: true } });
    if (!user) return response.status(401).json({ error: 'User account no longer exists' });
    const { enabled, cycle } = parsed.data;
    const updated = await prisma.match.updateMany({
      where: { id: request.params.id, cycle },
      data: { aiCommentaryEnabled: enabled },
    });
    if (!updated.count) {
      const match = await prisma.match.findUnique({ where: { id: request.params.id }, select: { cycle: true } });
      if (!match) return response.status(404).json({ error: 'Match not found' });
      return response.status(409).json({ error: 'The match has restarted. Please try again.' });
    }
    await matchCache.invalidateMatch(request.params.id);
    await realtimeBus.publish(`match:${request.params.id}`, {
      type: 'commentary_settings', matchId: request.params.id, cycle, enabled,
    });
    response.json({ cycle, enabled });
  }));

  router.post('/:id/ask', asyncHandler(async (request, response) => {
    const parsed = questionSchema.safeParse(request.body ?? {});
    if (!parsed.success) return response.status(400).json({ error: 'question is required and must be at most 500 characters' });
    const match = await answer(request.params.id, parsed.data.question);
    if (match.answer === 'Match not found.') return response.status(404).json({ error: 'Match not found' });
    response.json(match);
  }));

  router.get('/:id/summaries', asyncHandler(async (request, response) => {
    const rows = await summaries(request.params.id);
    if (rows === null) return response.status(404).json({ error: 'Match not found' });
    response.json({ summaries: rows });
  }));

  return router;
}

export const aiRouter = createAIRouter();
