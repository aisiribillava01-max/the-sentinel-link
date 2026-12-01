/**
 * Express REST API routes for authentication, LoRaWAN gateway ingestion,
 * role-gated telemetry decryption, SOS escalation, officer-gated family relays,
 * audit logging, experiment CSV loading, and live simulator commands.
 */

import { Router } from 'express';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createLoginHandler, requireAuth, requireRole } from './auth.js';
import { decryptPayload, getMasterKeyBuffer } from './crypto.js';
import { createUplinkHandler } from './ingest.js';
import { buildSanitizedFamilyUpdate, decideFamilyRelay, listFamilyMessages } from './relay.js';
import { writeAuditLog } from './db.js';

function requireSimKey(req, res, next) {
  const expected = process.env.SIM_INGEST_KEY || 'sentinel-sim-ingest-shared-key';
  const provided = req.headers['x-sim-key'];
  if (provided !== expected) {
    return res.status(401).json({ error: 'Invalid simulator ingest key' });
  }
  return next();
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',');
  return lines.slice(1).map((line) => {
    const vals = line.split(',');
    const row = {};
    headers.forEach((h, i) => {
      const raw = vals[i] ?? '';
      const num = Number(raw);
      row[h] = raw !== '' && !Number.isNaN(num) ? num : raw;
    });
    return row;
  });
}

