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
import {
  buildSanitizedFamilyUpdate,
  decideFamilyRelay,
  getSoldierRealName,
  listFamilyMessages,
  sendReassuranceRelay,
} from './relay.js';
import { writeAuditLog, writeSosTimeline } from './db.js';
import { evaluateMissingContacts, decideMissingContact } from './contact.js';
import { getActiveVitalsRules, updateVitalsRules } from './vitals.js';
import { listRegisteredDevices, registerDevice, updateDevice } from './registry.js';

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
    if (typeof latestSnapshot?.simTimeSec === 'number') {
      const { newlyMissing } = evaluateMissingContacts(db, {
        currentSimTimeSec: latestSnapshot.simTimeSec,
      });
      for (const mc of newlyMissing) {
        wsHub.broadcast('CONTACT_MISSING', mc);
      }
    }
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

  router.post('/sim/node-silence', requireAuth, requireRole('command', 'officer'), (req, res) => {
    const { nodeId, silent = true } = req.body || {};
    if (!nodeId) {
      return res.status(400).json({ error: 'nodeId is required' });
    }
    const cmd = { type: 'set_node_silent', nodeId, silent: Boolean(silent) };
    pendingSimCommands.push(cmd);
    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: silent ? 'SIM_CMD_NODE_SILENCED' : 'SIM_CMD_NODE_RESTORED',
      targetType: 'node',
      targetId: nodeId,
      details: cmd,
    });
    return res.json({ queued: true, command: cmd });
  });

  router.post('/sim/abnormal', requireAuth, requireRole('command', 'officer'), (req, res) => {
    const { nodeId = null } = req.body || {};
    const cmd = { type: 'trigger_abnormal', nodeId };
    pendingSimCommands.push(cmd);
    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'SIM_CMD_TRIGGER_ABNORMAL',
      targetType: 'simulator',
      targetId: nodeId || 'random',
      details: cmd,
    });
    return res.json({ queued: true, command: cmd });
  });

  // --- Nodes & Device Registry (Command & Officer) ---
  router.get('/nodes', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const nodes = db.prepare('SELECT * FROM nodes ORDER BY node_id ASC').all();
    res.json({ nodes });
  });

  router.get('/devices', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const devices = listRegisteredDevices(db);
    res.json({ devices });
  });

  router.post('/devices', requireAuth, requireRole('command', 'officer'), (req, res) => {
    try {
      const device = registerDevice(db, req.body || {}, req.user);
      wsHub.broadcast('DEVICE_REGISTRY_UPDATED', device);
      return res.status(201).json({ device });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  router.patch('/devices/:nodeId', requireAuth, requireRole('command', 'officer'), (req, res) => {
    try {
      const updated = updateDevice(db, req.params.nodeId, req.body || {}, req.user);
      if (!updated) {
        return res.status(404).json({ error: 'Device not found in registry' });
      }
      wsHub.broadcast('DEVICE_REGISTRY_UPDATED', updated);
      return res.json({ device: updated });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  // --- Decrypted Telemetry & Deduplicated Uplinks (Command & Officer only) ---
  const listPacketsHandler = (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 40, 200);
    const rows = db
      .prepare(
        `SELECT id, packet_id, node_id, seq, sf, channel, toa_ms, is_sos, is_abnormal,
                incident_id, acked, sim_time_sec, ciphertext, iv, auth_tag, received_at,
                buffered, origin_sim_time_sec, forward_delay_sec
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

  // --- SOS Alerts Queue & Lifecycle ---
  const VALID_SOS_TRANSITIONS = {
    pending: ['approved', 'rejected'],
    approved: ['resolved'],
    rejected: [],
    resolved: [],
  };

  router.get('/sos', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const rows = db.prepare('SELECT * FROM alerts ORDER BY id DESC LIMIT 100').all();
    const timelineStmt = db.prepare(
      'SELECT id, event_type, actor_username, actor_role, details, created_at FROM sos_timeline WHERE incident_id = ? ORDER BY id ASC'
    );
    const enriched = rows.map((row) => ({
      ...row,
      timeline: timelineStmt.all(row.incident_id),
    }));
    res.json({ sosEvents: enriched, alerts: enriched });
  });

  router.get('/sos/:id', requireAuth, requireRole('command', 'officer'), (req, res) => {
    const row = db
      .prepare('SELECT * FROM alerts WHERE id = ? OR incident_id = ?')
      .get(req.params.id, req.params.id);
    if (!row) {
      return res.status(404).json({ error: 'SOS alert not found' });
    }
    const timeline = db
      .prepare(
        'SELECT id, event_type, actor_username, actor_role, details, created_at FROM sos_timeline WHERE incident_id = ? ORDER BY id ASC'
      )
      .all(row.incident_id);
    return res.json({ sosEvent: { ...row, timeline }, alert: { ...row, timeline } });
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

    const allowedNext = VALID_SOS_TRANSITIONS[existing.status] || [];
    if (!allowedNext.includes(decision)) {
      return res.status(409).json({
        error: `Invalid SOS transition from '${existing.status}' to '${decision}'`,
      });
    }

    if (decision === 'resolved') {
      db.prepare(
        `UPDATE alerts
         SET status = 'resolved',
             resolved_by = ?,
             resolution_note = ?,
             resolved_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(req.user.username, note || null, req.params.id);

      const openForNode = db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM alerts WHERE node_id = ? AND status IN ('pending', 'approved')"
        )
        .get(existing.node_id);
      if (!openForNode || Number(openForNode.cnt) === 0) {
        db.prepare("UPDATE nodes SET last_status = 'NORMAL' WHERE node_id = ?").run(
          existing.node_id
        );
      }

      pendingSimCommands.push({
        type: 'resolve_sos',
        nodeId: existing.node_id,
        incidentId: existing.incident_id,
      });
    } else {
      db.prepare(
        `UPDATE alerts
         SET status = ?,
             decided_by = ?,
             decision_note = ?,
             decided_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(decision, req.user.username, note || null, req.params.id);

      if (decision === 'rejected') {
        pendingSimCommands.push({
          type: 'resolve_sos',
          nodeId: existing.node_id,
          incidentId: existing.incident_id,
        });
      }
    }

    writeSosTimeline(db, {
      incidentId: existing.incident_id,
      eventType: decision.toUpperCase(),
      username: req.user.username,
      role: req.user.role,
      details: { note: note || null },
    });

    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: `SOS_${decision.toUpperCase()}`,
      targetType: 'alert',
      targetId: existing.incident_id,
      details: { nodeId: existing.node_id, note: note || null },
    });

    const updated = db.prepare('SELECT * FROM alerts WHERE id = ?').get(req.params.id);
    const timeline = db
      .prepare(
        'SELECT id, event_type, actor_username, actor_role, details, created_at FROM sos_timeline WHERE incident_id = ? ORDER BY id ASC'
      )
      .all(existing.incident_id);
    const enriched = { ...updated, timeline };
    wsHub.broadcast('SOS_UPDATED', enriched);
    return res.json({ sosEvent: enriched, alert: enriched });
  });

  // --- Missing Contact Tracking ---
  router.get('/contacts/missing', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const missingContacts = db
      .prepare('SELECT * FROM missing_contacts ORDER BY id DESC LIMIT 100')
      .all();
    const missingNodes = db
      .prepare("SELECT * FROM nodes WHERE contact_status = 'MISSING' ORDER BY node_id ASC")
      .all();
    res.json({ missingContacts, missingNodes });
  });

  router.post('/contacts/missing/:id/decision', requireAuth, requireRole('officer'), (req, res) => {
    const { decision, note } = req.body || {};
    try {
      const updated = decideMissingContact(db, {
        contactRowId: Number(req.params.id),
        decision,
        note,
        officerUser: req.user,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Missing contact record not found' });
      }
      wsHub.broadcast('CONTACT_UPDATED', updated);
      return res.json({ missingContact: updated });
    } catch (err) {
      const status = err.message.startsWith('Decision') ? 400 : 409;
      return res.status(status).json({ error: err.message });
    }
  });

  // --- Vitals Rules & Breaches ---
  router.get('/vitals/rules', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const rules = getActiveVitalsRules(db);
    const breaches = db
      .prepare('SELECT * FROM vitals_breaches ORDER BY id DESC LIMIT 50')
      .all();
    res.json({ rules, breaches });
  });

  router.put('/vitals/rules', requireAuth, requireRole('command', 'officer'), (req, res) => {
    try {
      const updated = updateVitalsRules(db, req.body || {}, req.user);
      wsHub.broadcast('VITALS_RULES_UPDATED', updated);
      return res.json({ rules: updated });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  router.post('/vitals/breaches/:id/ack', requireAuth, requireRole('officer'), (req, res) => {
    const existing = db.prepare('SELECT * FROM vitals_breaches WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Vitals breach not found' });
    }
    db.prepare('UPDATE vitals_breaches SET acknowledged_by = ? WHERE id = ?').run(
      req.user.username,
      req.params.id
    );
    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'VITALS_BREACH_ACKED',
      targetType: 'vitals_breach',
      targetId: String(req.params.id),
      details: { nodeId: existing.node_id, severity: existing.severity },
    });
    const updated = db.prepare('SELECT * FROM vitals_breaches WHERE id = ?').get(req.params.id);
    return res.json({ breach: updated });
  });

  // --- Store-and-Forward Delivery Log ---
  router.get('/store-forward', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const events = db
      .prepare('SELECT * FROM store_forward_log ORDER BY id DESC LIMIT 100')
      .all();
    const stats = db
      .prepare(
        'SELECT COUNT(*) AS totalForwarded, COALESCE(AVG(delay_sec), 0) AS avgDelaySec FROM store_forward_log'
      )
      .get();
    res.json({
      events,
      totalForwarded: Number(stats?.totalForwarded || 0),
      avgDelaySec: Number(Number(stats?.avgDelaySec || 0).toFixed(2)),
      liveBufferedQueueSize: latestSnapshot?.metrics?.bufferedQueueSize || 0,
    });
  });

  // --- Sanitized Family Relay ---
  router.get('/family/messages', requireAuth, (req, res) => {
    const messages = listFamilyMessages(db, req.user.role, req.user);
    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'FAMILY_MESSAGES_VIEW',
      targetType: 'messages',
      details: { count: messages.length },
    });
    res.json({ messages });
  });

  router.post('/family/messages/send', requireAuth, requireRole('officer'), (req, res) => {
    const { nodeId, messageText } = req.body || {};
    if (!nodeId) {
      return res.status(400).json({ error: 'nodeId is required' });
    }
    const created = sendReassuranceRelay(db, {
      nodeId,
      officerUser: req.user,
      customMessage: messageText || null,
    });
    wsHub.broadcast(
      'FAMILY_MESSAGE_RELEASED',
      {
        id: created.id,
        soldier_label: created.soldier_label,
        soldier_name: created.soldier_name || getSoldierRealName(created.node_id),
        status_code: created.status_code,
        message_text: created.message_text,
        approved_at: created.approved_at,
      },
      { roles: ['family', 'officer', 'command'], targetNodeId: created.node_id }
    );
    return res.status(201).json({ message: created });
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
            soldier_name: updated.soldier_name || getSoldierRealName(updated.node_id),
            status_code: updated.status_code,
            message_text: updated.message_text,
            approved_at: updated.approved_at,
          },
          { roles: ['family', 'officer', 'command'], targetNodeId: updated.node_id }
        );
      } else {
        wsHub.broadcast('FAMILY_MESSAGE_UPDATED', updated, { roles: ['officer', 'command'] });
      }
      return res.json({ message: updated });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  // --- Rescue Team Assignments ---
  router.get('/rescue', requireAuth, requireRole('command', 'officer'), (_req, res) => {
    const rescueAssignments = db
      .prepare('SELECT * FROM rescue_assignments ORDER BY id DESC LIMIT 100')
      .all();
    res.json({ rescueAssignments });
  });

  router.post('/rescue/dispatch', requireAuth, requireRole('officer'), (req, res) => {
    const {
      targetNodeId,
      rescueNodeId,
      rescueCallsign,
      distanceM = null,
      incidentId = null,
      conditionSummary = null,
    } = req.body || {};

    if (!targetNodeId || !rescueNodeId) {
      return res.status(400).json({ error: 'targetNodeId and rescueNodeId are required' });
    }
    if (targetNodeId === rescueNodeId) {
      return res.status(400).json({ error: 'A soldier cannot be assigned as their own rescue team' });
    }

    const label = rescueCallsign || rescueNodeId;
    const result = db
      .prepare(
        `INSERT INTO rescue_assignments (
           target_node_id, incident_id, rescue_node_id, rescue_callsign,
           distance_m, condition_summary, assigned_by, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'dispatched')`
      )
      .run(
        targetNodeId,
        incidentId || null,
        rescueNodeId,
        label,
        distanceM != null ? Number(distanceM) : null,
        conditionSummary || null,
        req.user.username
      );

    if (incidentId) {
      writeSosTimeline(db, {
        incidentId,
        eventType: 'RESCUE_DISPATCHED',
        username: req.user.username,
        role: req.user.role,
        details: { rescueNodeId, rescueCallsign: label, distanceM },
      });
    }

    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'RESCUE_TEAM_DISPATCHED',
      targetType: 'rescue',
      targetId: targetNodeId,
      details: { rescueNodeId, rescueCallsign: label, distanceM, incidentId },
    });

    const created = db
      .prepare('SELECT * FROM rescue_assignments WHERE id = ?')
      .get(Number(result.lastInsertRowid));
    wsHub.broadcast('RESCUE_DISPATCHED', created, { roles: ['command', 'officer'] });
    return res.status(201).json({ rescue: created });
  });

  router.post('/rescue/:id/complete', requireAuth, requireRole('officer'), (req, res) => {
    const existing = db.prepare('SELECT * FROM rescue_assignments WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Rescue assignment not found' });
    }
    db.prepare(
      "UPDATE rescue_assignments SET status = 'completed', completed_at = datetime('now') WHERE id = ?"
    ).run(req.params.id);

    writeAuditLog(db, {
      username: req.user.username,
      role: req.user.role,
      action: 'RESCUE_TEAM_COMPLETED',
      targetType: 'rescue',
      targetId: existing.target_node_id,
      details: { rescueId: existing.id, rescueNodeId: existing.rescue_node_id },
    });

    const updated = db.prepare('SELECT * FROM rescue_assignments WHERE id = ?').get(req.params.id);
    wsHub.broadcast('RESCUE_UPDATED', updated, { roles: ['command', 'officer'] });
    return res.json({ rescue: updated });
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
