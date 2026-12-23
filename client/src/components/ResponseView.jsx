import React, { useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  HeartHandshake,
  MapPin,
  Navigation,
  ShieldAlert,
  X,
} from 'lucide-react';
import TerrainMap from './TerrainMap.jsx';
import {
  assessSoldierCondition,
  describeSectorPlace,
  findNearbyRescuers,
  formatDistance,
  formatLatLon,
  getSoldierRealName,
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
  rescueAssignments = [],
  familyMessages = [],
  isOfficer,
  onDecideSos,
  onDecideMissingContact,
  onAckVitalsBreach,
  onDispatchRescue,
  onCompleteRescue,
  onSendFamilyReassurance,
  onDecideFamily,
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [focusedNodeId, setFocusedNodeId] = useState(null);
  const [selectedRescueByTarget, setSelectedRescueByTarget] = useState({});
  const [reassureNodeId, setReassureNodeId] = useState('');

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

  const activeRescueByTarget = new Map();
  for (const r of rescueAssignments) {
    if (r.status === 'dispatched' && !activeRescueByTarget.has(r.target_node_id)) {
      activeRescueByTarget.set(r.target_node_id, r);
    }
  }

  const topCount = openSos.length + openMissing.length + openBreaches.length + extraWarnings.length;
  const historyCount = closedSos.length + decidedFamily.length;

  const activeFocusId =
    focusedNodeId ||
    openSos[0]?.node_id ||
    openMissing[0]?.node_id ||
    openBreaches[0]?.node_id ||
    extraWarnings[0]?.id ||
    null;
  const effectiveReassureNodeId = reassureNodeId || nodes[0]?.id || 'SLD-001';

  const renderVitalsCondition = (nodeId, { isMissing = false, breachSeverity = null, extraText = '' } = {}) => {
    const soldier = nodeMap.get(nodeId);
    const assessment = assessSoldierCondition(soldier, { isMissing, breachSeverity });
    const sevClass =
      assessment.severity === 'Critical'
        ? 'text-rose-300'
        : assessment.severity === 'Warning'
        ? 'text-amber-300'
        : assessment.severity === 'Overdue'
        ? 'text-slate-300'
        : 'text-emerald-300';

    return (
      <div className="space-y-1">
        {soldier ? (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span
              className={
                soldier.heartRate >= 115 || soldier.heartRate < 50
                  ? 'text-rose-300 font-bold'
                  : 'text-slate-200'
              }
            >
              HR {soldier.heartRate} bpm
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={
                soldier.spo2 <= 93 ? 'text-rose-300 font-bold' : 'text-slate-200'
              }
            >
              SpO2 {soldier.spo2}%
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={
                soldier.tempC >= 37.8 || soldier.tempC <= 35.5
                  ? 'text-amber-300 font-bold'
                  : 'text-slate-200'
              }
            >
              {soldier.tempC}°C
            </span>
          </div>
        ) : (
          <div className="text-[11px] text-slate-400">Live vitals unavailable</div>
        )}
        <div className={`text-[11px] font-medium ${sevClass}`}>
          {assessment.severity}: {assessment.summary}
          {extraText ? ` · ${extraText}` : ''}
        </div>
      </div>
    );
  };

  const renderLocation = (nodeId) => {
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

  const renderRescueControl = (nodeId, incidentId, conditionSummary) => {
    const soldier = nodeMap.get(nodeId);
    const activeRescue = activeRescueByTarget.get(nodeId);

    if (activeRescue) {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-[11px] font-medium">
            <Navigation className="w-3 h-3" />
            Rescue: {activeRescue.rescue_callsign} (
            {formatDistance(activeRescue.distance_m)})
          </span>
          {isOfficer && (
            <button
              type="button"
              onClick={() => onCompleteRescue?.(activeRescue.id)}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
            >
              Reached
            </button>
          )}
        </div>
      );
    }

    if (!isOfficer || !soldier) return null;

    const nearby = findNearbyRescuers(soldier, nodes, missingNodeIds, 4);
    if (nearby.length === 0) {
      return <span className="text-[11px] text-slate-500">No nearby healthy patrols</span>;
    }

    const chosenId = selectedRescueByTarget[nodeId] || nearby[0].node.id;
    const chosenItem = nearby.find((c) => c.node.id === chosenId) || nearby[0];

    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <select
          value={chosenItem.node.id}
          onChange={(e) =>
            setSelectedRescueByTarget((prev) => ({ ...prev, [nodeId]: e.target.value }))
          }
          className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100 max-w-[190px]"
          title="Nearby healthy patrol units sorted by distance"
        >
          {nearby.map((c) => (
            <option key={c.node.id} value={c.node.id}>
              {c.node.callsign} ({c.distanceLabel} · {formatUnitName(c.node.unit)})
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() =>
            onDispatchRescue?.({
              targetNodeId: nodeId,
              rescueNodeId: chosenItem.node.id,
              rescueCallsign: chosenItem.node.callsign,
              distanceM: chosenItem.distanceM,
              incidentId: incidentId || null,
              conditionSummary,
            })
          }
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold shrink-0"
        >
          <Navigation className="w-3 h-3" />
          Send Rescue
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Zoomable Google-Maps-style Incident Terrain Map (with live rescue route lines) */}
      <TerrainMap
        mode="patrol"
        snapshot={snapshot}
        missingNodeIds={missingNodeIds}
        rescueAssignments={rescueAssignments}
        selectedNodeId={activeFocusId}
        onSelectNode={(n) => setFocusedNodeId(n?.id || null)}
        heightClass="h-[290px]"
        titleOverride="Medical Triage & Rescue Map · Kupwara–Keran Sector, Jammu & Kashmir"
      />

      {/* Top: Pending SOS & Warnings with Vitals, Condition, Location & Nearby Rescue Dispatch */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            Pending SOS &amp; Medical Triage ({topCount})
          </h3>
          {!isOfficer && (
            <span className="text-xs text-slate-400">Officer sign-in required to dispatch or approve</span>
          )}
        </div>

        {topCount === 0 ? (
          <p className="text-xs text-slate-400 p-4">
            No pending SOS emergencies, overdue check-ins, or vital-sign warnings right now.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Alert &amp; Soldier</th>
                  <th className="p-3">Vitals &amp; Medical Condition</th>
                  <th className="p-3">Place &amp; Lat / Lon</th>
                  <th className="p-3 text-right">Nearby Rescue &amp; Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {openSos.map((s) => {
                  const soldier = nodeMap.get(s.node_id);
                  const isApproved = s.status === 'approved';
                  const assessment = assessSoldierCondition(soldier);
                  return (
                    <tr key={`sos-${s.id}`} className="bg-rose-950/15 hover:bg-rose-950/25">
                      <td className="p-3 align-top">
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                          {isApproved ? 'SOS Dispatched' : 'SOS Emergency'}
                        </span>
                        <div className="text-white font-semibold mt-1">
                          {getSoldierRealName(s.node_id)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {soldier?.callsign || s.node_id}
                          {soldier?.unit ? ` · ${formatUnitName(soldier.unit)}` : ''}
                        </div>
                      </td>
                      <td className="p-3 align-top">
                        {renderVitalsCondition(s.node_id, {
                          extraText: isApproved ? `Approved by ${s.decided_by || 'Officer'}` : '',
                        })}
                      </td>
                      <td className="p-3 align-top">{renderLocation(s.node_id)}</td>
                      <td className="p-3 align-top text-right space-y-2">
                        {renderRescueControl(s.node_id, s.incident_id, assessment.summary)}
                        {isOfficer && (
                          <div className="flex justify-end gap-1.5">
                            {s.status === 'pending' ? (
                              <>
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
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onDecideSos(s.id, 'resolved')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-medium"
                              >
                                <CheckCheck className="w-3.5 h-3.5" /> Mark Resolved
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {openMissing.map((mc) => {
                  const soldier = nodeMap.get(mc.node_id);
                  const assessment = assessSoldierCondition(soldier, { isMissing: true });
                  return (
                    <tr key={`mc-${mc.id}`} className="hover:bg-slate-800/40">
                      <td className="p-3 align-top">
                        <span className="px-2 py-0.5 rounded-full bg-slate-700 text-slate-200 text-[10px] font-bold">
                          No recent contact
                        </span>
                        <div className="text-white font-semibold mt-1">
                          {getSoldierRealName(mc.node_id)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {soldier?.callsign || mc.node_id}
                          {soldier?.unit ? ` · ${formatUnitName(soldier.unit)}` : ''}
                        </div>
                      </td>
                      <td className="p-3 align-top">
                        {renderVitalsCondition(mc.node_id, {
                          isMissing: true,
                          extraText: `Overdue by ${formatDuration(mc.overdue_sec)}`,
                        })}
                      </td>
                      <td className="p-3 align-top">{renderLocation(mc.node_id)}</td>
                      <td className="p-3 align-top text-right space-y-2">
                        {renderRescueControl(mc.node_id, null, assessment.summary)}
                        {isOfficer && (
                          <div className="flex justify-end gap-1.5">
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
                      </td>
                    </tr>
                  );
                })}

                {openBreaches.map((b) => {
                  const soldier = nodeMap.get(b.node_id);
                  const isCritical = b.severity === 'CRITICAL';
                  const assessment = assessSoldierCondition(soldier, { breachSeverity: b.severity });
                  return (
                    <tr key={`br-${b.id}`} className="hover:bg-slate-800/40">
                      <td className="p-3 align-top">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isCritical
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {isCritical ? 'Urgent Vitals' : 'Vitals Warning'}
                        </span>
                        <div className="text-white font-semibold mt-1">
                          {getSoldierRealName(b.node_id)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {soldier?.callsign || b.node_id}
                          {soldier?.unit ? ` · ${formatUnitName(soldier.unit)}` : ''}
                        </div>
                      </td>
                      <td className="p-3 align-top">
                        {renderVitalsCondition(b.node_id, {
                          breachSeverity: b.severity,
                          extraText: b.reasons,
                        })}
                      </td>
                      <td className="p-3 align-top">{renderLocation(b.node_id)}</td>
                      <td className="p-3 align-top text-right space-y-2">
                        {renderRescueControl(b.node_id, null, assessment.summary)}
                        {isOfficer && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => onAckVitalsBreach?.(b.id)}
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                            >
                              Acknowledge
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {extraWarnings.map((w) => {
                  const assessment = assessSoldierCondition(w);
                  return (
                    <tr key={`warn-${w.id}`} className="hover:bg-slate-800/40">
                      <td className="p-3 align-top">
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                          Needs attention
                        </span>
                        <div className="text-white font-semibold mt-1">
                          {getSoldierRealName(w.id)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {w.callsign} · {formatUnitName(w.unit)}
                        </div>
                      </td>
                      <td className="p-3 align-top">{renderVitalsCondition(w.id)}</td>
                      <td className="p-3 align-top">{renderLocation(w.id)}</td>
                      <td className="p-3 align-top text-right space-y-2">
                        {renderRescueControl(w.id, null, assessment.summary)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Below: Family Messages Waiting for Approval + Quick Reassurance */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-emerald-400" />
            Family Messages Waiting for Approval ({pendingFamily.length})
          </h3>
          {isOfficer && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={effectiveReassureNodeId}
                onChange={(e) => setReassureNodeId(e.target.value)}
                className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-100"
              >
                {nodes.length === 0 ? (
                  <option value="SLD-001">Rohan Sharma (ALPHA-01)</option>
                ) : (
                  nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {getSoldierRealName(n.id)} ({n.callsign})
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                onClick={() => onSendFamilyReassurance?.(effectiveReassureNodeId)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
              >
                <Check className="w-3.5 h-3.5" />
                Send &quot;He is Alright&quot;
              </button>
            </div>
          )}
        </div>

        {pendingFamily.length === 0 ? (
          <p className="text-xs text-slate-400 p-4">No family messages waiting for approval.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Soldier &amp; Family</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Message for Family</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {pendingFamily.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-800/40">
                    <td className="p-3 whitespace-nowrap">
                      <div className="text-white font-semibold">
                        {m.soldier_name || getSoldierRealName(m.node_id)}
                      </div>
                      <div className="text-[11px] text-slate-400">{m.soldier_label}</div>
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
