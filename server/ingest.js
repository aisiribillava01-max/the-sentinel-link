/**
 * LoRaWAN Network Server uplink ingestion and multi-gateway deduplication.
 * Stores encrypted payload once per unique packet in `uplinks` while recording
 * every hearing gateway's RF metrics in `gateway_receptions`, and tracks SOS lifecycle.
 */

import { queueFamilyRelay } from './relay.js';
import { writeAuditLog, writeSosTimeline } from './db.js';
import { restoreContactOnUplink } from './contact.js';
import { decryptPayload, getMasterKeyBuffer } from './crypto.js';
import { applyVitalsRules } from './vitals.js';
import { verifyAndSyncDeviceOnUplink } from './registry.js';

function tryExtractVitals({ ciphertext, iv, authTag }) {
  try {
    if (!process.env.LORA_MASTER_KEY) return null;
    const keyBuf = getMasterKeyBuffer();
    const payload = decryptPayload({ ciphertext, iv, authTag }, keyBuf);
    return payload?.vitals || null;
  } catch {
    return null;
  }
}

export function ingestGatewayUplink(db, uplink) {
  const {
    packetId,
    nodeId,
    devEui = null,
    callsign = null,
    unit = null,
    seq,
    sf,
    channel,
    toaMs,
    isSos = false,
    isAbnormal = false,
    incidentId = null,
    acked = false,
    attempts = 1,
    intervalSec = null,
    buffered = false,
    originSimTimeSec = null,
    forwardDelaySec = 0,
    simTimeSec = 0,
    ciphertext,
    iv,
    authTag,
    gatewayId,
    gatewayType,
    rssiDbm,
    snrDb,
    distM,
  } = uplink;

  if (!packetId || !nodeId || !gatewayId || !ciphertext || !iv || !authTag) {
    throw new Error('Missing required uplink fields');
  }

  const deviceMeta = verifyAndSyncDeviceOnUplink(db, { nodeId, devEui, callsign, unit });

  const statusLabel = isSos ? 'SOS' : isAbnormal ? 'ABNORMAL' : 'NORMAL';
  db.prepare(
    `INSERT INTO nodes (
       node_id, callsign, unit, last_sf, last_interval_sec, last_status,
       last_seen_at, last_sim_time_sec, contact_status, missed_checkins, missing_since_sec,
       dev_eui, firmware_version, registry_status
     ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?, 'ACTIVE', 0, NULL, ?, ?, ?)
     ON CONFLICT(node_id) DO UPDATE SET
       callsign = COALESCE(excluded.callsign, nodes.callsign),
       unit = COALESCE(excluded.unit, nodes.unit),
       last_sf = excluded.last_sf,
       last_interval_sec = COALESCE(excluded.last_interval_sec, nodes.last_interval_sec),
       last_status = excluded.last_status,
       last_seen_at = datetime('now'),
       last_sim_time_sec = MAX(COALESCE(nodes.last_sim_time_sec, 0), excluded.last_sim_time_sec),
       contact_status = 'ACTIVE',
       missed_checkins = 0,
       missing_since_sec = NULL,
       dev_eui = COALESCE(excluded.dev_eui, nodes.dev_eui),
       firmware_version = COALESCE(excluded.firmware_version, nodes.firmware_version),
       registry_status = excluded.registry_status`
  ).run(
    nodeId,
    deviceMeta.callsign,
    deviceMeta.unit,
    sf,
    intervalSec,
    statusLabel,
    simTimeSec,
    deviceMeta.devEui,
    deviceMeta.firmwareVersion,
    deviceMeta.registryStatus
  );

  const restoredContactIds = restoreContactOnUplink(db, { nodeId, simTimeSec });

  const existing = db
    .prepare('SELECT packet_id, acked FROM uplinks WHERE packet_id = ? OR (node_id = ? AND seq = ?)')
    .get(packetId, nodeId, seq);

  const isDuplicate = Boolean(existing);
  const canonicalPacketId = existing ? existing.packet_id : packetId;

  if (!existing) {
    db.prepare(
      `INSERT INTO uplinks (
         packet_id, node_id, seq, sf, channel, toa_ms, is_sos, is_abnormal,
         incident_id, acked, sim_time_sec, ciphertext, iv, auth_tag,
         buffered, origin_sim_time_sec, forward_delay_sec, dev_eui
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      packetId,
      nodeId,
      seq,
      sf,
      channel,
      toaMs,
      isSos ? 1 : 0,
      isAbnormal ? 1 : 0,
      incidentId,
      acked ? 1 : 0,
      simTimeSec,
      ciphertext,
      iv,
      authTag,
      buffered ? 1 : 0,
      originSimTimeSec ?? simTimeSec,
      forwardDelaySec ?? 0,
      deviceMeta.devEui
    );

    if (buffered) {
      db.prepare(
        `INSERT INTO store_forward_log (
           packet_id, node_id, gateway_id, origin_sim_time_sec, delivered_sim_time_sec, delay_sec
         ) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        canonicalPacketId,
        nodeId,
        gatewayId,
        originSimTimeSec ?? simTimeSec,
        simTimeSec,
        forwardDelaySec ?? 0
      );
      writeAuditLog(db, {
        username: 'network-server',
        role: 'system',
        action: 'STORE_AND_FORWARD_DELIVERED',
        targetType: 'uplink',
        targetId: canonicalPacketId,
        details: { nodeId, gatewayId, delaySec: forwardDelaySec ?? 0 },
      });
    }
  } else if (acked && !existing.acked) {
    db.prepare('UPDATE uplinks SET acked = 1 WHERE packet_id = ?').run(canonicalPacketId);
  }

  db.prepare(
    `INSERT OR IGNORE INTO gateway_receptions (
       packet_id, gateway_id, gateway_type, rssi_dbm, snr_db, dist_m
     ) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(canonicalPacketId, gatewayId, gatewayType || 'uav', rssiDbm, snrDb, distM ?? 0);

  let createdAlert = false;
  let updatedAlert = false;
  if (isSos && incidentId) {
    const existingAlert = db
      .prepare('SELECT id, acked, attempts FROM alerts WHERE incident_id = ?')
      .get(incidentId);
    if (!existingAlert && !isDuplicate) {
      db.prepare(
        `INSERT INTO alerts (
           incident_id, node_id, packet_id, status, acked, attempts, sim_time_sec,
           updated_at, last_gateway_id, last_rssi_dbm
         ) VALUES (?, ?, ?, 'pending', ?, ?, ?, datetime('now'), ?, ?)`
      ).run(
        incidentId,
        nodeId,
        canonicalPacketId,
        acked ? 1 : 0,
        attempts,
        simTimeSec,
        gatewayId,
        rssiDbm
      );
      createdAlert = true;

      writeSosTimeline(db, {
        incidentId,
        eventType: 'TRIGGERED',
        username: nodeId,
        role: 'node',
        details: { gatewayId, rssiDbm, sf, attempt: attempts },
      });
      if (acked) {
        writeSosTimeline(db, {
          incidentId,
          eventType: 'GATEWAY_ACKED',
          username: gatewayId,
          role: 'gateway',
          details: { attempt: attempts, rssiDbm },
        });
      }

      queueFamilyRelay(db, { incidentId, nodeId, isSos: true, isAbnormal: true });
      writeAuditLog(db, {
        username: 'network-server',
        role: 'system',
        action: 'SOS_RECEIVED',
        targetType: 'alert',
        targetId: incidentId,
        details: { nodeId, gatewayId, acked, attempts },
      });
    } else if (existingAlert) {
      const becameAcked = Boolean(acked) && !existingAlert.acked;
      const newAttempts = Math.max(Number(existingAlert.attempts || 1), Number(attempts || 1));
      db.prepare(
        `UPDATE alerts
         SET acked = MAX(acked, ?),
             attempts = ?,
             last_gateway_id = ?,
             last_rssi_dbm = ?,
             updated_at = datetime('now')
         WHERE incident_id = ?`
      ).run(acked ? 1 : 0, newAttempts, gatewayId, rssiDbm, incidentId);
      updatedAlert = true;

      if (!isDuplicate) {
        writeSosTimeline(db, {
          incidentId,
          eventType: 'RETRANSMITTED',
          username: nodeId,
          role: 'node',
          details: { gatewayId, rssiDbm, attempt: attempts },
        });
      }
      if (becameAcked) {
        writeSosTimeline(db, {
          incidentId,
          eventType: 'GATEWAY_ACKED',
          username: gatewayId,
          role: 'gateway',
          details: { attempt: newAttempts, rssiDbm },
        });
      }
    }
  } else if (!isDuplicate && isAbnormal) {
    queueFamilyRelay(db, { incidentId: `ABN-${canonicalPacketId}`, nodeId, isSos: false, isAbnormal: true });
  }

  let vitalsResult = null;
  if (!isDuplicate) {
    const decryptedVitals = tryExtractVitals({ ciphertext, iv, authTag });
    if (decryptedVitals) {
      vitalsResult = applyVitalsRules(db, {
        packetId: canonicalPacketId,
        nodeId,
        vitals: decryptedVitals,
        simTimeSec,
        isSos: Boolean(isSos),
      });
    }
  }

  const receptions = db
    .prepare('SELECT gateway_id, gateway_type, rssi_dbm, snr_db, dist_m FROM gateway_receptions WHERE packet_id = ?')
    .all(canonicalPacketId);

  return {
    packetId: canonicalPacketId,
    duplicate: isDuplicate,
    createdAlert,
    updatedAlert,
    createdSos: createdAlert,
    restoredContactIds,
    vitalsResult,
    receptions,
  };
}

export function createUplinkHandler(db, wsHub) {
  return (req, res) => {
    try {
      const result = ingestGatewayUplink(db, req.body);
      wsHub.broadcast('UPLINK_RECEIVED', {
        packetId: result.packetId,
        nodeId: req.body.nodeId,
        gatewayId: req.body.gatewayId,
        duplicate: result.duplicate,
        isSos: Boolean(req.body.isSos),
        acked: Boolean(req.body.acked),
        receptions: result.receptions,
      });
      if (result.createdAlert) {
        wsHub.broadcast('SOS_CREATED', {
          incidentId: req.body.incidentId,
          nodeId: req.body.nodeId,
        });
      } else if (result.updatedAlert) {
        const alert = db
          .prepare('SELECT * FROM alerts WHERE incident_id = ?')
          .get(req.body.incidentId);
        if (alert) wsHub.broadcast('SOS_UPDATED', alert);
      }
      if (result.restoredContactIds?.length) {
        wsHub.broadcast('CONTACT_RESTORED', {
          nodeId: req.body.nodeId,
          contactIds: result.restoredContactIds,
        });
      }
      if (result.vitalsResult && result.vitalsResult.severity !== 'NORMAL') {
        wsHub.broadcast('VITALS_BREACH', {
          nodeId: req.body.nodeId,
          packetId: result.packetId,
          ...result.vitalsResult,
        });
      }
      return res.status(201).json(result);
    } catch (err) {
      return res.status(err.status || 400).json({ error: err.message });
    }
  };
}
