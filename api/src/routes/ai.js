import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { answerMatchQuestion, getMatchSummaries } from '../services/aiService.js';

const questionSchema = z.object({
  question: z.string().min(1).max(500),
}).strict();

/**
 * Builds grounded match AI routes mounted under `/api/matches`.
 * @param {{ answer?: Function, summaries?: Function }} [options]
 * @returns {import('express').Router}
 */
export function createAIRouter({ answer = answerMatchQuestion, summaries = getMatchSummaries } = {}) {
  const router = Router();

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
