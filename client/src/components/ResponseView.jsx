import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  HeartHandshake,
  HeartPulse,
  MapPin,
  RadioTower,
  ShieldAlert,
  X,
} from 'lucide-react';
import InfoTip from './InfoTip.jsx';
import TerrainMap from './TerrainMap.jsx';
import {
  describeSectorPlace,
  formatLatLon,
  sectorMetersToLatLon,
} from '../utils/geo.js';

const TIMELINE_LABELS = {
  TRIGGERED: 'SOS Pressed',
  RETRANSMITTED: 'Retried',
  ACKED: 'Relay Confirmed',
  APPROVED: 'Dispatched',
  REJECTED: 'Dismissed',
  RESOLVED: 'Resolved',
};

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
  const [notes, setNotes] = useState({});
  const [showHistory, setShowHistory] = useState(false);
  const [focusedNodeId, setFocusedNodeId] = useState(null);

  const getNote = (key) => notes[key] || '';
  const setNote = (key, val) => setNotes((prev) => ({ ...prev, [key]: val }));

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

  const renderLocationLine = (nodeId) => {
    const soldier = nodeMap.get(nodeId);
    if (!soldier) return null;
    const pos = sectorMetersToLatLon(soldier.x, soldier.y);
    return (
      <button
        type="button"
        onClick={() => setFocusedNodeId(nodeId)}
        className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200 underline underline-offset-2"
      >
        <MapPin className="w-3 h-3 shrink-0" />
        <span>
          {describeSectorPlace(soldier.x, soldier.y)} · {formatLatLon(pos.lat, pos.lon)}
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Zoomable Google-Maps-style Incident Terrain Map for Officer & Command */}
      <TerrainMap
        mode="patrol"
        snapshot={snapshot}
        missingNodeIds={missingNodeIds}
        selectedNodeId={activeFocusId}
        onSelectNode={(n) => setFocusedNodeId(n?.id || null)}
        heightClass="h-[290px]"
        titleOverride="Response Area Terrain Map · Indus Ridge, Leh, Ladakh"
      />

      {/* Top: Pending SOS & Warnings */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            Pending SOS &amp; Warnings ({topCount})
            <InfoTip text="Active SOS emergencies, overdue check-ins, and vital-sign warnings requiring officer attention." />
          </h3>
          {!isOfficer && (
            <span className="text-xs text-slate-400">Officer sign-in required to approve or resolve</span>
          )}
        </div>

        {topCount === 0 ? (
          <p className="text-xs text-slate-400 py-3">
            No pending SOS alerts, overdue check-ins, or vital-sign warnings right now.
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
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                          {isApproved ? 'SOS Dispatched' : 'SOS Emergency'}
                        </span>
                        <span className="text-white font-semibold">
                          {soldier?.callsign || s.node_id}
                        </span>
                        {soldier?.unit && (
                          <span className="text-slate-300">· {formatUnitName(soldier.unit)}</span>
                        )}
                      </div>
                      {renderLocationLine(s.node_id)}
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
                          ? 'Add resolution note (optional)...'
                          : 'Add dispatch or triage note (optional)...'
                      }
                      className="w-full px-2.5 py-1 rounded bg-slate-900/90 border border-slate-800 text-slate-200 text-[11px] focus:outline-none focus:border-cyan-500"
                    />
                  )}

                  {Array.isArray(s.timeline) && s.timeline.length > 0 && (
                    <div className="pt-1 border-t border-rose-500/20 flex flex-wrap gap-1.5 text-[10px]">
                      {s.timeline.map((ev) => (
                        <span
                          key={ev.id}
                          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300"
                          title={`${ev.actor_username} at ${formatLocalTime(ev.created_at)}`}
                        >
                          {TIMELINE_LABELS[ev.event_type] || ev.event_type}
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
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-700 text-slate-200 text-[10px] font-bold">
                        <RadioTower className="w-3 h-3" /> No recent contact
                      </span>
                      <span className="text-white font-semibold">
                        {soldier?.callsign || mc.node_id}
                      </span>
                      {soldier?.unit && (
                        <span className="text-slate-400">· {formatUnitName(soldier.unit)}</span>
                      )}
                      {mc.status === 'acknowledged' && (
                        <span className="text-cyan-300 text-[11px]">· Acknowledged</span>
                      )}
                    </div>
                    <div className="text-slate-300">
                      Check-in overdue by {formatDuration(mc.overdue_sec)} (expected{' '}
                      {formatDuration(mc.expected_interval_sec)})
                    </div>
                    {renderLocationLine(mc.node_id)}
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
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isCritical
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        <HeartPulse className="w-3 h-3" />{' '}
                        {isCritical ? 'Urgent Vitals' : 'Vitals Warning'}
                      </span>
                      <span className="text-white font-semibold">
                        {soldier?.callsign || b.node_id}
                      </span>
                      {soldier?.unit && (
                        <span className="text-slate-400">· {formatUnitName(soldier.unit)}</span>
                      )}
                    </div>
                    <div className="text-slate-300">{b.reasons}</div>
                    {renderLocationLine(b.node_id)}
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
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                      <AlertTriangle className="w-3 h-3" /> Needs attention
                    </span>
                    <span className="text-white font-semibold">{w.callsign}</span>
                    <span className="text-slate-400">· {formatUnitName(w.unit)}</span>
                  </div>
                  <div className="text-slate-300">
                    Heart rate {w.heartRate} bpm · Blood oxygen {w.spo2}% · Temp {w.tempC}°C
                  </div>
                  {renderLocationLine(w.id)}
                </div>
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
        </div>

        {pendingFamily.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">
            No family messages waiting for approval.
          </p>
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
                      Waiting approval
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
                      {s.resolution_note ? ` — "${s.resolution_note}"` : ''}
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
