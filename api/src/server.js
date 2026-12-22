import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { app } from './app.js';
import { config } from './config.js';

/** @returns {import('node:http').Server} An HTTP server that can later host WebSockets. */
export function createHttpServer() {
  return createServer(app);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createHttpServer();
  server.on('error', error => {
    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${config.PORT} is already in use.`);
      process.exit(1);
    }
    throw error;
  });
  server.listen(config.PORT, () => {
    console.log(`Krikbuzz Live API listening on port ${config.PORT}`);
  });
}

