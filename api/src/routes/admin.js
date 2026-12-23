import { Router } from 'express';
import { config } from '../config.js';
import { requireAuth } from '../auth.js';
import { requireAdmin } from '../middleware/roles.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { pauseMatch, startMatch } from '../services/matchControl.js';

export const adminRouter = Router();
const jsonSafe = (value) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item));

adminRouter.use(requireAuth, requireAdmin);

adminRouter.get('/status', (_request, response) => {
  response.json({
    simulator: {
      enabled: config.RUN_SIMULATOR,
      intervalMs: config.SIMULATOR_INTERVAL_MS,
    },
  });
});

adminRouter.post('/matches/:id/start', asyncHandler(async (request, response) => {
  const result = await startMatch(request.params.id);
  response.json(jsonSafe(result));
}));

adminRouter.post('/matches/:id/pause', asyncHandler(async (request, response) => {
  const result = await pauseMatch(request.params.id);
  response.json(jsonSafe(result));
}));
