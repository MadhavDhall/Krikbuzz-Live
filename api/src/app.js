import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { authRouter } from './routes/auth.js';
import { config } from './config.js';
import { errorHandler } from './middleware/errorHandler.js';
import { matchesRouter } from './routes/matches.js';
import { predictionsRouter } from './routes/predictions.js';
import { adminRouter } from './routes/admin.js';
import { chatRouter } from './routes/chat.js';
import { aiRouter } from './routes/ai.js';
import { pushRouter } from './routes/push.js';

/** @param {{ authRoutes?: import('express').Router, chatRoutes?: import('express').Router, aiRoutes?: import('express').Router }} [options] @returns {import('express').Express} The configured Express application. */
export function createApp({ authRoutes = authRouter, chatRoutes = chatRouter, aiRoutes = aiRouter } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN, credentials: true }));
  app.use(express.json());
  app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchesRouter);
  app.use('/api/matches', predictionsRouter);
  app.use('/api/matches', chatRoutes);
  app.use('/api/matches', aiRoutes);
  app.use('/api/push', pushRouter);
  app.use('/api/admin', adminRouter);
  app.use(errorHandler);
  return app;
}

export const app = createApp();

