import React from 'react';
import { AlertTriangle, Check, HeartHandshake, ShieldAlert, X } from 'lucide-react';
import InfoTip from './InfoTip.jsx';

export default function ResponseView({
  sosEvents = [],
  warnings = [],
  nodes = [],
  familyMessages = [],
  isOfficer,
  onDecideSos,
  onDecideFamily,
}) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const pendingSos = sosEvents.filter((s) => s.status === 'pending');
  const pendingFamily = familyMessages.filter((m) => m.approval_status === 'pending');

  return (
    <div className="space-y-6">
      {/* Top: Pending SOS & Warnings */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            Pending SOS &amp; Warnings ({pendingSos.length + warnings.length})
            <InfoTip text="Emergency SOS alerts and vital-sign warnings waiting for review." />
          </h3>
          {!isOfficer && (
            <span className="text-xs text-slate-400">(Officer approval required for actions)</span>
          )}
        </div>

        {pendingSos.length === 0 && warnings.length === 0 ? (
          <p className="text-xs text-slate-400">No pending SOS alerts or active warnings.</p>
        ) : (
          <div className="space-y-2.5">
            {pendingSos.map((s) => {
              const soldier = nodeMap.get(s.node_id);
              return (
                <div
                  key={s.id}
                  className="rounded-lg border border-rose-500/40 bg-rose-950/25 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                        SOS
                      </span>
                      <span className="text-white font-semibold">
                        {soldier?.callsign ? `${soldier.callsign} (${s.node_id})` : s.node_id}
                      </span>
                      <span className="text-slate-400 font-mono">{s.incident_id}</span>
                    </div>
                    <div className="text-slate-300">
                      Confirmed by gateway: {s.acked ? 'Yes' : 'No'} · Tries: {s.attempts}
                    </div>
                  </div>
                  {isOfficer && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => onDecideSos(s.id, 'approved')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        onClick={() => onDecideSos(s.id, 'rejected')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {warnings.map((w) => (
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
                      onClick={() => onDecideFamily(m.id, 'approved')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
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
