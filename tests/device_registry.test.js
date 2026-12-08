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

describe('Device registry provisioning, revocation, strict allowlist & DB migration', () => {
  const tempFiles = [];
  let server = null;
  const savedStrict = process.env.STRICT_DEVICE_REGISTRY;

  afterEach(() => {
    if (savedStrict === undefined) delete process.env.STRICT_DEVICE_REGISTRY;
    else process.env.STRICT_DEVICE_REGISTRY = savedStrict;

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

  it('migrates legacy nodes and uplinks safely while creating device_registry', async () => {
    const dbFile = join(tmpdir(), `sentinel-reg-legacy-${Date.now()}.db`);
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
      INSERT INTO nodes (node_id, callsign) VALUES ('SLD-REG-OLD', 'DELTA-01');
    `);
    legacy.close();

    const { db } = await initDatabase(dbFile);
    const oldNode = db.prepare('SELECT * FROM nodes WHERE node_id = ?').get('SLD-REG-OLD');
    assert.equal(oldNode.callsign, 'DELTA-01');
    assert.equal(oldNode.registry_status, 'provisioned');

    const nodeCols = db.prepare('PRAGMA table_info(nodes)').all().map((c) => c.name);
    for (const col of ['dev_eui', 'firmware_version', 'registry_status']) {
      assert.ok(nodeCols.includes(col), `Missing nodes.${col}`);
    }
    const uplinkCols = db.prepare('PRAGMA table_info(uplinks)').all().map((c) => c.name);
    assert.ok(uplinkCols.includes('dev_eui'));

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => r.name);
    assert.ok(tables.includes('device_registry'));
    db.close?.();
  });

  it('provisions, activates, revokes, reactivates devices and enforces RBAC + strict mode', async () => {
    process.env.NODE_ENV = 'test';
    process.env.LORA_MASTER_KEY = TEST_KEY_HEX;
    process.env.SIM_INGEST_KEY = 'test-sim-key';
    process.env.STRICT_DEVICE_REGISTRY = 'true';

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
    const famToken = await login('family', 'sentinel-fam-2025');

    // Family gets 403 on all /api/devices endpoints
    assert.equal(
      (await fetch(`${baseUrl}/api/devices`, { headers: { Authorization: `Bearer ${famToken}` } }))
        .status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/devices`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${famToken}` },
          body: JSON.stringify({ nodeId: 'SLD-099' }),
        })
      ).status,
      403
    );

    const sendUplink = async (nodeId, seq) => {
      const enc = encryptPayload({ nodeId, vitals: { heartRate: 74, spo2: 98, tempC: 36.6 } }, TEST_KEY);
      return fetch(`${baseUrl}/api/uplink`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
        body: JSON.stringify({
          packetId: `PKT-${nodeId}-${seq}`,
          nodeId,
          seq,
          sf: 7,
          channel: 868.1,
          toaMs: 78,
          simTimeSec: seq * 10,
          gatewayId: 'GW-UAV-01',
          rssiDbm: -112,
          snrDb: 5,
          distM: 120,
          ...enc,
        }),
      });
    };

    // 1. Under STRICT_DEVICE_REGISTRY=true, unprovisioned device is rejected (403)
    const unprovRes = await sendUplink('SLD-050', 1);
    assert.equal(unprovRes.status, 403);

    // 2. Command provisions SLD-050 -> status starts 'provisioned'
    const regRes = await fetch(`${baseUrl}/api/devices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cmdToken}` },
      body: JSON.stringify({
        nodeId: 'SLD-050',
        devEui: '0016C001AABBCC50',
        callsign: 'ECHO-50',
        unit: 'SQUAD-3',
        firmwareVersion: 'v2.1.0',
      }),
    });
    assert.equal(regRes.status, 201);
    assert.equal((await regRes.json()).device.status, 'provisioned');

    // 3. First uplink succeeds and activates device ('active')
    const okUp = await sendUplink('SLD-050', 1);
    assert.equal(okUp.status, 201);
    const list1 = await (
      await fetch(`${baseUrl}/api/devices`, { headers: { Authorization: `Bearer ${cmdToken}` } })
    ).json();
    assert.equal(list1.devices[0].status, 'active');
    assert.equal(list1.devices[0].dev_eui, '0016C001AABBCC50');

    // 4. Revoke SLD-050 -> subsequent uplink blocked (403) and logged
    const revRes = await fetch(`${baseUrl}/api/devices/SLD-050`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cmdToken}` },
      body: JSON.stringify({ status: 'revoked' }),
    });
    assert.equal(revRes.status, 200);
    assert.equal((await sendUplink('SLD-050', 2)).status, 403);

    // 5. Reactivate SLD-050 -> uplink succeeds again (201)
    await fetch(`${baseUrl}/api/devices/SLD-050`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cmdToken}` },
      body: JSON.stringify({ status: 'active' }),
    });
    assert.equal((await sendUplink('SLD-050', 3)).status, 201);
  });
});
