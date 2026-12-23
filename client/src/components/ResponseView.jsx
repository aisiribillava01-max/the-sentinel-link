import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  HeartHandshake,
  HeartPulse,
  RadioTower,
  ShieldAlert,
  X,
} from 'lucide-react';
import InfoTip from './InfoTip.jsx';

export default function ResponseView({
  sosEvents = [],
  warnings = [],
  nodes = [],
  missingContacts = [],
  vitalsBreaches = [],
  familyMessages = [],
  isOfficer,
  onDecideSos,
  onDecideMissingContact,
  onAckVitalsBreach,
  onDecideFamily,
}) {
  const [notes, setNotes] = useState({});
  const getNote = (key) => notes[key] || '';
  const setNote = (key, val) => setNotes((prev) => ({ ...prev, [key]: val }));

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const openSos = sosEvents.filter((s) => s.status === 'pending' || s.status === 'approved');
  const openMissing = missingContacts.filter((m) => m.status !== 'found');
  const openBreaches = vitalsBreaches.filter((b) => !b.acknowledged_by);
  const breachNodeIds = new Set(openBreaches.map((b) => b.node_id));
  const extraWarnings = warnings.filter((w) => !breachNodeIds.has(w.id));
  const pendingFamily = familyMessages.filter((m) => m.approval_status === 'pending');

  const topCount = openSos.length + openMissing.length + openBreaches.length + extraWarnings.length;

  return (
    <div className="space-y-6">
      {/* Top: Pending SOS & Warnings */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            Pending SOS &amp; Warnings ({topCount})
            <InfoTip text="Active SOS escalations, missing-contact alerts, and vital-sign warnings requiring officer attention." />
          </h3>
          {!isOfficer && (
            <span className="text-xs text-slate-400">(Officer approval required for actions)</span>
          )}
        </div>

        {topCount === 0 ? (
          <p className="text-xs text-slate-400">
            No pending SOS alerts, missing contacts, or active warnings.
          </p>
        ) : (
          <div className="space-y-2.5">
            {openSos.map((s) => {
              const soldier = nodeMap.get(s.node_id);
              const isApproved = s.status === 'approved';
              return (
                <div
                  key={s.id}
                  className="rounded-lg border border-rose-500/40 bg-rose-950/25 p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                          {isApproved ? 'SOS DISPATCHED' : 'SOS'}
                        </span>
                        <span className="text-white font-semibold">
                          {soldier?.callsign ? `${soldier.callsign} (${s.node_id})` : s.node_id}
                        </span>
                        <span className="text-slate-400 font-mono">{s.incident_id}</span>
                      </div>
                      <div className="text-slate-300">
                        Confirmed by gateway: {s.acked ? 'Yes' : 'No'} · Tries: {s.attempts}
                        {s.decided_by ? ` · Dispatched by ${s.decided_by}` : ''}
                      </div>
                    </div>

                    {isOfficer && s.status === 'pending' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => onDecideSos(s.id, 'approved', getNote(`sos-${s.id}`))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                        >
                          <Check className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onDecideSos(s.id, 'rejected', getNote(`sos-${s.id}`))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                      </div>
                    )}

                    {isOfficer && isApproved && (
                      <button
                        type="button"
                        onClick={() => onDecideSos(s.id, 'resolved', getNote(`sos-${s.id}`))}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-medium"
                      >
                        <CheckCheck className="w-3.5 h-3.5" /> Mark Resolved
                      </button>
                    )}
                  </div>

                  {isOfficer && (
                    <input
                      type="text"
                      value={getNote(`sos-${s.id}`)}
                      onChange={(e) => setNote(`sos-${s.id}`, e.target.value)}
                      placeholder={
                        isApproved
                          ? 'Optional resolution note...'
                          : 'Optional dispatch / triage note...'
                      }
                      className="w-full px-2.5 py-1 rounded bg-slate-900/90 border border-slate-800 text-slate-200 text-[11px] focus:outline-none focus:border-cyan-500"
                    />
                  )}

                  {Array.isArray(s.timeline) && s.timeline.length > 0 && (
                    <div className="pt-1 border-t border-rose-500/20 flex flex-wrap gap-1.5 font-mono text-[10px]">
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
              );
            })}

            {openMissing.map((mc) => {
              const soldier = nodeMap.get(mc.node_id);
              return (
                <div
                  key={`mc-${mc.id}`}
                  className="rounded-lg border border-slate-600/60 bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-700 text-slate-200 text-[10px] font-bold">
                        <RadioTower className="w-3 h-3" /> No recent contact
                      </span>
                      <span className="text-white font-semibold">
                        {soldier?.callsign ? `${soldier.callsign} (${mc.node_id})` : mc.node_id}
                      </span>
                      <span className="text-slate-400 uppercase text-[10px]">{mc.status}</span>
                    </div>
                    <div className="text-slate-300">
                      Overdue by {Math.round(mc.overdue_sec)}s (expected every{' '}
                      {mc.expected_interval_sec}s)
                    </div>
                  </div>
                  {isOfficer && (
                    <div className="flex gap-2">
                      {mc.status === 'missing' && (
                        <button
                          type="button"
                          onClick={() => onDecideMissingContact?.(mc.id, 'acknowledged')}
                          className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium"
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDecideMissingContact?.(mc.id, 'found')}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                      >
                        Mark Found
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {openBreaches.map((b) => {
              const soldier = nodeMap.get(b.node_id);
              const isCritical = b.severity === 'CRITICAL';
              return (
                <div
                  key={`br-${b.id}`}
                  className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    isCritical
                      ? 'border-rose-500/40 bg-rose-950/20'
                      : 'border-amber-500/40 bg-amber-950/20'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isCritical
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        <HeartPulse className="w-3 h-3" /> {b.severity} Vitals
                      </span>
                      <span className="text-white font-semibold">
                        {soldier?.callsign ? `${soldier.callsign} (${b.node_id})` : b.node_id}
                      </span>
                    </div>
                    <div className="text-slate-300">{b.reasons}</div>
                  </div>
                  {isOfficer && (
                    <button
                      type="button"
                      onClick={() => onAckVitalsBreach?.(b.id)}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                    >
                      Acknowledge
                    </button>
                  )}
                </div>
              );
            })}

            {extraWarnings.map((w) => (
              <div
                key={`warn-${w.id}`}
                className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                      <AlertTriangle className="w-3 h-3" /> Warning
                    </span>
                    <span className="text-white font-semibold">
                      {w.callsign} ({w.id})
                    </span>
                    <span className="text-slate-400">{w.unit}</span>
                  </div>
                  <div className="text-slate-300">
                    HR {w.heartRate} bpm · SpO2 {w.spo2}% · Temp {w.tempC}°C
                  </div>
                </div>
                <span className="text-[11px] text-amber-300">Needs attention</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Below: Family Messages Waiting for Approval */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-emerald-400" />
            Family Messages Waiting for Approval ({pendingFamily.length})
            <InfoTip text="Location, unit, mission, and medical details are removed. Families only see updates after an officer approves them." />
          </h3>
          {!isOfficer && (
            <span className="text-xs text-slate-400">(Officer approval required for actions)</span>
          )}
        </div>

        {pendingFamily.length === 0 ? (
          <p className="text-xs text-slate-400">No family messages waiting for approval.</p>
        ) : (
          <div className="space-y-2.5">
            {pendingFamily.map((m) => (
              <div
                key={m.id}
                className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 flex-1 min-w-[220px]">
                  <div className="flex items-center gap-2">
                    <span className="text-white font-semibold">{m.soldier_label}</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-semibold">
                      Pending
                    </span>
                  </div>
                  <p className="text-slate-300">{m.message_text}</p>
                </div>
                {isOfficer && (
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDecideFamily(m.id, 'approved')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => onDecideFamily(m.id, 'rejected')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium"
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
