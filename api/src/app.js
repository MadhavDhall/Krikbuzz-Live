import express from 'express';
import { authRouter } from './routes/auth.js';

/** @returns {import('express').Express} The configured Express application. */
export function createApp() {
  const app = express();
  app.use(express.json());
  app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));
  app.use('/api/auth', authRouter);
  return app;
}

export const app = createApp();

