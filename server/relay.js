/**
 * Family status sanitizer & officer approval gate.
 * Domain rule: Family messages NEVER contain GPS, coordinates, unit, mission,
 * or specific vitals details; they are released ONLY after officer approval.
 */

import { writeAuditLog } from './db.js';

const FORBIDDEN_KEYS = [
  'x',
  'y',
  'z',
  'lat',
  'lon',
  'gps',
  'coords',
  'location',
  'unit',
  'mission',
  'vitals',
  'heartRate',
  'spo2',
  'tempC',
];

/**
 * Produce a strictly sanitized family update object from raw telemetry.
 * Explicitly strips GPS, coordinates, unit, mission, and vitals details.
 */
export function buildSanitizedFamilyUpdate(rawPayload = {}) {
  const sanitizedInput = assertNoSensitiveLeak({ ...rawPayload });
  const { nodeId, isSos = false, isAbnormal = false } = sanitizedInput;
  const numericTag = String(nodeId || '001').replace(/[^0-9]/g, '') || '001';
  const soldierLabel = `Personnel #${numericTag}`;

  if (isSos) {
    return assertNoSensitiveLeak({
      soldierLabel,
      statusCode: 'MEDICAL_ATTENTION',
      messageText: `${soldierLabel}: Priority check-in received. Support team is actively responding.`,
    });
  }
  if (isAbnormal) {
    return assertNoSensitiveLeak({
      soldierLabel,
      statusCode: 'MONITORED',
      messageText: `${soldierLabel}: Under routine medical observation. Care team notified.`,
    });
  }
  return assertNoSensitiveLeak({
    soldierLabel,
    statusCode: 'SAFE',
    messageText: `${soldierLabel}: Status normal and accounted for.`,
  });
}

export function assertNoSensitiveLeak(obj) {
  for (const key of FORBIDDEN_KEYS) {
    if (key in obj) {
      delete obj[key];
    }
  }
  return obj;
}

export function queueFamilyRelay(db, { incidentId = null, nodeId, isSos = false, isAbnormal = false }) {
  if (incidentId) {
    const existing = db
      .prepare('SELECT id FROM messages WHERE incident_id = ?')
      .get(incidentId);
    if (existing) return existing.id;
  }

  const sanitized = buildSanitizedFamilyUpdate({ nodeId, isSos, isAbnormal });
  const result = db
    .prepare(
      `INSERT INTO messages (incident_id, node_id, soldier_label, status_code, message_text, approval_status)
       VALUES (?, ?, ?, ?, ?, 'pending')`
    )
    .run(incidentId, nodeId, sanitized.soldierLabel, sanitized.statusCode, sanitized.messageText);

  return Number(result.lastInsertRowid);
}

export function decideFamilyRelay(db, { messageId, decision, officerUser }) {
  if (!['approved', 'rejected'].includes(decision)) {
    throw new Error('Decision must be approved or rejected');
  }
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
  if (!row) return null;

  db.prepare(
    `UPDATE messages
     SET approval_status = ?, approved_by = ?, approved_at = datetime('now')
     WHERE id = ?`
  ).run(decision, officerUser.username, messageId);

  writeAuditLog(db, {
    username: officerUser.username,
    role: officerUser.role,
    action: decision === 'approved' ? 'FAMILY_RELAY_APPROVED' : 'FAMILY_RELAY_REJECTED',
    targetType: 'message',
    targetId: String(messageId),
    details: { incidentId: row.incident_id, statusCode: row.status_code },
  });

  return db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
}

export function listFamilyMessages(db, role) {
  if (role === 'family') {
    return db
      .prepare(
        `SELECT id, soldier_label, status_code, message_text, approved_at, created_at
         FROM messages
         WHERE approval_status = 'approved'
         ORDER BY id DESC
         LIMIT 50`
      )
      .all();
  }
  return db
    .prepare(
      `SELECT id, incident_id, node_id, soldier_label, status_code, message_text,
              approval_status, approved_by, approved_at, created_at
       FROM messages
       ORDER BY id DESC
       LIMIT 100`
    )
    .all();
}
