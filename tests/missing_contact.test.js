import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { initDatabase } from '../server/db.js';
import { createWsHub } from '../server/ws.js';
import { createApiRouter } from '../server/routes.js';
import { encryptPayload, getMasterKeyBuffer } from '../server/crypto.js';
import { evaluateMissingContacts } from '../server/contact.js';
import { createSimulation } from '../sim/core.js';

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_KEY = getMasterKeyBuffer(TEST_KEY_HEX);

describe('Missing contact detection, recovery, migration, and simulator silence', () => {
  const tempFiles = [];
  let server = null;

  afterEach(() => {
    if (server) {
      server.close();
      server = null;
    }
    for (const f of tempFiles.splice(0, tempFiles.length)) {
      for (const suffix of ['', '-wal', '-shm']) {
        try {
          rmSync(`${f}${suffix}`, { force: true });
        } catch {}
      }
    }
  });

  it('migrates legacy nodes table safely without losing existing node rows', async () => {
    const dbFile = join(tmpdir(), `sentinel-nodes-legacy-${Date.now()}.db`);
    tempFiles.push(dbFile);

    const legacy = new DatabaseSync(dbFile);
    legacy.exec(`
      CREATE TABLE nodes (
        node_id TEXT PRIMARY KEY,
        callsign TEXT,
        unit TEXT,
        last_sf INTEGER,
        last_interval_sec INTEGER,
        last_status TEXT DEFAULT 'NORMAL',
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO nodes (node_id, callsign, unit, last_sf, last_interval_sec, last_status)
        VALUES ('SLD-OLD-1', 'ALPHA-01', 'SQUAD-1', 8, 600, 'NORMAL');
    `);
    legacy.close();

    const { db } = await initDatabase(dbFile);
    const preserved = db.prepare('SELECT * FROM nodes WHERE node_id = ?').get('SLD-OLD-1');
    assert.equal(preserved.callsign, 'ALPHA-01');
    assert.equal(preserved.last_interval_sec, 600);

    const nodeCols = db.prepare('PRAGMA table_info(nodes)').all().map((c) => c.name);
    for (const col of ['last_sim_time_sec', 'contact_status', 'missed_checkins', 'missing_since_sec']) {
      assert.ok(nodeCols.includes(col), `Missing migrated column nodes.${col}`);
    }
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => r.name);
    assert.ok(tables.includes('missing_contacts'));
    db.close?.();
  });

  it('flags overdue node as missing, allows officer acknowledge, and auto-recovers on new uplink', async () => {
    process.env.NODE_ENV = 'test';
    process.env.LORA_MASTER_KEY = TEST_KEY_HEX;
    process.env.SIM_INGEST_KEY = 'test-sim-key';

    const { db } = await initDatabase(':memory:');
    const app = express();
    app.use(express.json());
    server = http.createServer(app);
    const wsHub = createWsHub(server);
    app.use('/api', createApiRouter({ db, wsHub, resultsDir: 'results' }));
    await new Promise((resolve) => server.listen(0, resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const login = async (username, password) =>
      (
        await (
          await fetch(`${baseUrl}/api/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
          })
        ).json()
      ).token;

    const cmdToken = await login('command', 'sentinel-cmd-2025');
    const offToken = await login('officer', 'sentinel-off-2025');
    const famToken = await login('family', 'sentinel-fam-2025');

    // 1. Node checks in at simTimeSec = 100 with 600s interval
    const enc1 = encryptPayload({ nodeId: 'SLD-020', x: 80, y: 400 }, TEST_KEY);
    await fetch(`${baseUrl}/api/uplink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
      body: JSON.stringify({
        packetId: 'PKT-MC-1',
        nodeId: 'SLD-020',
        seq: 1,
        sf: 7,
        channel: 868.1,
        toaMs: 78,
        intervalSec: 600,
        simTimeSec: 100,
        gatewayId: 'GW-UAV-01',
        rssiDbm: -112,
        snrDb: 5,
        distM: 120,
        ...enc1,
      }),
    });

    // 2. Snapshot at simTimeSec = 900 (not yet overdue: 800 <= 2*600 + 120 = 1320)
    await fetch(`${baseUrl}/api/sim/snapshot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
      body: JSON.stringify({ simTimeSec: 900, gateways: [], nodes: [] }),
    });
    assert.equal(evaluateMissingContacts(db, { currentSimTimeSec: 900 }).newlyMissing.length, 0);

    // 3. Snapshot at simTimeSec = 1500 (elapsed 1400 > 1320 -> MISSING)
    await fetch(`${baseUrl}/api/sim/snapshot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
      body: JSON.stringify({ simTimeSec: 1500, gateways: [], nodes: [] }),
    });

    // Family gets 403 on missing contacts endpoint
    const famMc = await fetch(`${baseUrl}/api/contacts/missing`, {
      headers: { Authorization: `Bearer ${famToken}` },
    });
    assert.equal(famMc.status, 403);

    const mcRes = await (
      await fetch(`${baseUrl}/api/contacts/missing`, {
        headers: { Authorization: `Bearer ${cmdToken}` },
      })
    ).json();
    assert.equal(mcRes.missingContacts.length, 1);
    assert.equal(mcRes.missingContacts[0].status, 'missing');
    assert.equal(mcRes.missingNodes[0].node_id, 'SLD-020');

    // 4. Command blocked from officer decision; Officer acknowledges missing contact
    const cmdAck = await fetch(`${baseUrl}/api/contacts/missing/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cmdToken}` },
      body: JSON.stringify({ decision: 'acknowledged' }),
    });
    assert.equal(cmdAck.status, 403);

    const offAck = await fetch(`${baseUrl}/api/contacts/missing/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ decision: 'acknowledged', note: 'Patrol sent to check' }),
    });
    assert.equal(offAck.status, 200);
    assert.equal((await offAck.json()).missingContact.status, 'acknowledged');

    // 5. Node resumes uplink at simTimeSec = 1600 -> automatically marked 'found'
    const enc2 = encryptPayload({ nodeId: 'SLD-020', x: 82, y: 405 }, TEST_KEY);
    await fetch(`${baseUrl}/api/uplink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
      body: JSON.stringify({
        packetId: 'PKT-MC-2',
        nodeId: 'SLD-020',
        seq: 2,
        sf: 7,
        channel: 868.3,
        toaMs: 78,
        intervalSec: 600,
        simTimeSec: 1600,
        gatewayId: 'GW-UAV-01',
        rssiDbm: -110,
        snrDb: 7,
        distM: 110,
        ...enc2,
      }),
    });

    const afterRestore = await (
      await fetch(`${baseUrl}/api/contacts/missing`, {
        headers: { Authorization: `Bearer ${cmdToken}` },
      })
    ).json();
    assert.equal(afterRestore.missingContacts[0].status, 'found');
    assert.equal(afterRestore.missingNodes.length, 0);
  });

  it('silences and restores individual node transmissions in sim/core.js', () => {
    const sent = [];
    const sim = createSimulation({
      seed: 333,
      numNodes: 2,
      durationSec: 5000,
      uavModel: 'static',
      adaptiveInterval: true,
      normalIntervalSec: 600,
      onPacketResolved: ({ packet }) => sent.push(packet.nodeId),
    });

    sim.setNodeRadioSilent('SLD-001', true);
    sim.step(1300);
    assert.ok(!sent.includes('SLD-001'));
    assert.ok(sent.includes('SLD-002'));

    sim.setNodeRadioSilent('SLD-001', false);
    sim.step(20);
    assert.ok(sent.includes('SLD-001'));
  });
});
