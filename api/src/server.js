import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { app } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { startSimulator } from './simulator/runner.js';

/** @returns {import('node:http').Server} An HTTP server that can later host WebSockets. */
export function createHttpServer() {
  return createServer(app);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createHttpServer();
  const stopSimulator = startSimulator();
  server.on('error', error => {
    if (error.code === 'EADDRINUSE') {
      stopSimulator();
      console.error(`Port ${config.PORT} is already in use.`);
      process.exit(1);
    }
    throw error;
  });
  server.listen(config.PORT, () => {
    console.log(`Krikbuzz Live API listening on port ${config.PORT}`);
  });

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      stopSimulator();
      server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
      });
    });
  }
}

