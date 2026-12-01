/**
 * LoRaWAN Network Server uplink ingestion and multi-gateway deduplication.
 * Stores encrypted payload once per unique packet in `uplinks` while recording
 * every hearing gateway's RF metrics in `gateway_receptions`.
 */

import { queueFamilyRelay } from './relay.js';
import { writeAuditLog } from './db.js';

export function ingestGatewayUplink(db, uplink) {
  const {
    packetId,
    nodeId,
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

  const statusLabel = isSos ? 'SOS' : isAbnormal ? 'ABNORMAL' : 'NORMAL';
  db.prepare(
    `INSERT INTO nodes (node_id, callsign, unit, last_sf, last_interval_sec, last_status, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(node_id) DO UPDATE SET
       callsign = COALESCE(excluded.callsign, nodes.callsign),
       unit = COALESCE(excluded.unit, nodes.unit),
       last_sf = excluded.last_sf,
       last_interval_sec = COALESCE(excluded.last_interval_sec, nodes.last_interval_sec),
       last_status = excluded.last_status,
       last_seen_at = datetime('now')`
  ).run(nodeId, callsign, unit, sf, intervalSec, statusLabel);

  const existing = db
    .prepare('SELECT packet_id, acked FROM uplinks WHERE packet_id = ? OR (node_id = ? AND seq = ?)')
    .get(packetId, nodeId, seq);

  const isDuplicate = Boolean(existing);
  const canonicalPacketId = existing ? existing.packet_id : packetId;

  if (!existing) {
    db.prepare(
      `INSERT INTO uplinks (
         packet_id, node_id, seq, sf, channel, toa_ms, is_sos, is_abnormal,
         incident_id, acked, sim_time_sec, ciphertext, iv, auth_tag
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
      authTag
    );
  } else if (acked && !existing.acked) {
    db.prepare('UPDATE uplinks SET acked = 1 WHERE packet_id = ?').run(canonicalPacketId);
  }

  db.prepare(
    `INSERT OR IGNORE INTO gateway_receptions (
       packet_id, gateway_id, gateway_type, rssi_dbm, snr_db, dist_m
     ) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(canonicalPacketId, gatewayId, gatewayType || 'uav', rssiDbm, snrDb, distM ?? 0);

  let createdAlert = false;
  if (!isDuplicate && isSos && incidentId) {
    const existingAlert = db
      .prepare('SELECT id FROM alerts WHERE incident_id = ?')
      .get(incidentId);
    if (!existingAlert) {
      db.prepare(
        `INSERT INTO alerts (incident_id, node_id, packet_id, status, acked, attempts, sim_time_sec)
         VALUES (?, ?, ?, 'pending', ?, ?, ?)`
      ).run(incidentId, nodeId, canonicalPacketId, acked ? 1 : 0, attempts, simTimeSec);
      createdAlert = true;

      queueFamilyRelay(db, { incidentId, nodeId, isSos: true, isAbnormal: true });
      writeAuditLog(db, {
        username: 'network-server',
        role: 'system',
        action: 'SOS_RECEIVED',
        targetType: 'alert',
        targetId: incidentId,
        details: { nodeId, gatewayId, acked, attempts },
      });
    } else {
      db.prepare(
        'UPDATE alerts SET acked = MAX(acked, ?), attempts = MAX(attempts, ?) WHERE incident_id = ?'
      ).run(acked ? 1 : 0, attempts, incidentId);
    }
  } else if (!isDuplicate && isAbnormal) {
    queueFamilyRelay(db, { incidentId: `ABN-${canonicalPacketId}`, nodeId, isSos: false, isAbnormal: true });
  }

  const receptions = db
    .prepare('SELECT gateway_id, gateway_type, rssi_dbm, snr_db, dist_m FROM gateway_receptions WHERE packet_id = ?')
    .all(canonicalPacketId);

  return {
    packetId: canonicalPacketId,
    duplicate: isDuplicate,
    createdAlert,
    createdSos: createdAlert,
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
      }
      return res.status(201).json(result);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  };
}
