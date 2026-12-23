/**
 * Missing-contact detection and recovery tracking.
 * Flags soldier nodes whose elapsed time since last uplink exceeds
 * (expectedIntervalSec * thresholdMultiplier + graceSec), and automatically
 * marks open missing_contacts as 'found' when an uplink resumes.
 */

import { writeAuditLog } from './db.js';

export function evaluateMissingContacts(
  db,
  { currentSimTimeSec, thresholdMultiplier = 2.0, graceSec = 120, defaultIntervalSec = 600 } = {}
) {
  if (typeof currentSimTimeSec !== 'number' || Number.isNaN(currentSimTimeSec)) {
    return { newlyMissing: [], updatedMissing: [] };
  }

  const nodes = db.prepare('SELECT * FROM nodes').all();
  const newlyMissing = [];
  const updatedMissing = [];

  for (const node of nodes) {
    if (node.last_sim_time_sec == null) continue;
    const expectedInterval = Number(node.last_interval_sec || defaultIntervalSec);
    const elapsed = currentSimTimeSec - Number(node.last_sim_time_sec);
    const threshold = expectedInterval * thresholdMultiplier + graceSec;

    if (elapsed > threshold) {
      const missedCount = Math.max(1, Math.floor(elapsed / expectedInterval));
      db.prepare(
        `UPDATE nodes
         SET contact_status = 'MISSING',
             missed_checkins = ?,
             missing_since_sec = COALESCE(missing_since_sec, ?)
         WHERE node_id = ?`
      ).run(missedCount, currentSimTimeSec, node.node_id);

      const openContact = db
        .prepare(
          "SELECT * FROM missing_contacts WHERE node_id = ? AND status IN ('missing', 'acknowledged') ORDER BY id DESC LIMIT 1"
        )
        .get(node.node_id);

      if (!openContact) {
        const contactId = `MC-${node.node_id}-${Math.floor(currentSimTimeSec)}`;
        db.prepare(
          `INSERT INTO missing_contacts (
             contact_id, node_id, status, last_seen_sim_sec, expected_interval_sec, overdue_sec, updated_at
           ) VALUES (?, ?, 'missing', ?, ?, ?, datetime('now'))`
        ).run(
          contactId,
          node.node_id,
          Number(node.last_sim_time_sec),
          expectedInterval,
          Number(elapsed.toFixed(1))
        );

        writeAuditLog(db, {
          username: 'network-server',
          role: 'system',
          action: 'CONTACT_MISSING',
          targetType: 'missing_contact',
          targetId: contactId,
          details: {
            nodeId: node.node_id,
            overdueSec: Number(elapsed.toFixed(1)),
            expectedIntervalSec: expectedInterval,
          },
        });

        const created = db
          .prepare('SELECT * FROM missing_contacts WHERE contact_id = ?')
          .get(contactId);
        newlyMissing.push(created);
      } else {
        db.prepare(
          "UPDATE missing_contacts SET overdue_sec = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(Number(elapsed.toFixed(1)), openContact.id);
        updatedMissing.push(openContact.contact_id);
      }
    }
  }

  return { newlyMissing, updatedMissing };
}

export function restoreContactOnUplink(db, { nodeId, simTimeSec }) {
  const openContacts = db
    .prepare(
      "SELECT * FROM missing_contacts WHERE node_id = ? AND status IN ('missing', 'acknowledged')"
    )
    .all(nodeId);

  if (openContacts.length === 0) return [];

  db.prepare(
    `UPDATE missing_contacts
     SET status = 'found',
         resolved_by = 'network-server',
         notes = COALESCE(notes, 'Uplink restored'),
         updated_at = datetime('now')
     WHERE node_id = ? AND status IN ('missing', 'acknowledged')`
  ).run(nodeId);

  for (const c of openContacts) {
    writeAuditLog(db, {
      username: 'network-server',
      role: 'system',
      action: 'CONTACT_RESTORED',
      targetType: 'missing_contact',
      targetId: c.contact_id,
      details: { nodeId, simTimeSec },
    });
  }

  return openContacts.map((c) => c.contact_id);
}

export function decideMissingContact(db, { contactRowId, decision, note, officerUser }) {
  if (!['acknowledged', 'found'].includes(decision)) {
    throw new Error('Decision must be acknowledged or found');
  }
  const existing = db.prepare('SELECT * FROM missing_contacts WHERE id = ?').get(contactRowId);
  if (!existing) return null;

  if (decision === 'acknowledged') {
    if (existing.status !== 'missing') {
      throw new Error(`Cannot acknowledge contact from status '${existing.status}'`);
    }
    db.prepare(
      `UPDATE missing_contacts
       SET status = 'acknowledged',
           acknowledged_by = ?,
           notes = COALESCE(?, notes),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(officerUser.username, note || null, contactRowId);
  } else {
    if (!['missing', 'acknowledged'].includes(existing.status)) {
      throw new Error(`Contact already in status '${existing.status}'`);
    }
    db.prepare(
      `UPDATE missing_contacts
       SET status = 'found',
           resolved_by = ?,
           notes = COALESCE(?, notes),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(officerUser.username, note || null, contactRowId);

    db.prepare(
      "UPDATE nodes SET contact_status = 'ACTIVE', missed_checkins = 0, missing_since_sec = NULL WHERE node_id = ?"
    ).run(existing.node_id);
  }

  writeAuditLog(db, {
    username: officerUser.username,
    role: officerUser.role,
    action: `CONTACT_${decision.toUpperCase()}`,
    targetType: 'missing_contact',
    targetId: existing.contact_id,
    details: { nodeId: existing.node_id, note: note || null },
  });

  return db.prepare('SELECT * FROM missing_contacts WHERE id = ?').get(contactRowId);
}
