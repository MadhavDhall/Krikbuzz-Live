import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { BUCKETS } from '../domain/predictions.js';
import {
  getFanPredictions,
  getLeaderboard,
  LEADERBOARD_DEFAULT_LIMIT,
  submitPrediction,
} from '../services/predictionService.js';

export const predictionsRouter = Router();

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: z.enum(BUCKETS),
  cycle: z.number().int().positive().optional(),
});
const limitSchema = z.coerce.number().int().min(1).max(100).default(LEADERBOARD_DEFAULT_LIMIT);

predictionsRouter.post('/:id/predictions', requireAuth, asyncHandler(async (request, response) => {
  const parsed = predictionSchema.safeParse(request.body ?? {});
  if (!parsed.success) {
    return response.status(400).json({ error: `innings (1-2), over (1-20) and bucket (${BUCKETS.join(', ')}) are required` });
  }
  const prediction = await submitPrediction(request.userId, request.params.id, parsed.data);
  response.status(201).json({ prediction });
}));

predictionsRouter.get('/:id/predictions/me', requireAuth, asyncHandler(async (request, response) => {
  response.json(await getFanPredictions(request.userId, request.params.id));
}));

predictionsRouter.get('/:id/leaderboard', asyncHandler(async (request, response) => {
  const limit = limitSchema.safeParse(request.query.limit);
  if (!limit.success) return response.status(400).json({ error: 'limit must be between 1 and 100' });
  response.json({ leaderboard: await getLeaderboard(request.params.id, limit.data) });
}));