export function createApiRouter({ db, wsHub, resultsDir }) {
  const router = Router();
  const pendingSimCommands = [];
  let latestSnapshot = null;

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'the-sentinel-link', simulatedRadio: true });
  });

  // --- Auth ---
  const loginHandler = createLoginHandler(db);
  router.post('/login', loginHandler);
  router.post('/auth/login', loginHandler);

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // --- Simulator Ingestion & Control Bridge ---
  const uplinkHandler = createUplinkHandler(db, wsHub);
  router.post('/uplink', requireSimKey, uplinkHandler);
  router.post('/ingest', requireSimKey, uplinkHandler);

  router.post('/sim/snapshot', requireSimKey, (req, res) => {
    latestSnapshot = req.body;
    wsHub.broadcastSnapshot(latestSnapshot);
    const commands = pendingSimCommands.splice(0, pendingSimCommands.length);
    res.json({ ok: true, commands });
  });

  router.get('/sim/state', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    res.json({ snapshot: latestSnapshot });
  });

  router.post('/sim/command', requireAuth, requireRole('command', 'officer'), (req, res) => {
    const cmd = req.body || {};
    if (!cmd.type) {
      return res.status(400).json({ error: 'Command type required' });
    }
    pendingSimCommands.push(cmd);
    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: `SIM_CMD_${String(cmd.type).toUpperCase()}`,
      targetType: 'simulator',
      targetId: cmd.nodeId || cmd.model || 'global',
      details: cmd,
    });
    return res.json({ queued: true, command: cmd });
  });

  router.post('/sim/sos', requireAuth, requireRole('command', 'officer'), (req, res) => {
    const { nodeId = null } = req.body || {};
    const cmd = { type: 'trigger_sos', nodeId };
    pendingSimCommands.push(cmd);
    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'SIM_CMD_TRIGGER_SOS',
      targetType: 'simulator',
      targetId: nodeId || 'random',
      details: cmd,
    });
    return res.json({ queued: true, command: cmd });
  });

  router.post('/sim/gateway', requireAuth, requireRole('command', 'officer'), (req, res) => {
    const { gatewayId, failed, uavFailed, towerFailed, redundantGateway } = req.body || {};
    const patch = { type: 'set_options' };
    if (gatewayId === 'GW-UAV-01' && typeof failed === 'boolean') patch.uavFailed = failed;
    if (gatewayId === 'GW-TOWER-01' && typeof failed === 'boolean') patch.towerFailed = failed;
    if (typeof uavFailed === 'boolean') patch.uavFailed = uavFailed;
    if (typeof towerFailed === 'boolean') patch.towerFailed = towerFailed;
    if (typeof redundantGateway === 'boolean') patch.redundantGateway = redundantGateway;
    pendingSimCommands.push(patch);
    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'SIM_CMD_GATEWAY_TOGGLE',
      targetType: 'gateway',
      targetId: gatewayId || 'all',
      details: patch,
    });
    return res.json({ queued: true, command: patch });
  });

  // --- Nodes Registry (Command & Officer) ---
  router.get('/nodes', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const nodes = db.prepare('SELECT * FROM nodes ORDER BY node_id ASC').all();
    res.json({ nodes });
  });

  // --- Decrypted Telemetry & Deduplicated Uplinks (Command & Officer only) ---
  const listPacketsHandler = (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 40, 200);
    const rows = db
      .prepare(
        `SELECT id, packet_id, node_id, seq, sf, channel, toa_ms, is_sos, is_abnormal,
                incident_id, acked, sim_time_sec, ciphertext, iv, auth_tag, received_at
         FROM uplinks
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(limit);

    const recStmt = db.prepare(
      'SELECT gateway_id, gateway_type, rssi_dbm, snr_db, dist_m FROM gateway_receptions WHERE packet_id = ?'
    );
    const keyBuf = getMasterKeyBuffer();
    const enriched = rows.map((p) => {
      let decrypted = null;
      try {
        decrypted = decryptPayload(
          { ciphertext: p.ciphertext, iv: p.iv, authTag: p.auth_tag },
          keyBuf
        );
      } catch {
        decrypted = { error: 'Decryption failed' };
      }
      return {
        ...p,
        receptions: recStmt.all(p.packet_id),
        decrypted,
        sanitized: buildSanitizedFamilyUpdate({
          nodeId: p.node_id,
          isSos: Boolean(p.is_sos),
          isAbnormal: Boolean(p.is_abnormal),
        }),
      };
    });

    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'TELEMETRY_DECRYPT_VIEW',
      targetType: 'uplinks',
      details: { count: enriched.length },
    });

    res.json({ packets: enriched, uplinks: enriched });
  };
  router.get('/packets', requireAuth, requireRole('command', 'officer'), listPacketsHandler);
  router.get('/uplinks', requireAuth, requireRole('command', 'officer'), listPacketsHandler);

  // --- SOS Alerts Queue ---
  router.get('/sos', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const rows = db.prepare('SELECT * FROM alerts ORDER BY id DESC LIMIT 100').all();
    res.json({ sosEvents: rows, alerts: rows });
  });

  router.post('/sos/:id/decision', requireAuth, requireRole('officer'), (req, res) => {
    const { decision, note } = req.body || {};
    if (!['approved', 'rejected', 'resolved'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approved, rejected, or resolved' });
    }
    const existing = db.prepare('SELECT * FROM alerts WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'SOS alert not found' });
    }
    db.prepare(
      `UPDATE alerts
       SET status = ?, decided_by = ?, decision_note = ?, decided_at = datetime('now')
       WHERE id = ?`
    ).run(decision, req.user.username, note || null, req.params.id);

    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: `SOS_${decision.toUpperCase()}`,
      targetType: 'alert',
      targetId: existing.incident_id,
      details: { nodeId: existing.node_id, note: note || null },
    });

    const updated = db.prepare('SELECT * FROM alerts WHERE id = ?').get(req.params.id);
    wsHub.broadcast('SOS_UPDATED', updated);
    return res.json({ sosEvent: updated, alert: updated });
  });

  // --- Sanitized Family Relay ---
  router.get('/family/messages', requireAuth, (req, res) => {
    const messages = listFamilyMessages(db, req.user.role);
    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'FAMILY_MESSAGES_VIEW',
      targetType: 'messages',
      details: { count: messages.length },
    });
    res.json({ messages });
  });

  router.post('/family/messages/:id/decision', requireAuth, requireRole('officer'), (req, res) => {
    const { decision } = req.body || {};
    try {
      const updated = decideFamilyRelay(db, {
        messageId: Number(req.params.id),
        decision,
        officerUser: req.user,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Family message not found' });
      }
      if (decision === 'approved') {
        wsHub.broadcast(
          'FAMILY_MESSAGE_RELEASED',
          {
            id: updated.id,
            soldier_label: updated.soldier_label,
            status_code: updated.status_code,
            message_text: updated.message_text,
            approved_at: updated.approved_at,
          },
          { roles: ['family', 'officer', 'command'] }
        );
      } else {
        wsHub.broadcast('FAMILY_MESSAGE_UPDATED', updated, { roles: ['officer', 'command'] });
      }
      return res.json({ message: updated });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  // --- Audit Log ---
  router.get('/audit', requireAuth, requireRole('command', 'officer'), (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 80, 300);
    const logs = db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
    res.json({ logs });
  });

  // --- Batch Experiment CSV Results (strictly CSV files in results/) ---
  router.get('/experiments', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    if (!existsSync(resultsDir)) {
      return res.json({ available: false, files: {} });
    }
    const files = {};
    for (const name of readdirSync(resultsDir)) {
      if (name.endsWith('.csv')) {
        files[name] = parseCsv(readFileSync(join(resultsDir, name), 'utf8'));
      }
    }
    return res.json({ available: Object.keys(files).length > 0, files });
  });

  return router;
}
