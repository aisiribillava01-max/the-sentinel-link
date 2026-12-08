import React, { useState, useEffect } from 'react';
import { Check, X, CheckCheck, RadioTower, HeartPulse } from 'lucide-react';
import InfoTip from './InfoTip.jsx';

export default function ResponseView({
  sosEvents,
  missingContacts = [],
  vitalsRules = null,
  vitalsBreaches = [],
  familyMessages,
  isOfficer,
  onDecideSos,
  onDecideMissingContact,
  onSaveVitalsRules,
  onAckVitalsBreach,
  onDecideFamily,
}) {
  const [notes, setNotes] = useState({});
  const [ruleForm, setRuleForm] = useState(null);

  useEffect(() => {
    if (vitalsRules && !ruleForm) {
      setRuleForm({
        hr_low: vitalsRules.hr_low,
        hr_high: vitalsRules.hr_high,
        hr_critical_high: vitalsRules.hr_critical_high,
        spo2_low: vitalsRules.spo2_low,
        spo2_critical: vitalsRules.spo2_critical,
        temp_low: vitalsRules.temp_low,
        temp_high: vitalsRules.temp_high,
        temp_critical: vitalsRules.temp_critical,
        auto_sos_on_critical: Boolean(vitalsRules.auto_sos_on_critical),
      });
    }
  }, [vitalsRules, ruleForm]);

  const getNote = (key) => notes[key] || '';
  const setNote = (key, val) => setNotes((prev) => ({ ...prev, [key]: val }));

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center">
            SOS Escalation Queue {!isOfficer && '(Officer Approval Required)'}
            <InfoTip text="Full SOS lifecycle: Pending -> Approved (dispatched) or Rejected -> Resolved. Duty Medical Officers control each state transition." />
          </h3>
          {sosEvents.length === 0 ? (
            <p className="text-xs text-slate-400">No SOS alerts recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {sosEvents.map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 font-mono">
                      <div className="text-white font-semibold">
                        {s.incident_id} · {s.node_id}
                      </div>
                      <div className="text-slate-400">
                        Status:{' '}
                        <span
                          className={`uppercase font-bold ${
                            s.status === 'resolved'
                              ? 'text-cyan-300'
                              : s.status === 'approved'
                              ? 'text-emerald-400'
                              : s.status === 'rejected'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {s.status}
                        </span>{' '}
                        · Gateway confirmed: {s.acked ? 'YES' : 'NO'} · Tries: {s.attempts}
                      </div>
                    </div>

                    {isOfficer && s.status === 'pending' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => onDecideSos(s.id, 'approved', getNote(`sos-${s.id}`))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white"
                        >
                          <Check className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onDecideSos(s.id, 'rejected', getNote(`sos-${s.id}`))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                      </div>
                    )}

                    {isOfficer && s.status === 'approved' && (
                      <button
                        type="button"
                        onClick={() => onDecideSos(s.id, 'resolved', getNote(`sos-${s.id}`))}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white"
                      >
                        <CheckCheck className="w-3.5 h-3.5" /> Mark Resolved
                      </button>
                    )}
                  </div>

                  {isOfficer && (s.status === 'pending' || s.status === 'approved') && (
                    <input
                      type="text"
                      value={getNote(`sos-${s.id}`)}
                      onChange={(e) => setNote(`sos-${s.id}`, e.target.value)}
                      placeholder={
                        s.status === 'pending'
                          ? 'Optional dispatch / triage note...'
                          : 'Optional resolution summary...'
                      }
                      className="w-full px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 text-[11px] focus:outline-none focus:border-cyan-500"
                    />
                  )}

                  {(s.decided_by || s.resolved_by) && (
                    <div className="text-[11px] text-slate-400 font-mono space-y-0.5">
                      {s.decided_by && (
                        <div>
                          Decided by {s.decided_by} at {s.decided_at}
                          {s.decision_note ? ` — "${s.decision_note}"` : ''}
                        </div>
                      )}
                      {s.resolved_by && (
                        <div className="text-cyan-300">
                          Resolved by {s.resolved_by} at {s.resolved_at}
                          {s.resolution_note ? ` — "${s.resolution_note}"` : ''}
                        </div>
                      )}
                    </div>
                  )}

                  {Array.isArray(s.timeline) && s.timeline.length > 0 && (
                    <div className="pt-1 border-t border-slate-800/80 flex flex-wrap gap-1.5 font-mono text-[10px]">
                      {s.timeline.map((ev) => (
                        <span
                          key={ev.id}
                          className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300"
                          title={`${ev.actor_username} (${ev.actor_role}) at ${ev.created_at}`}
                        >
                          {ev.event_type}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center">
            Family Status Approval Queue {!isOfficer && '(Officer Approval Required)'}
            <InfoTip text="Sanitized updates strip all GPS, unit, mission, and medical numbers. Families see updates only after an officer clicks Approve & Release." />
          </h3>
          {familyMessages.length === 0 ? (
            <p className="text-xs text-slate-400">No family relay messages queued yet.</p>
          ) : (
            <div className="space-y-2.5">
              {familyMessages.map((m) => (
                <div
                  key={m.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-white font-semibold">{m.soldier_label}</span>
                    <span
                      className={`uppercase ${
                        m.approval_status === 'approved'
                          ? 'text-emerald-400'
                          : m.approval_status === 'rejected'
                          ? 'text-rose-400'
                          : 'text-amber-400'
                      }`}
                    >
                      {m.approval_status}
                    </span>
                  </div>
                  <p className="text-slate-300">{m.message_text}</p>
                  {isOfficer && m.approval_status === 'pending' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onDecideFamily(m.id, 'approved')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve &amp; Release
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecideFamily(m.id, 'rejected')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white"
                      >
                        <X className="w-3.5 h-3.5" /> Withhold
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Missing Contact Queue */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
          <RadioTower className="w-4 h-4 text-amber-400" />
          Missing Contact Queue {!isOfficer && '(Officer Action Required)'}
          <InfoTip text="Triggered automatically when a soldier node misses more than 2x its expected check-in interval + 120s grace. Automatically marks Found if the node resumes uplinks." />
        </h3>
        {missingContacts.length === 0 ? (
          <p className="text-xs text-slate-400">All tracked soldiers are checking in on schedule.</p>
        ) : (
          <div className="grid md:grid-cols-2 gap-3">
            {missingContacts.map((mc) => (
              <div
                key={mc.id}
                className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5 font-mono">
                  <div className="text-white font-semibold">
                    {mc.contact_id} · {mc.node_id}
                  </div>
                  <div className="text-slate-400">
                    Status:{' '}
                    <span
                      className={`uppercase font-bold ${
                        mc.status === 'found'
                          ? 'text-emerald-400'
                          : mc.status === 'acknowledged'
                          ? 'text-cyan-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {mc.status}
                    </span>{' '}
                    · Overdue: {Math.round(mc.overdue_sec)}s (expected {mc.expected_interval_sec}s)
                  </div>
                  {mc.notes && <div className="text-slate-400">Note: {mc.notes}</div>}
                </div>

                {isOfficer && mc.status !== 'found' && (
                  <div className="flex gap-2">
                    {mc.status === 'missing' && (
                      <button
                        type="button"
                        onClick={() => onDecideMissingContact?.(mc.id, 'acknowledged')}
                        className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDecideMissingContact?.(mc.id, 'found')}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      Mark Found
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Vitals Rules & Breaches */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-rose-400" />
            Vitals Rule Breaches ({vitalsBreaches.length})
            <InfoTip text="Triggered server-side when decrypted soldier vitals cross warning or critical clinical thresholds." />
          </h3>
          {vitalsBreaches.length === 0 ? (
            <p className="text-xs text-slate-400">No vitals rule breaches recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {vitalsBreaches.map((b) => (
                <div
                  key={b.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 font-mono">
                    <div className="text-white font-semibold">
                      {b.node_id} ·{' '}
                      <span
                        className={
                          b.severity === 'CRITICAL' ? 'text-rose-400' : 'text-amber-300'
                        }
                      >
                        {b.severity}
                      </span>
                    </div>
                    <div className="text-slate-300 font-sans">{b.reasons}</div>
                    {b.acknowledged_by && (
                      <div className="text-emerald-400 text-[11px]">
                        Acknowledged by {b.acknowledged_by}
                      </div>
                    )}
                  </div>
                  {isOfficer && !b.acknowledged_by && (
                    <button
                      type="button"
                      onClick={() => onAckVitalsBreach?.(b.id)}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      Acknowledge
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            Active Clinical Thresholds
            <InfoTip text="Editable medical triage rules stored in SQLite (vitals_rules). Critical breaches can auto-escalate an alert." />
          </h3>
          {!ruleForm ? (
            <p className="text-xs text-slate-400">Loading vitals rules...</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSaveVitalsRules?.(ruleForm);
              }}
              className="space-y-3 text-xs font-mono"
            >
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['hr_low', 'HR Low'],
                  ['hr_high', 'HR Warn'],
                  ['hr_critical_high', 'HR Crit'],
                  ['spo2_critical', 'SpO2 Crit'],
                  ['spo2_low', 'SpO2 Warn'],
                  ['temp_low', 'Temp Low'],
                  ['temp_high', 'Temp Warn'],
                  ['temp_critical', 'Temp Crit'],
                ].map(([field, label]) => (
                  <label key={field} className="block">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{label}</span>
                    <input
                      type="number"
                      step={field.startsWith('temp') ? '0.1' : '1'}
                      value={ruleForm[field]}
                      onChange={(e) =>
                        setRuleForm((prev) => ({ ...prev, [field]: Number(e.target.value) }))
                      }
                      className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-slate-100"
                    />
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2 text-slate-300 font-sans">
                <input
                  type="checkbox"
                  checked={ruleForm.auto_sos_on_critical}
                  onChange={(e) =>
                    setRuleForm((prev) => ({
                      ...prev,
                      auto_sos_on_critical: e.target.checked,
                    }))
                  }
                  className="accent-emerald-500"
                />
                Auto-escalate CRITICAL vitals into pending medical alerts
              </label>
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-sans font-semibold"
              >
                Save Vitals Rules
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
