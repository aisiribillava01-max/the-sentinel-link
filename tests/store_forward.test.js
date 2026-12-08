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
import { createSimulation } from '../sim/core.js';

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_KEY = getMasterKeyBuffer(TEST_KEY_HEX);

describe('Store-and-forward buffering, recovery flush, API & DB migration', () => {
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

  it('migrates legacy uplinks table safely without losing existing packet rows', async () => {
    const dbFile = join(tmpdir(), `sentinel-sf-legacy-${Date.now()}.db`);
    tempFiles.push(dbFile);

    const legacy = new DatabaseSync(dbFile);
    legacy.exec(`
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
      INSERT INTO uplinks (packet_id, node_id, seq, sf, channel, toa_ms, sim_time_sec, ciphertext, iv, auth_tag)
        VALUES ('PKT-SF-OLD', 'SLD-001', 1, 7, 868.1, 78, 50, 'ct', 'iv', 'tag');
    `);
    legacy.close();

    const { db } = await initDatabase(dbFile);
    const oldRow = db.prepare('SELECT * FROM uplinks WHERE packet_id = ?').get('PKT-SF-OLD');
    assert.equal(oldRow.node_id, 'SLD-001');
    assert.equal(oldRow.buffered, 0);

    const uplinkCols = db.prepare('PRAGMA table_info(uplinks)').all().map((c) => c.name);
    for (const col of ['buffered', 'origin_sim_time_sec', 'forward_delay_sec']) {
      assert.ok(uplinkCols.includes(col), `Missing migrated column uplinks.${col}`);
    }
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => r.name);
    assert.ok(tables.includes('store_forward_log'));
    db.close?.();
  });

  it('buffers undelivered packets during outage and flushes them in order on gateway recovery', () => {
    const deliveredLog = [];
    const sim = createSimulation({
      seed: 555,
      numNodes: 1,
      durationSec: 5000,
      intervalSec: 600,
      uavModel: 'static',
      uavFailed: true,
      storeAndForward: true,
      storeAndForwardMaxBuffer: 3,
      onPacketResolved: ({ packet, delivered }) => {
        if (delivered) {
          deliveredLog.push({
            seq: packet.seq,
            forwarded: Boolean(packet.forwardedFromBuffer),
            delay: packet.forwardDelaySec || 0,
          });
        }
      },
    });

    sim.nodes[0].mover.x = 100;
    sim.nodes[0].mover.y = 500;

    // Advance 2400s while UAV is failed -> node buffers packets (capped at 3)
    sim.step(2400);
    assert.equal(deliveredLog.length, 0);
    assert.equal(sim.nodes[0].sfBuffer.length, 3);
    assert.ok(sim.getMetrics().bufferedPackets >= 3);

    // Restore UAV and advance past next 600s check-in -> live packet + 3 buffered packets flush
    sim.setRuntimeOptions({ uavFailed: false });
    sim.step(700);

    assert.equal(sim.nodes[0].sfBuffer.length, 0);
    assert.equal(sim.getMetrics().forwardedPackets, 3);
    const forwarded = deliveredLog.filter((d) => d.forwarded);
    assert.equal(forwarded.length, 3);
    assert.ok(forwarded[0].delay > 0);
    assert.ok(forwarded[0].seq < forwarded[1].seq && forwarded[1].seq < forwarded[2].seq);
  });

  it('persists store-and-forward deliveries and enforces RBAC on GET /api/store-forward', async () => {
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
    const famToken = await login('family', 'sentinel-fam-2025');

    const enc = encryptPayload({ nodeId: 'SLD-040', vitals: { heartRate: 78, spo2: 98, tempC: 36.7 } }, TEST_KEY);
    const upRes = await fetch(`${baseUrl}/api/uplink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
      body: JSON.stringify({
        packetId: 'PKT-BUF-1',
        nodeId: 'SLD-040',
        seq: 1,
        sf: 8,
        channel: 868.1,
        toaMs: 140,
        buffered: true,
        originSimTimeSec: 120,
        forwardDelaySec: 180,
        simTimeSec: 300,
        gatewayId: 'GW-UAV-01',
        rssiDbm: -115,
        snrDb: 2,
        distM: 150,
        ...enc,
      }),
    });
    assert.equal(upRes.status, 201);

    const famRes = await fetch(`${baseUrl}/api/store-forward`, {
      headers: { Authorization: `Bearer ${famToken}` },
    });
    assert.equal(famRes.status, 403);

    const sfRes = await (
      await fetch(`${baseUrl}/api/store-forward`, {
        headers: { Authorization: `Bearer ${cmdToken}` },
      })
    ).json();
    assert.equal(sfRes.totalForwarded, 1);
    assert.equal(sfRes.avgDelaySec, 180);
    assert.equal(sfRes.events[0].packet_id, 'PKT-BUF-1');
  });
});
