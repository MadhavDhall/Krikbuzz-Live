import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { app } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { startSimulator } from './simulator/runner.js';
import { attachWebSocketHub } from './ws/hub.js';
import { realtimeBus, matchCache, chatRateLimiter } from './realtime/index.js';

/** @returns {import('node:http').Server} An HTTP server that can later host WebSockets. */
export function createHttpServer() {
  const server = createServer(app);
  server.realtimeHub = attachWebSocketHub({ server, bus: realtimeBus });
  return server;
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
    process.once(signal, async () => {
      stopSimulator();
      // `node --watch` cannot restart until this process exits, so never wait for long.
      setTimeout(() => process.exit(0), 3000).unref();
      const closed = new Promise((resolve) => server.close(resolve));
      // Open WebSockets keep the server from closing, so the hub has to go first.
      await server.realtimeHub?.close();
      await closed;
      await Promise.all([realtimeBus.close(), matchCache.close(), chatRateLimiter.close()]);
      await prisma.$disconnect();
      process.exit(0);
    });
  }
}

