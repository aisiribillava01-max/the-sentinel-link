import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { parseAllowedOrigins, validateProductionSecrets, startServer } from '../server/index.js';
import { initDatabase, seedDefaultUsers } from '../server/db.js';
import { authenticateUser } from '../server/auth.js';

describe('deployment configuration (CORS, WS origin, production secrets, seed passwords)', () => {
  const savedEnv = { ...process.env };
  let activeServer = null;

  afterEach(() => {
    process.env = { ...savedEnv };
    if (activeServer) {
      activeServer.close();
      activeServer = null;
    }
  });

  it('parses comma-separated CLIENT_ORIGIN alongside http://localhost:5173', () => {
    const origins = parseAllowedOrigins('https://app.vercel.app/, https://preview.vercel.app');
    assert.deepEqual(origins.sort(), [
      'http://localhost:5173',
      'https://app.vercel.app',
      'https://preview.vercel.app',
    ]);
  });

  it('fails fast in production when JWT_SECRET or LORA_MASTER_KEY is missing', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    process.env.LORA_MASTER_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    assert.throws(() => validateProductionSecrets(), /JWT_SECRET/);

    process.env.JWT_SECRET = 'prod-jwt-secret';
    delete process.env.LORA_MASTER_KEY;
    assert.throws(() => validateProductionSecrets(), /LORA_MASTER_KEY/);

    process.env.LORA_MASTER_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    assert.doesNotThrow(() => validateProductionSecrets());
  });

  it('reads seeded passwords from SEED_*_PASSWORD env vars and requires them in production', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SEED_COMMAND_PASSWORD;
    await assert.rejects(
      () => initDatabase(':memory:'),
      /SEED_COMMAND_PASSWORD/
    );

    process.env.SEED_COMMAND_PASSWORD = 'prod-cmd-pass';
    process.env.SEED_OFFICER_PASSWORD = 'prod-off-pass';
    process.env.SEED_FAMILY_PASSWORD = 'prod-fam-pass';
    const { db } = await initDatabase(':memory:');
    seedDefaultUsers(db);
    assert.ok(authenticateUser(db, 'command', 'prod-cmd-pass'));
    assert.ok(authenticateUser(db, 'officer', 'prod-off-pass'));
    assert.ok(authenticateUser(db, 'family', 'prod-fam-pass'));
    assert.equal(authenticateUser(db, 'command', 'sentinel-cmd-2025'), null);
  });

  it('accepts CORS and WebSocket connections from CLIENT_ORIGIN and rejects disallowed origins', async () => {
    process.env.NODE_ENV = 'production';
    process.env.CLIENT_ORIGIN = 'https://sentinel-ui.vercel.app';
    process.env.JWT_SECRET = 'test-prod-jwt';
    process.env.LORA_MASTER_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.SEED_COMMAND_PASSWORD = 'cmd-p';
    process.env.SEED_OFFICER_PASSWORD = 'off-p';
    process.env.SEED_FAMILY_PASSWORD = 'fam-p';

    const started = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:' });
    activeServer = started.server;
    const port = activeServer.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Allowed Vercel origin gets CORS header
    const okCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://sentinel-ui.vercel.app' },
    });
    assert.equal(okCors.status, 200);
    assert.equal(
      okCors.headers.get('access-control-allow-origin'),
      'https://sentinel-ui.vercel.app'
    );

    // Disallowed origin fails CORS check
    const badCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(badCors.headers.get('access-control-allow-origin'), null);

    // Login and test WS origin check
    const { token } = authenticateUser(started.db, 'command', 'cmd-p');
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`, {
        headers: { Origin: 'https://sentinel-ui.vercel.app' },
      });
      ws.on('message', (d) => {
        const parsed = JSON.parse(d.toString());
        assert.equal(parsed.type, 'CONNECTED');
        ws.close();
        resolve();
      });
      ws.on('error', reject);
    });

    const badWsCode = await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      ws.on('close', (code) => resolve(code));
    });
    assert.equal(badWsCode, 4003);
  });
});
