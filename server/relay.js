/**
 * Family status sanitizer & officer approval gate.
 * Domain rule: Family messages NEVER contain GPS, coordinates, unit, mission,
 * or specific vitals details; they are released ONLY after officer approval.
 */

import { writeAuditLog } from './db.js';

export const SOLDIER_REAL_NAMES = [
  'Rohan Sharma',
  'Vikram Singh',
  'Arjun Nair',
  'Karan Patel',
  'Aditya Verma',
  'Rajesh Kumar',
  'Siddharth Rao',
  'Manish Thakur',
  'Deepak Joshi',
  'Nikhil Chauhan',
  'Suresh Yadav',
  'Pradeep Rana',
  'Harish Rawat',
  'Anil Deshmukh',
  'Vivek Kulkarni',
  'Gaurav Tiwari',
  'Amit Mishra',
  'Sanjay Rathore',
  'Rakesh Bisht',
  'Naveen Negi',
  'Tarun Gill',
  'Pankaj Dubey',
  'Mohit Pawar',
  'Kunal Mehta',
  'Ashok Reddy',
  'Sumit Bansal',
  'Dinesh Dogra',
  'Lalit Solanki',
  'Yashwant Patil',
  'Devendra Bhatt',
];

export function getSoldierRealName(nodeId, customName = null) {
  if (customName && String(customName).trim()) {
    return String(customName).trim();
  }
  const match = String(nodeId || '').match(/(\d+)/);
  if (match) {
    const idx = Math.max(0, Number(match[1]) - 1);
    return SOLDIER_REAL_NAMES[idx % SOLDIER_REAL_NAMES.length];
  }
  return 'Soldier';
}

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
  const { nodeId, soldierName = null, isSos = false, isAbnormal = false } = sanitizedInput;
  const numericTag = String(nodeId || '001').replace(/[^0-9]/g, '') || '001';
  const soldierLabel = `Personnel #${numericTag}`;
  const personName = getSoldierRealName(nodeId, soldierName);

  if (isSos) {
    return assertNoSensitiveLeak({
      soldierLabel,
      statusCode: 'MEDICAL_ATTENTION',
      messageText: `${personName} requested a priority check-in; our medical care team is with him right now.`,
    });
  }
  if (isAbnormal) {
    return assertNoSensitiveLeak({
      soldierLabel,
      statusCode: 'MONITORED',
      messageText: `${personName} is having a routine medical check; our care team is looking after him.`,
    });
  }
  return assertNoSensitiveLeak({
    soldierLabel,
    statusCode: 'SAFE',
    messageText: `${personName} is safe and he is alright.`,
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

function resolveSoldierNameFromDb(db, nodeId) {
  try {
    const dev = db.prepare('SELECT soldier_name FROM device_registry WHERE node_id = ?').get(nodeId);
    return getSoldierRealName(nodeId, dev?.soldier_name || null);
  } catch {
    return getSoldierRealName(nodeId);
  }
}

export function queueFamilyRelay(db, { incidentId = null, nodeId, isSos = false, isAbnormal = false }) {
  if (incidentId) {
    const existing = db
      .prepare('SELECT id FROM messages WHERE incident_id = ?')
      .get(incidentId);
    if (existing) return existing.id;
  }

  const soldierName = resolveSoldierNameFromDb(db, nodeId);
  const sanitized = buildSanitizedFamilyUpdate({ nodeId, soldierName, isSos, isAbnormal });
  const result = db
    .prepare(
      `INSERT INTO messages (incident_id, node_id, soldier_label, soldier_name, status_code, message_text, approval_status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`
    )
    .run(
      incidentId,
      nodeId,
      sanitized.soldierLabel,
      soldierName,
      sanitized.statusCode,
      sanitized.messageText
    );

  return Number(result.lastInsertRowid);
}

export function sendReassuranceRelay(db, { nodeId, officerUser, customMessage = null }) {
  const numericTag = String(nodeId || '001').replace(/[^0-9]/g, '') || '001';
  const soldierLabel = `Personnel #${numericTag}`;
  const soldierName = resolveSoldierNameFromDb(db, nodeId);
  const cleanNote = customMessage ? String(customMessage).trim() : '';
  const messageText = cleanNote || `${soldierName} is safe and he is alright.`;

  const result = db
    .prepare(
      `INSERT INTO messages (incident_id, node_id, soldier_label, soldier_name, status_code, message_text, approval_status, approved_by, approved_at)
       VALUES (?, ?, ?, ?, 'SAFE', ?, 'approved', ?, datetime('now'))`
    )
    .run(
      `REASSURE-${nodeId}-${Date.now()}`,
      nodeId,
      soldierLabel,
      soldierName,
      messageText,
      officerUser.username
    );

  const id = Number(result.lastInsertRowid);
  writeAuditLog(db, {
    username: officerUser.username,
    role: officerUser.role,
    action: 'FAMILY_RELAY_APPROVED',
    targetType: 'message',
    targetId: String(id),
    details: { nodeId, soldierName, directReassurance: true },
  });

  return db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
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

export function listFamilyMessages(db, role, user = null) {
  if (role === 'family') {
    const linkedId = user?.linkedSoldierId || null;
    const isNamedFamilyAccount = Boolean(user?.username && user.username !== 'family' && linkedId);

    const rows = isNamedFamilyAccount
      ? db
          .prepare(
            `SELECT id, node_id, soldier_label, soldier_name, status_code, message_text, approved_at, created_at
             FROM messages
             WHERE approval_status = 'approved' AND node_id = ?
             ORDER BY id DESC
             LIMIT 50`
          )
          .all(linkedId)
      : db
          .prepare(
            `SELECT id, node_id, soldier_label, soldier_name, status_code, message_text, approved_at, created_at
             FROM messages
             WHERE approval_status = 'approved'
             ORDER BY id DESC
             LIMIT 50`
          )
          .all();

    return rows.map((row) => ({
      id: row.id,
      soldier_label: row.soldier_label,
      soldier_name: row.soldier_name || getSoldierRealName(row.node_id),
      is_linked: linkedId ? row.node_id === linkedId : false,
      status_code: row.status_code,
      message_text: row.message_text,
      approved_at: row.approved_at,
      created_at: row.created_at,
    }));
  }

  return db
    .prepare(
      `SELECT id, incident_id, node_id, soldier_label, soldier_name, status_code, message_text,
              approval_status, approved_by, approved_at, created_at
       FROM messages
       ORDER BY id DESC
       LIMIT 100`
    )
    .all()
    .map((row) => ({
      ...row,
      soldier_name: row.soldier_name || getSoldierRealName(row.node_id),
    }));
}
