/**
 * Sentinel Link Network Server entrypoint.
 * Combines Express REST API, SQLite persistence, strict CORS/WS origin checks, and WebSocket hub.
 */

import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { initDatabase } from './db.js';
import { createWsHub } from './ws.js';
import { createApiRouter } from './routes.js';
import { getMasterKeyBuffer } from './crypto.js';
import { getJwtSecret } from './auth.js';

dotenv.config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const resultsDir = join(rootDir, 'results');

export function parseAllowedOrigins(clientOrigin = process.env.CLIENT_ORIGIN) {
  const origins = new Set(['http://localhost:5173']);
  if (clientOrigin) {
    for (const entry of clientOrigin.split(',')) {
      const cleaned = entry.trim().replace(/\/+$/, '');
      if (cleaned) origins.add(cleaned);
    }
  }
  return Array.from(origins);
}

export function validateProductionSecrets() {
  if (process.env.NODE_ENV !== 'production') return;
  getJwtSecret();
  getMasterKeyBuffer();
}

export async function startServer({
  port = Number(process.env.PORT) || 3001,
  host = '0.0.0.0',
  dbPath,
} = {}) {
  validateProductionSecrets();

  const allowedOrigins = parseAllowedOrigins();
  const { db, driver } = await initDatabase(dbPath);

  const app = express();
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));

  const server = http.createServer(app);
  const wsHub = createWsHub(server, { allowedOrigins });
  app.use('/api', createApiRouter({ db, wsHub, resultsDir }));

  await new Promise((resolve) => server.listen(port, host, resolve));
  console.log(`[SERVER] Listening on http://${host}:${port} (SQLite driver: ${driver})`);
  console.log(`[SERVER] Allowed CORS/WS origins: ${allowedOrigins.join(', ')}`);

  if (process.env.NODE_ENV !== 'production') {
    console.log('[SERVER] Dashboard URL: http://localhost:5173');
    console.log('[SERVER] Seeded Dev RBAC Login Credentials:');
    console.log('         - command : command / sentinel-cmd-2025');
    console.log('         - officer : officer / sentinel-off-2025');
    console.log('         - family  : family  / sentinel-fam-2025');
  }
  return { app, server, db, wsHub, driver, allowedOrigins };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startServer().catch((err) => {
    console.error('[SERVER] Fatal startup error:', err.message || err);
    process.exit(1);
  });
}
