import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { initDatabase } from '../server/db.js';
import { createWsHub } from '../server/ws.js';
import { createApiRouter } from '../server/routes.js';
import { buildSanitizedFamilyUpdate, getSoldierRealName, SOLDIER_REAL_NAMES } from '../server/relay.js';

describe('Personalized family messages, per-soldier filtering & safe DB migration', () => {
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
    return await res.json();
  }

  it('personalizes sanitizer text with soldier real name while preserving sanitizer contract', () => {
    const update = buildSanitizedFamilyUpdate({
      nodeId: 'SLD-001',
      lat: 34.0837,
      lon: 74.7973,
      unit: '15 CORPS',
      heartRate: 72,
      isSos: false,
      isAbnormal: false,
    });
    assert.deepEqual(Object.keys(update).sort(), ['messageText', 'soldierLabel', 'statusCode']);
    assert.equal(update.soldierLabel, 'Personnel #001');
    assert.equal(update.statusCode, 'SAFE');
    assert.match(update.messageText, /Rohan Sharma/);
    assert.match(update.messageText, /alright/i);
    assert.doesNotMatch(update.messageText, /34\.0837|74\.7973|15 CORPS|SLD-001/i);
  });

  it('enforces RBAC on /api/family/messages/send and strictly isolates per-soldier family accounts', async () => {
    await setup();

    // Verify messages.soldier_name column exists after initDatabase
    const cols = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
    assert.ok(cols.includes('soldier_name'), 'messages table must include soldier_name column');

    const commandAuth = await login('command', 'sentinel-cmd-2025');
    const officerAuth = await login('officer', 'sentinel-off-2025');
    const rohanFamAuth = await login('family_rohan', 'sentinel-fam-2025');
    const vikramFamAuth = await login('family_vikram', 'sentinel-fam-2025');

    assert.equal(rohanFamAuth.user.linkedSoldierId, 'SLD-001');
    assert.equal(vikramFamAuth.user.linkedSoldierId, 'SLD-002');

    // Command and family roles cannot send reassurance messages directly
    for (const badToken of [commandAuth.token, rohanFamAuth.token]) {
      const denied = await fetch(`${baseUrl}/api/family/messages/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${badToken}`,
        },
        body: JSON.stringify({ nodeId: 'SLD-001' }),
      });
      assert.equal(denied.status, 403);
    }

    // Officer missing nodeId gets 400
    const missingNode = await fetch(`${baseUrl}/api/family/messages/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${officerAuth.token}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(missingNode.status, 400);

    // Officer sends personalized reassurance for SLD-001 (Rohan Sharma)
    const sendRohan = await fetch(`${baseUrl}/api/family/messages/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${officerAuth.token}`,
      },
      body: JSON.stringify({ nodeId: 'SLD-001' }),
    });
    assert.equal(sendRohan.status, 201);
    const rohanCreated = await sendRohan.json();
    assert.equal(rohanCreated.message.soldier_name, getSoldierRealName('SLD-001'));
    assert.match(rohanCreated.message.message_text, /Rohan Sharma/);
    assert.match(rohanCreated.message.message_text, /alright/i);

    // Officer sends personalized reassurance for SLD-002 (Vikram Singh)
    const sendVikram = await fetch(`${baseUrl}/api/family/messages/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${officerAuth.token}`,
      },
      body: JSON.stringify({ nodeId: 'SLD-002' }),
    });
    assert.equal(sendVikram.status, 201);
    const vikramCreated = await sendVikram.json();
    assert.equal(vikramCreated.message.soldier_name, getSoldierRealName('SLD-002'));

    // family_rohan only receives SLD-001's message, with zero node_id or GPS/location data
    const rohanInboxRes = await fetch(`${baseUrl}/api/family/messages`, {
      headers: { Authorization: `Bearer ${rohanFamAuth.token}` },
    });
    assert.equal(rohanInboxRes.status, 200);
    const rohanInbox = await rohanInboxRes.json();
    assert.equal(rohanInbox.messages.length, 1);
    assert.equal(rohanInbox.messages[0].soldier_name, 'Rohan Sharma');
    assert.equal(rohanInbox.messages[0].node_id, undefined);
    assert.equal(rohanInbox.messages[0].lat, undefined);
    assert.equal(rohanInbox.messages[0].lon, undefined);
    assert.match(rohanInbox.messages[0].message_text, /Rohan Sharma.*alright/i);

    // family_vikram only receives SLD-002's message
    const vikramInboxRes = await fetch(`${baseUrl}/api/family/messages`, {
      headers: { Authorization: `Bearer ${vikramFamAuth.token}` },
    });
    assert.equal(vikramInboxRes.status, 200);
    const vikramInbox = await vikramInboxRes.json();
    assert.equal(vikramInbox.messages.length, 1);
    assert.equal(vikramInbox.messages[0].soldier_name, 'Vikram Singh');
    assert.equal(vikramInbox.messages[0].node_id, undefined);
    assert.match(vikramInbox.messages[0].message_text, /Vikram Singh.*alright/i);

    // Every soldier across all 30 roster names has a dedicated family_<name> account
    assert.equal(SOLDIER_REAL_NAMES.length, 30);
    const devendraFamAuth = await login('family_devendra', 'sentinel-fam-2025');
    assert.equal(devendraFamAuth.user.linkedSoldierId, 'SLD-030');

    const sendDevendra = await fetch(`${baseUrl}/api/family/messages/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${officerAuth.token}`,
      },
      body: JSON.stringify({ nodeId: 'SLD-030' }),
    });
    assert.equal(sendDevendra.status, 201);

    const devendraInboxRes = await fetch(`${baseUrl}/api/family/messages`, {
      headers: { Authorization: `Bearer ${devendraFamAuth.token}` },
    });
    assert.equal(devendraInboxRes.status, 200);
    const devendraInbox = await devendraInboxRes.json();
    assert.equal(devendraInbox.messages.length, 1);
    assert.equal(devendraInbox.messages[0].soldier_name, 'Devendra Bhatt');
    assert.match(devendraInbox.messages[0].message_text, /Devendra Bhatt.*alright/i);

    // General family login receives approved messages across all soldiers with zero leaks
    const generalFamAuth = await login('family', 'sentinel-fam-2025');
    const allFamRes = await fetch(`${baseUrl}/api/family/messages`, {
      headers: { Authorization: `Bearer ${generalFamAuth.token}` },
    });
    assert.equal(allFamRes.status, 200);
    const allFam = await allFamRes.json();
    assert.equal(allFam.messages.length, 3);
    const names = allFam.messages.map((m) => m.soldier_name).sort();
    assert.deepEqual(names, ['Devendra Bhatt', 'Rohan Sharma', 'Vikram Singh']);
  });
});
