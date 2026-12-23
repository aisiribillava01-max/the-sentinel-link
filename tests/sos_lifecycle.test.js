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

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_KEY = getMasterKeyBuffer(TEST_KEY_HEX);

describe('SOS lifecycle & non-destructive DB migration', () => {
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

  it('migrates an existing legacy database cleanly via CREATE IF NOT EXISTS and safe ALTER TABLE without losing data', async () => {
    const dbFile = join(tmpdir(), `sentinel-legacy-${Date.now()}.db`);
    tempFiles.push(dbFile);

    // Build legacy schema without new alerts columns or sos_timeline table
    const legacy = new DatabaseSync(dbFile);
    legacy.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('command', 'officer', 'family')),
        display_name TEXT NOT NULL,
        linked_soldier_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE nodes (
        node_id TEXT PRIMARY KEY,
        callsign TEXT,
        unit TEXT,
        last_sf INTEGER,
        last_interval_sec INTEGER,
        last_status TEXT DEFAULT 'NORMAL',
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE uplinks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        packet_id TEXT NOT NULL UNIQUE,
        node_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        sf INTEGER NOT NULL,
        channel REAL NOT NULL,
        toa_ms REAL NOT NULL,
        is_sos INTEGER NOT NULL DEFAULT 0,
        is_abnormal INTEGER NOT NULL DEFAULT 0,
        incident_id TEXT,
        acked INTEGER NOT NULL DEFAULT 0,
        sim_time_sec REAL NOT NULL,
        ciphertext TEXT NOT NULL,
        iv TEXT NOT NULL,
        auth_tag TEXT NOT NULL,
        received_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(node_id, seq)
      );
      CREATE TABLE alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id TEXT NOT NULL UNIQUE,
        node_id TEXT NOT NULL,
        packet_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'resolved')),
        acked INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 1,
        sim_time_sec REAL NOT NULL,
        decided_by TEXT,
        decision_note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        decided_at TEXT
      );
      INSERT INTO users (username, password_hash, role, display_name) VALUES ('legacy_cmd', 'hash', 'command', 'Legacy');
      INSERT INTO alerts (incident_id, node_id, packet_id, status, acked, attempts, sim_time_sec)
        VALUES ('SOS-LEGACY-1', 'SLD-099', 'PKT-LEGACY-1', 'approved', 1, 2, 420);
    `);
    legacy.close();

    // Run initDatabase twice to verify idempotency and data preservation
    const first = await initDatabase(dbFile);
    first.db.close?.();
    const { db } = await initDatabase(dbFile);

    const legacyUser = db.prepare('SELECT * FROM users WHERE username = ?').get('legacy_cmd');
    const legacyAlert = db.prepare('SELECT * FROM alerts WHERE incident_id = ?').get('SOS-LEGACY-1');
    assert.equal(legacyUser.display_name, 'Legacy');
    assert.equal(legacyAlert.status, 'approved');
    assert.equal(legacyAlert.node_id, 'SLD-099');

    const alertCols = db.prepare('PRAGMA table_info(alerts)').all().map((c) => c.name);
    for (const col of ['resolved_by', 'resolution_note', 'resolved_at', 'updated_at', 'last_gateway_id', 'last_rssi_dbm']) {
      assert.ok(alertCols.includes(col), `Missing migrated column ${col}`);
    }
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => r.name);
    assert.ok(tables.includes('sos_timeline'));
    db.close?.();
  });

  it('tracks full SOS lifecycle: triggered -> retransmitted -> acked -> approved -> resolved', async () => {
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

    // 1. Attempt 1: unacked SOS
    const enc1 = encryptPayload({ nodeId: 'SLD-012', x: 50, y: 300, isSos: true }, TEST_KEY);
    const r1 = await fetch(`${baseUrl}/api/uplink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
      body: JSON.stringify({
        packetId: 'PKT-LC-1',
        nodeId: 'SLD-012',
        seq: 1,
        sf: 9,
        channel: 868.1,
        toaMs: 280,
        isSos: true,
        isAbnormal: true,
        incidentId: 'SOS-LC-1',
        acked: false,
        attempts: 1,
        intervalSec: 10,
        simTimeSec: 100,
        gatewayId: 'GW-UAV-01',
        gatewayType: 'uav',
        rssiDbm: -124,
        snrDb: -7,
        distM: 310,
        ...enc1,
      }),
    });
    assert.equal(r1.status, 201);

    // 2. Attempt 2: retransmitted and ACKed by backup tower
    const enc2 = encryptPayload({ nodeId: 'SLD-012', x: 52, y: 302, isSos: true }, TEST_KEY);
    const r2 = await fetch(`${baseUrl}/api/uplink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
      body: JSON.stringify({
        packetId: 'PKT-LC-2',
        nodeId: 'SLD-012',
        seq: 2,
        sf: 8,
        channel: 868.3,
        toaMs: 140,
        isSos: true,
        isAbnormal: true,
        incidentId: 'SOS-LC-1',
        acked: true,
        attempts: 2,
        intervalSec: 10,
        simTimeSec: 105,
        gatewayId: 'GW-TOWER-01',
        gatewayType: 'tower',
        rssiDbm: -116,
        snrDb: 1,
        distM: 180,
        ...enc2,
      }),
    });
    assert.equal(r2.status, 201);

    // 3. Cannot resolve directly from pending (409 Conflict)
    const badResolve = await fetch(`${baseUrl}/api/sos/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ decision: 'resolved' }),
    });
    assert.equal(badResolve.status, 409);

    // 4. Officer approves (pending -> approved)
    const approveRes = await fetch(`${baseUrl}/api/sos/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ decision: 'approved', note: 'Medevac team dispatched' }),
    });
    assert.equal(approveRes.status, 200);
    const approved = (await approveRes.json()).alert;
    assert.equal(approved.status, 'approved');
    assert.equal(approved.decided_by, 'officer');

    // 5. Officer resolves (approved -> resolved)
    const resolveRes = await fetch(`${baseUrl}/api/sos/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ decision: 'resolved', note: 'Soldier treated and safe' }),
    });
    assert.equal(resolveRes.status, 200);
    const resolved = (await resolveRes.json()).alert;
    assert.equal(resolved.status, 'resolved');
    assert.equal(resolved.resolved_by, 'officer');
    assert.equal(resolved.resolution_note, 'Soldier treated and safe');

    // Node status returned to NORMAL
    const nodeRow = db.prepare('SELECT last_status FROM nodes WHERE node_id = ?').get('SLD-012');
    assert.equal(nodeRow.last_status, 'NORMAL');

    // 6. Cannot re-approve a resolved alert (409)
    const postResolve = await fetch(`${baseUrl}/api/sos/1/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ decision: 'approved' }),
    });
    assert.equal(postResolve.status, 409);

    // 7. GET /api/sos/:id returns full ordered lifecycle timeline; family gets 403
    const famGet = await fetch(`${baseUrl}/api/sos/1`, {
      headers: { Authorization: `Bearer ${famToken}` },
    });
    assert.equal(famGet.status, 403);

    const detailRes = await fetch(`${baseUrl}/api/sos/1`, {
      headers: { Authorization: `Bearer ${cmdToken}` },
    });
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.equal(detail.alert.acked, 1);
    assert.equal(detail.alert.attempts, 2);
    assert.deepEqual(
      detail.alert.timeline.map((e) => e.event_type),
      ['TRIGGERED', 'RETRANSMITTED', 'GATEWAY_ACKED', 'APPROVED', 'RESOLVED']
    );
  });
});
