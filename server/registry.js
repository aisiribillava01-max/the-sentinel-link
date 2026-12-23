/**
 * LoRaWAN Device Registry: DevEUI provisioning, soldier/unit binding,
 * firmware tracking, and immediate device revocation enforcement on ingest.
 */

import { writeAuditLog } from './db.js';

export function deriveDefaultDevEui(nodeId) {
  const digits = String(nodeId || '001').replace(/[^0-9]/g, '') || '1';
  return `0016C001${digits.padStart(8, '0')}`.slice(0, 16).toUpperCase();
}

export function listRegisteredDevices(db) {
  return db
    .prepare(
      `SELECT d.*, n.last_sf, n.last_interval_sec, n.last_status,
              n.contact_status, n.last_vitals_severity, n.last_seen_at
       FROM device_registry d
       LEFT JOIN nodes n ON n.node_id = d.node_id
       ORDER BY d.node_id ASC`
    )
    .all();
}

export function registerDevice(
  db,
  { nodeId, devEui, callsign = null, unit = null, soldierName = null, firmwareVersion = 'v1.0.0' },
  actorUser
) {
  if (!nodeId || typeof nodeId !== 'string') {
    throw new Error('nodeId is required');
  }
  const normalizedEui = (devEui || deriveDefaultDevEui(nodeId)).trim().toUpperCase();
  if (!/^[0-9A-F]{16}$/.test(normalizedEui)) {
    throw new Error('devEui must be a 16-character hex string');
  }

  const existing = db
    .prepare('SELECT id FROM device_registry WHERE node_id = ? OR dev_eui = ?')
    .get(nodeId, normalizedEui);
  if (existing) {
    throw new Error(`Device ${nodeId} or DevEUI ${normalizedEui} already registered`);
  }

  db.prepare(
    `INSERT INTO device_registry (
       dev_eui, node_id, callsign, unit, soldier_name, firmware_version, registered_by, status, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'provisioned', datetime('now'))`
  ).run(
    normalizedEui,
    nodeId,
    callsign,
    unit,
    soldierName,
    firmwareVersion,
    actorUser.username
  );

  db.prepare(
    `INSERT INTO nodes (node_id, callsign, unit, dev_eui, firmware_version, registry_status)
     VALUES (?, ?, ?, ?, ?, 'provisioned')
     ON CONFLICT(node_id) DO UPDATE SET
       callsign = COALESCE(excluded.callsign, nodes.callsign),
       unit = COALESCE(excluded.unit, nodes.unit),
       dev_eui = excluded.dev_eui,
       firmware_version = excluded.firmware_version,
       registry_status = 'provisioned'`
  ).run(nodeId, callsign, unit, normalizedEui, firmwareVersion);

  writeAuditLog(db, {
    username: actorUser.username,
    role: actorUser.role,
    action: 'DEVICE_REGISTERED',
    targetType: 'device',
    targetId: nodeId,
    details: { devEui: normalizedEui, unit, firmwareVersion },
  });

  return db.prepare('SELECT * FROM device_registry WHERE node_id = ?').get(nodeId);
}

export function updateDevice(db, nodeId, patch, actorUser) {
  const existing = db.prepare('SELECT * FROM device_registry WHERE node_id = ?').get(nodeId);
  if (!existing) return null;

  const nextStatus = patch.status ?? existing.status;
  if (!['provisioned', 'active', 'revoked'].includes(nextStatus)) {
    throw new Error('Device status must be provisioned, active, or revoked');
  }

  const nextCallsign = patch.callsign !== undefined ? patch.callsign : existing.callsign;
  const nextUnit = patch.unit !== undefined ? patch.unit : existing.unit;
  const nextSoldierName =
    patch.soldierName !== undefined ? patch.soldierName : existing.soldier_name;
  const nextFirmware =
    patch.firmwareVersion !== undefined ? patch.firmwareVersion : existing.firmware_version;

  db.prepare(
    `UPDATE device_registry
     SET callsign = ?, unit = ?, soldier_name = ?, firmware_version = ?,
         status = ?, updated_at = datetime('now')
     WHERE node_id = ?`
  ).run(nextCallsign, nextUnit, nextSoldierName, nextFirmware, nextStatus, nodeId);

  db.prepare(
    `UPDATE nodes
     SET callsign = COALESCE(?, callsign),
         unit = COALESCE(?, unit),
         firmware_version = ?,
         registry_status = ?
     WHERE node_id = ?`
  ).run(nextCallsign, nextUnit, nextFirmware, nextStatus, nodeId);

  writeAuditLog(db, {
    username: actorUser.username,
    role: actorUser.role,
    action: nextStatus === 'revoked' ? 'DEVICE_REVOKED' : 'DEVICE_UPDATED',
    targetType: 'device',
    targetId: nodeId,
    details: { status: nextStatus, firmwareVersion: nextFirmware },
  });

  return db.prepare('SELECT * FROM device_registry WHERE node_id = ?').get(nodeId);
}

/**
 * Enforce device registry status on uplink ingestion.
 * Blocks revoked devices; auto-activates provisioned devices; auto-registers
 * unprovisioned simulator nodes unless STRICT_DEVICE_REGISTRY=true.
 */
export function verifyAndSyncDeviceOnUplink(db, { nodeId, devEui = null, callsign = null, unit = null }) {
  const strict = process.env.STRICT_DEVICE_REGISTRY === 'true';
  const existing = db.prepare('SELECT * FROM device_registry WHERE node_id = ?').get(nodeId);

  if (existing) {
    if (existing.status === 'revoked') {
      writeAuditLog(db, {
        username: 'network-server',
        role: 'system',
        action: 'DEVICE_REVOKED_BLOCKED',
        targetType: 'device',
        targetId: nodeId,
        details: { devEui: existing.dev_eui },
      });
      const err = new Error(`Device ${nodeId} is revoked in device registry`);
      err.status = 403;
      throw err;
    }
    if (existing.status === 'provisioned') {
      db.prepare("UPDATE device_registry SET status = 'active', updated_at = datetime('now') WHERE node_id = ?").run(
        nodeId
      );
    }
    return {
      devEui: existing.dev_eui,
      firmwareVersion: existing.firmware_version,
      registryStatus: 'active',
      callsign: existing.callsign || callsign,
      unit: existing.unit || unit,
    };
  }

  if (strict) {
    const err = new Error(`Device ${nodeId} is not provisioned in device registry`);
    err.status = 403;
    throw err;
  }

  const resolvedEui = (devEui || deriveDefaultDevEui(nodeId)).toUpperCase();
  db.prepare(
    `INSERT OR IGNORE INTO device_registry (
       dev_eui, node_id, callsign, unit, firmware_version, registered_by, status, updated_at
     ) VALUES (?, ?, ?, ?, 'v1.0.0', 'auto-discovery', 'active', datetime('now'))`
  ).run(resolvedEui, nodeId, callsign, unit);

  return {
    devEui: resolvedEui,
    firmwareVersion: 'v1.0.0',
    registryStatus: 'active',
    callsign,
    unit,
  };
}
