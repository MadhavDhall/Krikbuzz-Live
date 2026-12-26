import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const localHttps = process.env.LOCAL_HTTPS === 'true';
const certificateDirectory = join(homedir(), '.krikbuzz-live-local-https');
const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    https: localHttps ? {
      key: readFileSync(join(certificateDirectory, 'server-key.pem')),
      cert: readFileSync(join(certificateDirectory, 'server-cert.pem')),
    } : undefined,
    proxy: {
      '/api': apiTarget,
      '/ws': { target: apiTarget, ws: true },
    },
  },
});

