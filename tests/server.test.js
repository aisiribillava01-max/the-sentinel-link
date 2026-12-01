import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encryptPayload, decryptPayload, getMasterKeyBuffer } from '../server/crypto.js';
import { initDatabase } from '../server/db.js';
import { authenticateUser, verifyToken } from '../server/auth.js';
import { ingestGatewayUplink } from '../server/ingest.js';
import { buildSanitizedFamilyUpdate, decideFamilyRelay, listFamilyMessages } from '../server/relay.js';

const TEST_KEY = getMasterKeyBuffer(
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
);

describe('server/crypto.js', () => {
  it('encrypts and decrypts payloads with AES-256-GCM and rejects wrong key or tampered tag', () => {
    const sample = { nodeId: 'SLD-001', x: 102.4, y: 450.1, vitals: { heartRate: 78, spo2: 98 } };
    const env = encryptPayload(sample, TEST_KEY);
    assert.ok(env.ciphertext && env.iv && env.authTag);
    assert.ok(!env.ciphertext.includes('SLD-001'));

    const plain = decryptPayload(env, TEST_KEY);
    assert.deepEqual(plain, sample);

    const wrongKey = getMasterKeyBuffer(
      'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210'
    );
    assert.throws(() => decryptPayload(env, wrongKey));

    const tampered = { ...env, authTag: Buffer.alloc(16, 0).toString('base64') };
    assert.throws(() => decryptPayload(tampered, TEST_KEY));
  });
});

describe('server/db.js & server/auth.js', () => {
  it('creates all 7 schema tables and seeds command, officer, and family users with JWT auth', async () => {
    const { db } = await initDatabase(':memory:');
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name);

    for (const expected of ['nodes', 'uplinks', 'gateway_receptions', 'alerts', 'messages', 'users', 'audit_log']) {
      assert.ok(tables.includes(expected), `Missing table ${expected}`);
    }

    const cmd = authenticateUser(db, 'command', 'sentinel-cmd-2025');
    const off = authenticateUser(db, 'officer', 'sentinel-off-2025');
    const fam = authenticateUser(db, 'family', 'sentinel-fam-2025');
    assert.equal(verifyToken(cmd.token).role, 'command');
    assert.equal(verifyToken(off.token).role, 'officer');
    assert.equal(verifyToken(fam.token).role, 'family');
    assert.equal(authenticateUser(db, 'command', 'wrong-pass'), null);
  });
});

describe('server/ingest.js deduplication & server/relay.js family gate', () => {
  it('stores multi-gateway uplink once in uplinks and records all gateway receptions', async () => {
    const { db } = await initDatabase(':memory:');
    const enc = encryptPayload({ nodeId: 'SLD-002', x: 88, y: 780 }, TEST_KEY);

    const uavRes = ingestGatewayUplink(db, {
      packetId: 'PKT-100',
      nodeId: 'SLD-002',
      callsign: 'BRAVO-01',
      unit: 'SQUAD-2',
      seq: 5,
      sf: 8,
      channel: 868.1,
      toaMs: 140,
      isSos: true,
      incidentId: 'SOS-0001',
      acked: true,
      simTimeSec: 120,
      gatewayId: 'GW-UAV-01',
      gatewayType: 'uav',
      rssiDbm: -118,
      snrDb: -1,
      distM: 180,
      ...enc,
    });
    assert.equal(uavRes.duplicate, false);

    const towerRes = ingestGatewayUplink(db, {
      packetId: 'PKT-100',
      nodeId: 'SLD-002',
      seq: 5,
      sf: 8,
      channel: 868.1,
      toaMs: 140,
      isSos: true,
      incidentId: 'SOS-0001',
      acked: true,
      simTimeSec: 120,
      gatewayId: 'GW-TOWER-01',
      gatewayType: 'tower',
      rssiDbm: -112,
      snrDb: 5,
      distM: 90,
      ...enc,
    });
    assert.equal(towerRes.duplicate, true);
    assert.equal(towerRes.receptions.length, 2);

    const uplinkCount = db.prepare('SELECT COUNT(*) AS cnt FROM uplinks').get().cnt;
    const recCount = db.prepare('SELECT COUNT(*) AS cnt FROM gateway_receptions').get().cnt;
    const nodeRow = db.prepare('SELECT * FROM nodes WHERE node_id = ?').get('SLD-002');
    const alertRow = db.prepare('SELECT * FROM alerts WHERE incident_id = ?').get('SOS-0001');
    assert.equal(Number(uplinkCount), 1);
    assert.equal(Number(recCount), 2);
    assert.equal(nodeRow.last_status, 'SOS');
    assert.equal(alertRow.node_id, 'SLD-002');
  });

  it('sanitizes family messages (no GPS/unit/mission/vitals) and holds until officer approves', async () => {
    const sanitized = buildSanitizedFamilyUpdate({ nodeId: 'SLD-005', isSos: true, isAbnormal: true });
    const serialized = JSON.stringify(sanitized);
    assert.ok(!serialized.includes('heartRate'));
    assert.ok(!serialized.includes('SQUAD'));
    assert.ok(!serialized.includes('PERIMETER'));

    const { db } = await initDatabase(':memory:');
    const enc = encryptPayload({ nodeId: 'SLD-005', x: 50, y: 200, unit: 'SQUAD-1' }, TEST_KEY);
    ingestGatewayUplink(db, {
      packetId: 'PKT-200',
      nodeId: 'SLD-005',
      seq: 1,
      sf: 7,
      channel: 868.3,
      toaMs: 78,
      isSos: true,
      incidentId: 'SOS-0009',
      simTimeSec: 60,
      gatewayId: 'GW-UAV-01',
      rssiDbm: -110,
      snrDb: 7,
      ...enc,
    });

    assert.equal(listFamilyMessages(db, 'family').length, 0);
    const officerPending = listFamilyMessages(db, 'officer');
    assert.equal(officerPending.length, 1);
    assert.equal(officerPending[0].approval_status, 'pending');

    decideFamilyRelay(db, {
      messageId: officerPending[0].id,
      decision: 'approved',
      officerUser: { username: 'officer', role: 'officer' },
    });

    const famVisible = listFamilyMessages(db, 'family');
    assert.equal(famVisible.length, 1);
    assert.equal(famVisible[0].soldier_label, 'Personnel #005');
    assert.equal(famVisible[0].x, undefined);
    assert.equal(famVisible[0].node_id, undefined);
  });
});
