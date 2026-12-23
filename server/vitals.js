/**
 * Clinical vitals rules engine: evaluates decrypted soldier vitals against
 * configurable thresholds stored in `vitals_rules`, records breaches, and
 * optionally escalates CRITICAL vitals into medical alerts.
 */

import { writeAuditLog, writeSosTimeline } from './db.js';
import { queueFamilyRelay } from './relay.js';

export function getActiveVitalsRules(db) {
  return db.prepare('SELECT * FROM vitals_rules ORDER BY id ASC LIMIT 1').get();
}

export function evaluateVitalsAgainstRules(vitals, rules) {
  if (!vitals || !rules) {
    return { severity: 'NORMAL', reasons: [] };
  }

  const reasons = [];
  let severity = 'NORMAL';
  const elevate = (next) => {
    if (next === 'CRITICAL' || severity === 'NORMAL') {
      severity = next;
    }
  };

  const { heartRate, spo2, tempC } = vitals;

  if (typeof heartRate === 'number') {
    if (heartRate >= rules.hr_critical_high) {
      elevate('CRITICAL');
      reasons.push(`Critical HR ${heartRate} >= ${rules.hr_critical_high} bpm`);
    } else if (heartRate > rules.hr_high) {
      elevate('WARNING');
      reasons.push(`Elevated HR ${heartRate} > ${rules.hr_high} bpm`);
    } else if (heartRate < rules.hr_low) {
      elevate('WARNING');
      reasons.push(`Low HR ${heartRate} < ${rules.hr_low} bpm`);
    }
  }

  if (typeof spo2 === 'number') {
    if (spo2 <= rules.spo2_critical) {
      elevate('CRITICAL');
      reasons.push(`Critical SpO2 ${spo2}% <= ${rules.spo2_critical}%`);
    } else if (spo2 < rules.spo2_low) {
      elevate('WARNING');
      reasons.push(`Low SpO2 ${spo2}% < ${rules.spo2_low}%`);
    }
  }

  if (typeof tempC === 'number') {
    if (tempC >= rules.temp_critical) {
      elevate('CRITICAL');
      reasons.push(`Critical Temp ${tempC}°C >= ${rules.temp_critical}°C`);
    } else if (tempC > rules.temp_high) {
      elevate('WARNING');
      reasons.push(`Elevated Temp ${tempC}°C > ${rules.temp_high}°C`);
    } else if (tempC < rules.temp_low) {
      elevate('WARNING');
      reasons.push(`Low Temp ${tempC}°C < ${rules.temp_low}°C`);
    }
  }

  return { severity, reasons };
}

export function applyVitalsRules(db, { packetId, nodeId, vitals, simTimeSec, isSos = false }) {
  const rules = getActiveVitalsRules(db);
  if (!rules || !vitals) return { severity: 'NORMAL', reasons: [], escalatedAlertId: null };

  const evaluation = evaluateVitalsAgainstRules(vitals, rules);

  db.prepare('UPDATE nodes SET last_vitals_severity = ? WHERE node_id = ?').run(
    evaluation.severity,
    nodeId
  );

  if (evaluation.severity === 'NORMAL') {
    return { ...evaluation, escalatedAlertId: null };
  }

  db.prepare(
    `INSERT INTO vitals_breaches (
       packet_id, node_id, severity, reasons, heart_rate, spo2, temp_c, sim_time_sec
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    packetId,
    nodeId,
    evaluation.severity,
    evaluation.reasons.join('; '),
    vitals.heartRate ?? null,
    vitals.spo2 ?? null,
    vitals.tempC ?? null,
    simTimeSec
  );

  writeAuditLog(db, {
    username: 'vitals-engine',
    role: 'system',
    action: `VITALS_${evaluation.severity}`,
    targetType: 'node',
    targetId: nodeId,
    details: { packetId, reasons: evaluation.reasons, vitals },
  });

  let escalatedAlertId = null;
  if (evaluation.severity === 'CRITICAL' && rules.auto_sos_on_critical && !isSos) {
    const existingOpen = db
      .prepare("SELECT id FROM alerts WHERE node_id = ? AND status IN ('pending', 'approved')")
      .get(nodeId);
    if (!existingOpen) {
      const incidentId = `MED-${packetId}`;
      db.prepare(
        `INSERT INTO alerts (
           incident_id, node_id, packet_id, status, acked, attempts, sim_time_sec, updated_at
         ) VALUES (?, ?, ?, 'pending', 1, 1, ?, datetime('now'))`
      ).run(incidentId, nodeId, packetId, simTimeSec);
      escalatedAlertId = incidentId;

      writeSosTimeline(db, {
        incidentId,
        eventType: 'VITALS_CRITICAL_TRIGGERED',
        username: 'vitals-engine',
        role: 'system',
        details: { reasons: evaluation.reasons },
      });

      queueFamilyRelay(db, { incidentId, nodeId, isSos: false, isAbnormal: true });
    }
  }

  return { ...evaluation, escalatedAlertId };
}

export function updateVitalsRules(db, patch, actorUser) {
  const current = getActiveVitalsRules(db);
  const next = {
    hr_low: Number(patch.hr_low ?? current.hr_low),
    hr_high: Number(patch.hr_high ?? current.hr_high),
    hr_critical_high: Number(patch.hr_critical_high ?? current.hr_critical_high),
    spo2_low: Number(patch.spo2_low ?? current.spo2_low),
    spo2_critical: Number(patch.spo2_critical ?? current.spo2_critical),
    temp_low: Number(patch.temp_low ?? current.temp_low),
    temp_high: Number(patch.temp_high ?? current.temp_high),
    temp_critical: Number(patch.temp_critical ?? current.temp_critical),
    auto_sos_on_critical:
      typeof patch.auto_sos_on_critical === 'boolean'
        ? patch.auto_sos_on_critical
          ? 1
          : 0
        : current.auto_sos_on_critical,
  };

  if (!(next.hr_low < next.hr_high && next.hr_high < next.hr_critical_high)) {
    throw new Error('Heart rate thresholds must satisfy hr_low < hr_high < hr_critical_high');
  }
  if (!(next.spo2_critical < next.spo2_low && next.spo2_low <= 100)) {
    throw new Error('SpO2 thresholds must satisfy spo2_critical < spo2_low <= 100');
  }
  if (!(next.temp_low < next.temp_high && next.temp_high < next.temp_critical)) {
    throw new Error('Temperature thresholds must satisfy temp_low < temp_high < temp_critical');
  }

  db.prepare(
    `UPDATE vitals_rules
     SET hr_low = ?, hr_high = ?, hr_critical_high = ?,
         spo2_low = ?, spo2_critical = ?,
         temp_low = ?, temp_high = ?, temp_critical = ?,
         auto_sos_on_critical = ?, updated_by = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    next.hr_low,
    next.hr_high,
    next.hr_critical_high,
    next.spo2_low,
    next.spo2_critical,
    next.temp_low,
    next.temp_high,
    next.temp_critical,
    next.auto_sos_on_critical,
    actorUser.username,
    current.id
  );

  writeAuditLog(db, {
    username: actorUser.username,
    role: actorUser.role,
    action: 'VITALS_RULES_UPDATED',
    targetType: 'vitals_rules',
    targetId: String(current.id),
    details: next,
  });

  return getActiveVitalsRules(db);
}
