import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  MapPin,
  Search,
  Sliders,
  Users,
  X,
  Zap,
} from 'lucide-react';
import FieldMap from './FieldMap.jsx';
import InfoTip from './InfoTip.jsx';
import {
  assessSoldierCondition,
  describeSectorPlace,
  formatDistance,
  formatLatLon,
  getSoldierRealName,
  sectorMetersToLatLon,
} from '../utils/geo.js';

function formatLastHeard(utcTimestamp) {
  if (!utcTimestamp) return 'Not heard yet';
  const iso = utcTimestamp.includes('T')
    ? utcTimestamp
    : `${utcTimestamp.replace(' ', 'T')}Z`;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return utcTimestamp;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec} sec ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr} hr ago`;
}

function formatUnitName(unit) {
  if (!unit) return '—';
  const m = String(unit).match(/^SQUAD-(\d+)$/i);
  return m ? `Squad ${m[1]}` : unit;
}

function getLinkQuality(rssiDbm, sf) {
  if (typeof rssiDbm === 'number') {
    if (rssiDbm >= -115) return { label: 'Good', cls: 'bg-emerald-500/20 text-emerald-300' };
    if (rssiDbm >= -125) return { label: 'Fair', cls: 'bg-amber-500/20 text-amber-300' };
    return { label: 'Weak', cls: 'bg-rose-500/20 text-rose-300' };
  }
  if (typeof sf === 'number') {
    if (sf <= 8) return { label: 'Good', cls: 'bg-emerald-500/20 text-emerald-300' };
    if (sf <= 10) return { label: 'Fair', cls: 'bg-amber-500/20 text-amber-300' };
    return { label: 'Weak', cls: 'bg-rose-500/20 text-rose-300' };
  }
  return { label: 'Weak', cls: 'bg-slate-700 text-slate-300' };
}

function getSoldierStatus(node, dbNode, isMissing) {
  if (node?.status === 'SOS') {
    return { label: 'SOS', cls: 'bg-rose-500/20 text-rose-300', rank: 0 };
  }
  if (node?.status === 'ABNORMAL' || dbNode?.last_status === 'ABNORMAL') {
    return { label: 'Needs attention', cls: 'bg-amber-500/20 text-amber-300', rank: 1 };
  }
  if (node?.radioSilent || isMissing || dbNode?.contact_status === 'MISSING') {
    return { label: 'No recent contact', cls: 'bg-slate-700/80 text-slate-300', rank: 2 };
  }
  return { label: 'OK', cls: 'bg-emerald-500/20 text-emerald-300', rank: 3 };
}

function describeAlertReason(node, isMissing) {
  if (node.status === 'SOS') return 'Emergency SOS activated';
  if (isMissing || node.radioSilent) return 'Missed patrol check-in';
  const issues = [];
  if (node.heartRate >= 115 || node.heartRate < 50) issues.push(`Heart rate ${node.heartRate} bpm`);
  if (node.spo2 <= 93) issues.push(`Oxygen ${node.spo2}%`);
  if (node.tempC >= 37.8 || node.tempC <= 35.5) issues.push(`Temp ${node.tempC}°C`);
  return issues.length > 0 ? issues.join(' · ') : 'Vitals outside normal range';
}

export default function TacticalView({
  snapshot,
  packets,
  dbNodes = [],
  missingContacts = [],
  rescueAssignments = [],
  selectedNode,
  onSelectNode,
  onSelectPacketId,
  simCfg,
  onSendSimCmd,
  onTriggerSos,
  onTriggerAbnormal,
  onToggleNodeSilence,
}) {
  const [simControlsOpen, setSimControlsOpen] = useState(false);
  const [sosTargetId, setSosTargetId] = useState('');
  const [rosterQuery, setRosterQuery] = useState('');

  const liveNodes = snapshot?.nodes || [];
  const dbNodeMap = new Map(dbNodes.map((n) => [n.node_id, n]));
  const missingNodeIds = missingContacts
    .filter((m) => m.status !== 'found')
    .map((m) => m.node_id);
  const missingSet = new Set(missingNodeIds);
  const latestPktByNode = new Map();
  for (const p of packets) {
    if (!latestPktByNode.has(p.node_id)) {
      latestPktByNode.set(p.node_id, p);
    }
  }

  const rosterRows = liveNodes
    .map((node) => {
      const dbNode = dbNodeMap.get(node.id);
      const pkt = latestPktByNode.get(node.id);
      const isMissing = missingSet.has(node.id);
      const bestReception = pkt?.receptions?.length
        ? pkt.receptions.reduce((a, b) => (b.rssi_dbm > a.rssi_dbm ? b : a))
        : null;
      const rssiDbm = bestReception?.rssi_dbm ?? null;
      const geo = sectorMetersToLatLon(node.x, node.y, node.id);
      const place = describeSectorPlace(node.x, node.y, node.id);
      return {
        node,
        dbNode,
        pkt,
        rssiDbm,
        isMissing,
        geo,
        place,
        coordsLabel: formatLatLon(geo.lat, geo.lon),
        realName: getSoldierRealName(node.id),
        unitLabel: formatUnitName(node.unit),
        statusInfo: getSoldierStatus(node, dbNode, isMissing),
        lastHeard: formatLastHeard(dbNode?.last_seen_at || pkt?.received_at),
        quality: getLinkQuality(rssiDbm, node.sf),
      };
    })
    .sort((a, b) => {
      if (a.statusInfo.rank !== b.statusInfo.rank) {
        return a.statusInfo.rank - b.statusInfo.rank;
      }
      return (a.node.callsign || a.node.id).localeCompare(b.node.callsign || b.node.id);
    });

  const normalizedQuery = rosterQuery.trim().toLowerCase();
  const filteredRoster = normalizedQuery
    ? rosterRows.filter(({ node, unitLabel, statusInfo, place }) =>
        `${node.callsign} ${node.id} ${unitLabel} ${node.unit} ${place} ${statusInfo.label}`
          .toLowerCase()
          .includes(normalizedQuery)
      )
    : rosterRows;

  const alertRows = rosterRows.filter((r) => r.statusInfo.rank < 3);
  const effectiveSosTarget = sosTargetId || selectedNode?.id || liveNodes[0]?.id || '';

  const activeDetails = selectedNode
    ? rosterRows.find((r) => r.node.id === selectedNode.id) || null
    : null;
  const activeRescueForSelected = activeDetails
    ? rescueAssignments.find(
        (r) => r.target_node_id === activeDetails.node.id && r.status === 'dispatched'
      ) || null
    : null;
  const selectedCondition = activeDetails
    ? assessSoldierCondition(activeDetails.node, { isMissing: activeDetails.isMissing })
    : null;

  return (
    <div className="space-y-5">
      {/* Zoomable Terrain Map + Clicked Soldier Detail Side Panel */}
      <div className={activeDetails ? 'grid lg:grid-cols-3 gap-4 items-start' : ''}>
        <div className={activeDetails ? 'lg:col-span-2' : ''}>
          <FieldMap
            snapshot={snapshot}
            packets={packets}
            missingNodeIds={missingNodeIds}
            rescueAssignments={rescueAssignments}
            selectedNodeId={selectedNode?.id}
            onSelectNode={onSelectNode}
          />
        </div>

        {activeDetails && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-white">{activeDetails.realName}</div>
                <div className="text-[11px] text-slate-400">
                  {activeDetails.node.callsign} · {activeDetails.unitLabel}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${activeDetails.statusInfo.cls}`}
                >
                  {activeDetails.statusInfo.label}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectNode(null)}
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                  aria-label="Close soldier details"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-emerald-400" />
                Location &amp; Coordinates
              </div>
              <div className="text-white font-semibold">{activeDetails.place}</div>
              <div className="text-emerald-300 font-mono text-[11px]">
                {activeDetails.coordsLabel}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400">Heart rate</div>
                <div className="text-white font-semibold">{activeDetails.node.heartRate} bpm</div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400">Oxygen / Temp</div>
                <div className="text-white font-semibold">
                  {activeDetails.node.spo2}% · {activeDetails.node.tempC}°C
                </div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400">Signal</div>
                <div className="text-white font-semibold">{activeDetails.quality.label}</div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400">Last heard</div>
                <div className="text-slate-200 font-semibold">{activeDetails.lastHeard}</div>
              </div>
            </div>

            {selectedCondition && (
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px]">
                <span className="text-slate-400">Condition: </span>
                <span className="text-slate-200 font-medium">{selectedCondition.summary}</span>
              </div>
            )}

            {activeRescueForSelected && (
              <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-[11px] font-medium">
                Rescue en route: {activeRescueForSelected.rescue_callsign} (
                {formatDistance(activeRescueForSelected.distance_m)})
              </div>
            )}
          </div>
        )}
      </div>

      {/* Active Alerts List (SOS first, then Needs attention) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            Alerts ({alertRows.length})
            <InfoTip text="Active emergencies listed with SOS first, followed by vital-sign warnings and overdue check-ins." />
          </h3>
          {alertRows.length > 0 && (
            <span className="text-[11px] text-slate-400">Click any alert to zoom on map</span>
          )}
        </div>
        {alertRows.length === 0 ? (
          <p className="text-slate-400 py-1.5">
            No active alerts. All soldiers are reporting within normal range.
          </p>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-2">
            {alertRows.map(({ node, unitLabel, place, coordsLabel, statusInfo, lastHeard, isMissing }) => {
              const isSos = node.status === 'SOS';
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelectNode(node)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition ${
                    isSos
                      ? 'border-rose-500/50 bg-rose-950/35 hover:bg-rose-950/55'
                      : isMissing
                      ? 'border-slate-600/60 bg-slate-950/70 hover:bg-slate-800/70'
                      : 'border-amber-500/40 bg-amber-950/25 hover:bg-amber-950/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {node.callsign}{' '}
                      <span className="text-[11px] font-normal text-slate-400">· {unitLabel}</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusInfo.cls}`}
                    >
                      {statusInfo.label}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1">
                    {describeAlertReason(node, isMissing)}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1 flex items-center justify-between gap-2">
                    <span className="truncate">
                      {place} · {coordsLabel}
                    </span>
                    <span className="shrink-0">{lastHeard}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Straightforward Soldier Roster */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            Soldier roster ({filteredRoster.length}
            {normalizedQuery ? ` of ${rosterRows.length}` : ''})
          </h3>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={rosterQuery}
              onChange={(e) => setRosterQuery(e.target.value)}
              placeholder="Search soldier, unit, place..."
              className="pl-7 pr-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 sticky top-0">
              <tr>
                <th className="p-2.5">Soldier</th>
                <th className="p-2.5">Status</th>
                <th className="p-2.5">Place &amp; Lat / Lon</th>
                <th className="p-2.5">Vitals</th>
                <th className="p-2.5">Signal</th>
                <th className="p-2.5">Last heard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filteredRoster.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">
                    {rosterRows.length === 0
                      ? 'Waiting for patrol check-ins...'
                      : 'No soldiers match your search.'}
                  </td>
                </tr>
              ) : (
                filteredRoster.map(
                  ({ node, realName, unitLabel, place, coordsLabel, pkt, statusInfo, lastHeard, quality }) => (
                    <tr
                      key={node.id}
                      onClick={() => {
                        onSelectNode(node);
                        if (pkt?.packet_id) onSelectPacketId?.(pkt.packet_id);
                      }}
                      className={`cursor-pointer hover:bg-slate-800/50 ${
                        selectedNode?.id === node.id ? 'bg-slate-800/60' : ''
                      }`}
                    >
                      <td className="p-2.5">
                        <div className="text-white font-semibold">{realName}</div>
                        <div className="text-[11px] text-slate-400">
                          {node.callsign} · {unitLabel}
                        </div>
                      </td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusInfo.cls}`}
                        >
                          {statusInfo.label}
                        </span>
                      </td>
                      <td className="p-2.5">
                        <div className="text-slate-200">{place}</div>
                        <div className="text-[10px] font-mono text-slate-400">{coordsLabel}</div>
                      </td>
                      <td className="p-2.5">
                        <div className="text-slate-200 font-mono">{node.heartRate} bpm</div>
                        <div className="text-[11px] text-slate-400">
                          {node.spo2}% O2 · {node.tempC}°C
                        </div>
                      </td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${quality.cls}`}
                        >
                          {quality.label}
                        </span>
                      </td>
                      <td className="p-2.5 text-slate-300">{lastHeard}</td>
                    </tr>
                  )
                )
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Collapsed Training / Simulation Controls */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <button
          type="button"
          onClick={() => setSimControlsOpen((prev) => !prev)}
          aria-expanded={simControlsOpen}
          className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-800/40 transition"
        >
          <span className="text-sm font-semibold text-white flex items-center gap-2">
            {simControlsOpen ? (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400" />
            )}
            <Sliders className="w-4 h-4 text-cyan-400" />
            Training / simulation controls
          </span>
          <span className="text-xs text-slate-400">
            {simControlsOpen ? 'Click to collapse' : 'Expand for scenario tests'}
          </span>
        </button>

        {simControlsOpen && (
          <div className="px-4 pb-4 pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={effectiveSosTarget}
                onChange={(e) => setSosTargetId(e.target.value)}
                disabled={liveNodes.length === 0}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 disabled:opacity-40"
              >
                {liveNodes.length === 0 ? (
                  <option value="">No soldiers online</option>
                ) : (
                  liveNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.callsign} ({formatUnitName(n.unit)})
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                disabled={!effectiveSosTarget}
                onClick={() => onTriggerSos(effectiveSosTarget || null)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 font-semibold text-white"
              >
                <Zap className="w-3.5 h-3.5" />
                Trigger SOS
              </button>
              <button
                type="button"
                disabled={!effectiveSosTarget}
                onClick={() => onTriggerAbnormal?.(effectiveSosTarget || null)}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600/80 hover:bg-amber-500 disabled:opacity-40 text-white font-medium"
              >
                Simulate vitals warning
              </button>
              {(() => {
                const targetObj = liveNodes.find((n) => n.id === effectiveSosTarget);
                const silent = Boolean(targetObj?.radioSilent);
                return (
                  <button
                    type="button"
                    disabled={!effectiveSosTarget}
                    onClick={() => onToggleNodeSilence?.(effectiveSosTarget, !silent)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-medium"
                  >
                    {silent ? 'Restore radio' : 'Cut radio'}
                  </button>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onSendSimCmd({ type: 'set_options', uavFailed: !simCfg.uavFailed })
                }
                className={`px-2.5 py-1.5 rounded-lg border transition ${
                  !simCfg.uavFailed
                    ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200'
                    : 'bg-rose-600/30 border-rose-400 text-rose-200'
                }`}
              >
                {simCfg.uavFailed ? 'Drone: Offline' : 'Drone: Online'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onSendSimCmd({ type: 'set_options', towerFailed: !simCfg.towerFailed })
                }
                className={`px-2.5 py-1.5 rounded-lg border transition ${
                  !simCfg.towerFailed
                    ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200'
                    : 'bg-rose-600/30 border-rose-400 text-rose-200'
                }`}
              >
                {simCfg.towerFailed ? 'Backup tower: Offline' : 'Backup tower: Online'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
