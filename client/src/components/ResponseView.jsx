import React, { useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  HeartHandshake,
  MapPin,
  ShieldAlert,
  X,
} from 'lucide-react';
import TerrainMap from './TerrainMap.jsx';
import {
  describeSectorPlace,
  formatLatLon,
  sectorMetersToLatLon,
} from '../utils/geo.js';

function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${m} min` : `${m}m ${rem}s`;
}

function formatLocalTime(utcTimestamp) {
  if (!utcTimestamp) return '';
  const iso = utcTimestamp.includes('T')
    ? utcTimestamp
    : `${utcTimestamp.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return utcTimestamp;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatUnitName(unit) {
  if (!unit) return '';
  const m = String(unit).match(/^SQUAD-(\d+)$/i);
  return m ? `Squad ${m[1]}` : unit;
}

export default function ResponseView({
  snapshot = null,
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
  const [showHistory, setShowHistory] = useState(false);
  const [focusedNodeId, setFocusedNodeId] = useState(null);

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const openSos = sosEvents.filter((s) => s.status === 'pending' || s.status === 'approved');
  const closedSos = sosEvents.filter((s) => s.status === 'resolved' || s.status === 'rejected');
  const openMissing = missingContacts.filter((m) => m.status !== 'found');
  const missingNodeIds = openMissing.map((m) => m.node_id);
  const openBreaches = vitalsBreaches.filter((b) => !b.acknowledged_by);
  const breachNodeIds = new Set(openBreaches.map((b) => b.node_id));
  const extraWarnings = warnings.filter((w) => !breachNodeIds.has(w.id));
  const pendingFamily = familyMessages.filter((m) => m.approval_status === 'pending');
  const decidedFamily = familyMessages.filter((m) => m.approval_status !== 'pending');

  const topCount = openSos.length + openMissing.length + openBreaches.length + extraWarnings.length;
  const historyCount = closedSos.length + decidedFamily.length;

  const activeFocusId =
    focusedNodeId ||
    openSos[0]?.node_id ||
    openMissing[0]?.node_id ||
    openBreaches[0]?.node_id ||
    extraWarnings[0]?.id ||
    null;

  const locationCell = (nodeId) => {
    const soldier = nodeMap.get(nodeId);
    if (!soldier) return <span className="text-slate-500">—</span>;
    const pos = sectorMetersToLatLon(soldier.x, soldier.y, soldier.id);
    return (
      <button
        type="button"
        onClick={() => setFocusedNodeId(nodeId)}
        className="text-left group"
      >
        <div className="text-emerald-300 group-hover:text-emerald-200 inline-flex items-center gap-1 underline underline-offset-2">
          <MapPin className="w-3 h-3 shrink-0" />
          {describeSectorPlace(soldier.x, soldier.y, soldier.id)}
        </div>
        <div className="text-[10px] font-mono text-slate-400">
          {formatLatLon(pos.lat, pos.lon)}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Zoomable Google-Maps-style Incident Terrain Map */}
      <TerrainMap
        mode="patrol"
        snapshot={snapshot}
        missingNodeIds={missingNodeIds}
        selectedNodeId={activeFocusId}
        onSelectNode={(n) => setFocusedNodeId(n?.id || null)}
        heightClass="h-[280px]"
        titleOverride="Response Area Terrain Map · Kupwara–Keran Sector, Jammu & Kashmir"
      />

      {/* Top: Pending SOS & Warnings (straightforward columns) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            Pending SOS &amp; Warnings ({topCount})
          </h3>
          {!isOfficer && (
            <span className="text-xs text-slate-400">Officer sign-in required for approvals</span>
          )}
        </div>

        {topCount === 0 ? (
          <p className="text-xs text-slate-400 p-4">
            No pending SOS alerts, overdue check-ins, or vital-sign warnings.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Alert</th>
                  <th className="p-3">Soldier</th>
                  <th className="p-3">Place &amp; Lat / Lon</th>
                  <th className="p-3">Details</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {openSos.map((s) => {
                  const soldier = nodeMap.get(s.node_id);
                  const isApproved = s.status === 'approved';
                  return (
                    <tr key={`sos-${s.id}`} className="bg-rose-950/15 hover:bg-rose-950/25">
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[11px] font-bold">
                          {isApproved ? 'SOS Dispatched' : 'SOS Emergency'}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="text-white font-semibold">
                          {soldier?.callsign || s.node_id}
                        </div>
                        {soldier?.unit && (
                          <div className="text-[11px] text-slate-400">
                            {formatUnitName(soldier.unit)}
                          </div>
                        )}
                      </td>
                      <td className="p-3">{locationCell(s.node_id)}</td>
                      <td className="p-3 text-slate-300">
                        {isApproved
                          ? `Dispatched by ${s.decided_by || 'Officer'}`
                          : s.acked
                          ? 'Emergency signal confirmed'
                          : 'Emergency signal retrying'}
                      </td>
                      <td className="p-3 text-right">
                        {isOfficer ? (
                          s.status === 'pending' ? (
                            <div className="inline-flex gap-2">
                              <button
                                type="button"
                                onClick={() => onDecideSos(s.id, 'approved')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                              >
                                <Check className="w-3.5 h-3.5" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => onDecideSos(s.id, 'rejected')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium"
                              >
                                <X className="w-3.5 h-3.5" /> Reject
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onDecideSos(s.id, 'resolved')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-medium"
                            >
                              <CheckCheck className="w-3.5 h-3.5" /> Mark Resolved
                            </button>
                          )
                        ) : (
                          <span className="text-slate-500">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {openMissing.map((mc) => {
                  const soldier = nodeMap.get(mc.node_id);
                  return (
                    <tr key={`mc-${mc.id}`} className="hover:bg-slate-800/40">
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full bg-slate-700 text-slate-200 text-[11px] font-bold">
                          No recent contact
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="text-white font-semibold">
                          {soldier?.callsign || mc.node_id}
                        </div>
                        {soldier?.unit && (
                          <div className="text-[11px] text-slate-400">
                            {formatUnitName(soldier.unit)}
                          </div>
                        )}
                      </td>
                      <td className="p-3">{locationCell(mc.node_id)}</td>
                      <td className="p-3 text-slate-300">
                        Overdue by {formatDuration(mc.overdue_sec)}
                        {mc.status === 'acknowledged' ? ' · Acknowledged' : ''}
                      </td>
                      <td className="p-3 text-right">
                        {isOfficer ? (
                          <div className="inline-flex gap-2">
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
                        ) : (
                          <span className="text-slate-500">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {openBreaches.map((b) => {
                  const soldier = nodeMap.get(b.node_id);
                  const isCritical = b.severity === 'CRITICAL';
                  return (
                    <tr key={`br-${b.id}`} className="hover:bg-slate-800/40">
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            isCritical
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {isCritical ? 'Urgent Vitals' : 'Vitals Warning'}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="text-white font-semibold">
                          {soldier?.callsign || b.node_id}
                        </div>
                        {soldier?.unit && (
                          <div className="text-[11px] text-slate-400">
                            {formatUnitName(soldier.unit)}
                          </div>
                        )}
                      </td>
                      <td className="p-3">{locationCell(b.node_id)}</td>
                      <td className="p-3 text-slate-300">{b.reasons}</td>
                      <td className="p-3 text-right">
                        {isOfficer ? (
                          <button
                            type="button"
                            onClick={() => onAckVitalsBreach?.(b.id)}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                          >
                            Acknowledge
                          </button>
                        ) : (
                          <span className="text-slate-500">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {extraWarnings.map((w) => (
                  <tr key={`warn-${w.id}`} className="hover:bg-slate-800/40">
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px] font-bold">
                        Needs attention
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="text-white font-semibold">{w.callsign}</div>
                      <div className="text-[11px] text-slate-400">{formatUnitName(w.unit)}</div>
                    </td>
                    <td className="p-3">{locationCell(w.id)}</td>
                    <td className="p-3 text-slate-300">
                      HR {w.heartRate} bpm · O2 {w.spo2}% · {w.tempC}°C
                    </td>
                    <td className="p-3 text-right text-amber-300">Monitoring</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Below: Family Messages Waiting for Approval (straightforward columns) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-emerald-400" />
            Family Messages Waiting for Approval ({pendingFamily.length})
          </h3>
        </div>

        {pendingFamily.length === 0 ? (
          <p className="text-xs text-slate-400 p-4">No family messages waiting for approval.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Personnel</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Message for Family</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {pendingFamily.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-800/40">
                    <td className="p-3 text-white font-semibold whitespace-nowrap">
                      {m.soldier_label}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px] font-semibold">
                        Waiting approval
                      </span>
                    </td>
                    <td className="p-3 text-slate-300">{m.message_text}</td>
                    <td className="p-3 text-right whitespace-nowrap">
                      {isOfficer ? (
                        <div className="inline-flex gap-2">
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
                      ) : (
                        <span className="text-slate-500">View only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Collapsible Recent Handled History */}
      {historyCount > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowHistory((p) => !p)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs text-slate-300 hover:bg-slate-800/40"
          >
            <span className="flex items-center gap-1.5 font-medium">
              {showHistory ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              )}
              Recently handled items ({historyCount})
            </span>
            <span className="text-slate-500">{showHistory ? 'Hide' : 'Show'}</span>
          </button>
          {showHistory && (
            <div className="px-4 pb-3 pt-2 border-t border-slate-800 space-y-2 text-xs">
              {closedSos.slice(0, 8).map((s) => {
                const soldier = nodeMap.get(s.node_id);
                return (
                  <div
                    key={`hist-sos-${s.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-800/60 last:border-0 text-slate-300"
                  >
                    <span>
                      SOS · <strong>{soldier?.callsign || s.node_id}</strong> ({s.status})
                    </span>
                    <span className="text-slate-500">
                      {formatLocalTime(s.resolved_at || s.decided_at || s.created_at)}
                    </span>
                  </div>
                );
              })}
              {decidedFamily.slice(0, 8).map((m) => (
                <div
                  key={`hist-fam-${m.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-800/60 last:border-0 text-slate-300"
                >
                  <span>
                    Family update · <strong>{m.soldier_label}</strong> ({m.approval_status})
                  </span>
                  <span className="text-slate-500">
                    {formatLocalTime(m.approved_at || m.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
