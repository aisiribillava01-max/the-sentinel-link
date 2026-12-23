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
import { evaluateVitalsAgainstRules } from '../server/vitals.js';

const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_KEY = getMasterKeyBuffer(TEST_KEY_HEX);

describe('Vitals rules evaluation, threshold updates, auto-escalation & DB migration', () => {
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

  it('migrates legacy DB safely and seeds default vitals_rules idempotently', async () => {
    const dbFile = join(tmpdir(), `sentinel-vitals-legacy-${Date.now()}.db`);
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
      INSERT INTO nodes (node_id, callsign) VALUES ('SLD-V-1', 'CHARLIE-01');
    `);
    legacy.close();

    const first = await initDatabase(dbFile);
    first.db.close?.();
    const { db } = await initDatabase(dbFile);

    const row = db.prepare('SELECT * FROM nodes WHERE node_id = ?').get('SLD-V-1');
    assert.equal(row.callsign, 'CHARLIE-01');
    assert.equal(row.last_vitals_severity, 'NORMAL');

    const rulesCount = db.prepare('SELECT COUNT(*) AS cnt FROM vitals_rules').get().cnt;
    assert.equal(Number(rulesCount), 1);
    db.close?.();
  });

  it('classifies NORMAL, WARNING, and CRITICAL vitals accurately against rules', () => {
    const rules = {
      hr_low: 50,
      hr_high: 115,
      hr_critical_high: 145,
      spo2_low: 93,
      spo2_critical: 87,
      temp_low: 35.5,
      temp_high: 37.8,
      temp_critical: 39.0,
    };

    assert.equal(
      evaluateVitalsAgainstRules({ heartRate: 76, spo2: 98, tempC: 36.8 }, rules).severity,
      'NORMAL'
    );

    const warn = evaluateVitalsAgainstRules({ heartRate: 124, spo2: 91, tempC: 37.2 }, rules);
    assert.equal(warn.severity, 'WARNING');
    assert.equal(warn.reasons.length, 2);

    const crit = evaluateVitalsAgainstRules({ heartRate: 152, spo2: 85, tempC: 39.4 }, rules);
    assert.equal(crit.severity, 'CRITICAL');
    assert.equal(crit.reasons.length, 3);
  });

  it('evaluates encrypted uplinks, auto-escalates CRITICAL vitals, and enforces RBAC on rules/acks', async () => {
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

    // Family gets 403 on vitals rules
    const famRules = await fetch(`${baseUrl}/api/vitals/rules`, {
      headers: { Authorization: `Bearer ${famToken}` },
    });
    assert.equal(famRules.status, 403);

    // 1. Ingest WARNING vitals (non-SOS)
    const encWarn = encryptPayload(
      { nodeId: 'SLD-030', vitals: { heartRate: 128, spo2: 91, tempC: 38.0 } },
      TEST_KEY
    );
    const wRes = await (
      await fetch(`${baseUrl}/api/uplink`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
        body: JSON.stringify({
          packetId: 'PKT-VIT-1',
          nodeId: 'SLD-030',
          seq: 1,
          sf: 7,
          channel: 868.1,
          toaMs: 78,
          isAbnormal: true,
          simTimeSec: 50,
          gatewayId: 'GW-UAV-01',
          rssiDbm: -112,
          snrDb: 5,
          distM: 120,
          ...encWarn,
        }),
      })
    ).json();
    assert.equal(wRes.vitalsResult.severity, 'WARNING');
    assert.equal(wRes.vitalsResult.escalatedAlertId, null);

    // 2. Ingest CRITICAL vitals (non-SOS) -> auto-escalates medical alert
    const encCrit = encryptPayload(
      { nodeId: 'SLD-031', vitals: { heartRate: 158, spo2: 84, tempC: 39.5 } },
      TEST_KEY
    );
    const cRes = await (
      await fetch(`${baseUrl}/api/uplink`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sim-key': 'test-sim-key' },
        body: JSON.stringify({
          packetId: 'PKT-VIT-2',
          nodeId: 'SLD-031',
          seq: 1,
          sf: 7,
          channel: 868.3,
          toaMs: 78,
          isAbnormal: true,
          simTimeSec: 60,
          gatewayId: 'GW-UAV-01',
          rssiDbm: -110,
          snrDb: 7,
          distM: 100,
          ...encCrit,
        }),
      })
    ).json();
    assert.equal(cRes.vitalsResult.severity, 'CRITICAL');
    assert.equal(cRes.vitalsResult.escalatedAlertId, 'MED-PKT-VIT-2');

    // Verify alert exists in /api/sos
    const sosList = await (
      await fetch(`${baseUrl}/api/sos`, { headers: { Authorization: `Bearer ${cmdToken}` } })
    ).json();
    assert.equal(sosList.alerts[0].incident_id, 'MED-PKT-VIT-2');

    // 3. Officer acknowledges breach; command blocked with 403
    const cmdAck = await fetch(`${baseUrl}/api/vitals/breaches/2/ack`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cmdToken}` },
    });
    assert.equal(cmdAck.status, 403);

    const offAck = await fetch(`${baseUrl}/api/vitals/breaches/2/ack`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${offToken}` },
    });
    assert.equal(offAck.status, 200);
    assert.equal((await offAck.json()).breach.acknowledged_by, 'officer');

    // 4. Update rules via PUT /api/vitals/rules (invalid ordering rejected 400; valid succeeds)
    const badUpdate = await fetch(`${baseUrl}/api/vitals/rules`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${offToken}` },
      body: JSON.stringify({ hr_low: 130, hr_high: 110, hr_critical_high: 145 }),
    });
    assert.equal(badUpdate.status, 400);

    const okUpdate = await fetch(`${baseUrl}/api/vitals/rules`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cmdToken}` },
      body: JSON.stringify({ hr_high: 120, auto_sos_on_critical: false }),
    });
    assert.equal(okUpdate.status, 200);
    const updatedRules = (await okUpdate.json()).rules;
    assert.equal(updatedRules.hr_high, 120);
    assert.equal(updatedRules.auto_sos_on_critical, 0);
  });
});
