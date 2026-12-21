import express from 'express';

/** @returns {import('express').Express} The configured Express application. */
export function createApp() {
  const app = express();
  app.use(express.json());
  app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));
  return app;
}

export const app = createApp();

