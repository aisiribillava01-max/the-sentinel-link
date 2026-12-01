import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { initDatabase } from '../server/db.js';
import { createWsHub } from '../server/ws.js';
import { createApiRouter } from '../server/routes.js';
import { encryptPayload, getMasterKeyBuffer } from '../server/crypto.js';
import { buildSanitizedFamilyUpdate } from '../server/relay.js';

const TEST_KEY = getMasterKeyBuffer(
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
);

describe('server/relay.js & server/routes.js RBAC, SOS approval, sanitizer & audit_log', () => {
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

  it('strips GPS, unit, mission, and vitals in sanitizer and enforces full RBAC + audit_log', async () => {
    await setup();

    // 1. Verify sanitizer strips all forbidden tactical/medical fields
    const sanitized = buildSanitizedFamilyUpdate({
      nodeId: 'SLD-007',
      x: 112.5,
      y: 840.2,
      lat: 34.12,
      lon: 77.58,
      gps: '34.12,77.58',
      unit: 'ALPHA-RECON',
      mission: 'NORTH-RIDGE',
      vitals: { heartRate: 165, spo2: 84, tempC: 39.1 },
      heartRate: 165,
      spo2: 84,
      tempC: 39.1,
      isSos: true,
    });
    assert.deepEqual(Object.keys(sanitized).sort(), ['messageText', 'soldierLabel', 'statusCode']);
    const textDump = JSON.stringify(sanitized);
    for (const leaked of ['112.5', '840.2', '34.12', 'ALPHA-RECON', 'NORTH-RIDGE', '165', '84']) {
      assert.ok(!textDump.includes(leaked), `Sanitized message leaked ${leaked}`);
    }

    // 2. Login all 3 roles
    const cmdToken = await login('command', 'sentinel-cmd-2025');
    const offToken = await login('officer', 'sentinel-off-2025');
    const famToken = await login('family', 'sentinel-fam-2025');

    // 3. Ingest an encrypted SOS uplink
    const enc = encryptPayload(
      {
        nodeId: 'SLD-007',
        callsign: 'HOTEL-01',
        unit: 'ALPHA-RECON',
        mission: 'NORTH-RIDGE',
        x: 112.5,
        y: 840.2,
        vitals: { heartRate: 165, spo2: 84, tempC: 39.1 },
        isSos: true,
      },
      TEST_KEY
    );
    const upRes = await fetch(`${baseUrl}/api/uplink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
      body: JSON.stringify({
        packetId: 'PKT-RBAC-1',
        nodeId: 'SLD-007',
        seq: 1,
        sf: 8,
        channel: 868.1,
        toaMs: 140,
        isSos: true,
        isAbnormal: true,
        incidentId: 'SOS-RBAC-1',
        acked: true,
        simTimeSec: 50,
        gatewayId: 'GW-UAV-01',
        gatewayType: 'uav',
        rssiDbm: -115,
        snrDb: 2,
        distM: 140,
        ...enc,
      }),
    });
    assert.equal(upRes.status, 201);

    // 4. Family role gets 403 on EVERY raw-data / control endpoint
    const familyForbiddenGets = [
      '/api/packets',
      '/api/uplinks',
      '/api/nodes',
      '/api/sos',
      '/api/sim/state',
      '/api/audit',
      '/api/experiments',
    ];
    for (const path of familyForbiddenGets) {
      const r = await fetch(`${baseUrl}${path}`, {
        headers: { Authorization: `Bearer ${famToken}` },
      });
      assert.equal(r.status, 403, `Expected 403 for family GET ${path}, got ${r.status}`);
    }

    const familyForbiddenPosts = [
      ['/api/sim/sos', { nodeId: 'SLD-007' }],
      ['/api/sim/gateway', { gatewayId: 'GW-UAV-01', failed: true }],
      ['/api/sim/command', { type: 'trigger_sos' }],
      ['/api/sos/1/decision', { decision: 'approved' }],
      ['/api/family/messages/1/decision', { decision: 'approved' }],
    ];
    for (const [path, body] of familyForbiddenPosts) {
      const r = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${famToken}` },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 403, `Expected 403 for family POST ${path}, got ${r.status}`);
    }

    // 5. Command gets 403 on officer-only approval endpoints
    const cmdSosDec = await fetch(`${baseUrl}/api/sos/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cmdToken}` },
      body: JSON.stringify({ decision: 'approved' }),
    });
    assert.equal(cmdSosDec.status, 403);

    // 6. Family sees 0 messages before officer approval
    const famBefore = await (
      await fetch(`${baseUrl}/api/family/messages`, {
        headers: { Authorization: `Bearer ${famToken}` },
      })
    ).json();
    assert.equal(famBefore.messages.length, 0);

    // 7. Officer approves SOS alert AND family relay message
    const sosApprove = await fetch(`${baseUrl}/api/sos/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ decision: 'approved', note: 'Medevac dispatched' }),
    });
    assert.equal(sosApprove.status, 200);
    const sosJson = await sosApprove.json();
    assert.equal(sosJson.alert.status, 'approved');

    const famApprove = await fetch(`${baseUrl}/api/family/messages/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ decision: 'approved' }),
    });
    assert.equal(famApprove.status, 200);

    // 8. Family now sees sanitized approved message ONLY
    const famAfter = await (
      await fetch(`${baseUrl}/api/family/messages`, {
        headers: { Authorization: `Bearer ${famToken}` },
      })
    ).json();
    assert.equal(famAfter.messages.length, 1);
    assert.equal(famAfter.messages[0].soldier_label, 'Personnel #007');
    assert.equal(famAfter.messages[0].node_id, undefined);
    assert.equal(famAfter.messages[0].x, undefined);

    // 9. Audit log contains entries for login, SOS receipt, SOS approval, family approval, family read
    const auditRes = await (
      await fetch(`${baseUrl}/api/audit`, {
        headers: { Authorization: `Bearer ${cmdToken}` },
      })
    ).json();
    const actions = auditRes.logs.map((l) => l.action);
    for (const act of [
      'AUTH_LOGIN',
      'SOS_RECEIVED',
      'SOS_APPROVED',
      'FAMILY_RELAY_APPROVED',
      'FAMILY_MESSAGES_VIEW',
    ]) {
      assert.ok(actions.includes(act), `Expected audit action ${act}`);
    }
  });
});
