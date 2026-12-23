import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { initDatabase } from '../server/db.js';
import { createWsHub } from '../server/ws.js';
import { createApiRouter } from '../server/routes.js';

describe('Rescue team dispatch API, migration & RBAC', () => {
  let server;
  let baseUrl;
  let db;

  after(() => {
    if (server) server.close();
  });

  async function setup() {
    process.env.LORA_MASTER_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.SIM_INGEST_KEY = 'test-sim-key';
    ({ db } = await initDatabase(':memory:'));
    const app = express();
    app.use(express.json());
    server = http.createServer(app);
    const wsHub = createWsHub(server);
    app.use('/api', createApiRouter({ db, wsHub, resultsDir: 'results' }));
    await new Promise((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  }

  async function login(username, password) {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(res.status, 200);
    return (await res.json()).token;
  }

  it('enforces RBAC and persists rescue team dispatch and completion', async () => {
    await setup();
    const cmdToken = await login('command', 'sentinel-cmd-2025');
    const offToken = await login('officer', 'sentinel-off-2025');
    const famToken = await login('family', 'sentinel-fam-2025');

    // Family is strictly blocked from rescue endpoints
    const famGet = await fetch(`${baseUrl}/api/rescue`, {
      headers: { Authorization: `Bearer ${famToken}` },
    });
    assert.equal(famGet.status, 403);

    // Command cannot dispatch rescue teams (officer-only action)
    const cmdPost = await fetch(`${baseUrl}/api/rescue/dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cmdToken}`,
      },
      body: JSON.stringify({
        targetNodeId: 'SLD-001',
        rescueNodeId: 'SLD-002',
        rescueCallsign: 'BRAVO-01',
        distanceM: 740,
      }),
    });
    assert.equal(cmdPost.status, 403);

    // Officer dispatches nearby rescue unit
    const offPost = await fetch(`${baseUrl}/api/rescue/dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${offToken}`,
      },
      body: JSON.stringify({
        targetNodeId: 'SLD-001',
        rescueNodeId: 'SLD-002',
        rescueCallsign: 'BRAVO-01',
        distanceM: 740,
        conditionSummary: 'Severe tachycardia (high heart rate)',
      }),
    });
    assert.equal(offPost.status, 201);
    const { rescue } = await offPost.json();
    assert.equal(rescue.target_node_id, 'SLD-001');
    assert.equal(rescue.rescue_node_id, 'SLD-002');
    assert.equal(rescue.status, 'dispatched');

    // Command can read dispatched rescue assignments
    const cmdGet = await fetch(`${baseUrl}/api/rescue`, {
      headers: { Authorization: `Bearer ${cmdToken}` },
    });
    assert.equal(cmdGet.status, 200);
    const { rescueAssignments } = await cmdGet.json();
    assert.equal(rescueAssignments.length, 1);

    // Officer marks rescue completed
    const completeRes = await fetch(`${baseUrl}/api/rescue/${rescue.id}/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${offToken}` },
    });
    assert.equal(completeRes.status, 200);
    const completed = await completeRes.json();
    assert.equal(completed.rescue.status, 'completed');
  });
});
