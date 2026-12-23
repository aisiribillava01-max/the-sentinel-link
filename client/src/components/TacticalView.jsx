import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  Sliders,
  Users,
  X,
  Zap,
} from 'lucide-react';
import FieldMap from './FieldMap.jsx';
import InfoTip from './InfoTip.jsx';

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
    return { label: 'SOS', cls: 'bg-rose-500/20 text-rose-300' };
  }
  if (node?.radioSilent || isMissing || dbNode?.contact_status === 'MISSING') {
    return { label: 'No recent contact', cls: 'bg-slate-700/80 text-slate-300' };
  }
  if (node?.status === 'ABNORMAL' || dbNode?.last_status === 'ABNORMAL') {
    return { label: 'Needs attention', cls: 'bg-amber-500/20 text-amber-300' };
  }
  return { label: 'OK', cls: 'bg-emerald-500/20 text-emerald-300' };
}

export default function TacticalView({
  snapshot,
  packets,
  dbNodes = [],
  missingContacts = [],
  selectedNode,
  onSelectNode,
  onSelectPacketId,
  simCfg,
  metrics,
  latestSos,
  onSendSimCmd,
  onTriggerSos,
  onTriggerAbnormal,
  onToggleNodeSilence,
}) {
  const [simControlsOpen, setSimControlsOpen] = useState(false);
  const [sosTargetId, setSosTargetId] = useState('');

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

  const rosterRows = liveNodes.map((node) => {
    const dbNode = dbNodeMap.get(node.id);
    const pkt = latestPktByNode.get(node.id);
    const isMissing = missingSet.has(node.id);
    const bestReception = pkt?.receptions?.length
      ? pkt.receptions.reduce((a, b) => (b.rssi_dbm > a.rssi_dbm ? b : a))
      : null;
    const rssiDbm = bestReception?.rssi_dbm ?? null;
    return {
      node,
      dbNode,
      pkt,
      rssiDbm,
      isMissing,
      statusInfo: getSoldierStatus(node, dbNode, isMissing),
      lastHeard: formatLastHeard(dbNode?.last_seen_at || pkt?.received_at),
      quality: getLinkQuality(rssiDbm, node.sf),
    };
  });

  const alertRows = rosterRows
    .filter(
      (r) =>
        r.node.status === 'SOS' ||
        r.node.status === 'ABNORMAL' ||
        r.dbNode?.last_status === 'ABNORMAL' ||
        r.isMissing ||
        r.node.radioSilent
    )
    .sort((a, b) => {
      const rank = (r) => (r.node.status === 'SOS' ? 0 : r.node.status === 'ABNORMAL' ? 1 : 2);
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return (a.node.callsign || a.node.id).localeCompare(b.node.callsign || b.node.id);
    });

  const simClockLabel = snapshot
    ? `${Math.floor(snapshot.simTimeSec / 60)}m ${Math.floor(snapshot.simTimeSec % 60)}s`
    : '—';
  const effectiveSosTarget = sosTargetId || selectedNode?.id || liveNodes[0]?.id || '';

  const activeDetails = selectedNode
    ? rosterRows.find((r) => r.node.id === selectedNode.id) || null
    : null;

  return (
    <div className="space-y-5">
      {/* Map + Clicked Soldier Side Panel */}
      <div className={activeDetails ? 'grid lg:grid-cols-3 gap-4 items-start' : ''}>
        <div className={activeDetails ? 'lg:col-span-2' : ''}>
          <FieldMap
            snapshot={snapshot}
            packets={packets}
            missingNodeIds={missingNodeIds}
            selectedNodeId={selectedNode?.id}
            onSelectNode={onSelectNode}
          />
        </div>

        {activeDetails && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-white">{activeDetails.node.callsign}</div>
                <div className="text-[11px] text-slate-400">
                  {activeDetails.node.id} · {activeDetails.node.unit}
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

            <div className="grid grid-cols-2 gap-2">
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400">Heart rate</div>
                <div className="text-white font-semibold">{activeDetails.node.heartRate} bpm</div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400 flex items-center">
                  Blood oxygen / Temp
                  <InfoTip text="Blood oxygen level (SpO2 %) and body temperature (°C)." />
                </div>
                <div className="text-white font-semibold">
                  {activeDetails.node.spo2}% · {activeDetails.node.tempC}°C
                </div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400 flex items-center">
                  Link quality
                  <InfoTip
                    text={
                      activeDetails.rssiDbm != null
                        ? `Measured signal strength (RSSI): ${activeDetails.rssiDbm} dBm.`
                        : 'Estimated from the radio range mode.'
                    }
                  />
                </div>
                <div className="text-white font-semibold">{activeDetails.quality.label}</div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400 flex items-center">
                  Check-in schedule
                  <InfoTip
                    text={`Normal patrol check-in is every 600s; emergency switches to every 10s. Radio range mode: Spreading Factor SF${activeDetails.node.sf}.`}
                  />
                </div>
                <div className="text-cyan-300 font-semibold">
                  Every {activeDetails.node.intervalSec}s
                </div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400">Sector position</div>
                <div className="text-slate-200 font-semibold">
                  {activeDetails.node.x}m, {activeDetails.node.y}m
                </div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400">Last heard</div>
                <div className="text-slate-200 font-semibold">{activeDetails.lastHeard}</div>
              </div>
            </div>
            {activeDetails.node.bufferedCount > 0 && (
              <div className="px-2.5 py-1.5 rounded bg-cyan-950/40 border border-cyan-500/30 text-cyan-200 text-[11px]">
                Offline queue: {activeDetails.node.bufferedCount} message(s) stored on radio waiting
                for gateway contact.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Alerts List + SOS Status */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Alerts List (SOS first, then Needs attention) */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Alerts ({alertRows.length})
            </h3>
          </div>
          <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
            {alertRows.length === 0 ? (
              <p className="text-slate-500">
                No active alerts. All soldiers are reporting normal vitals.
              </p>
            ) : (
              alertRows.map(({ node, statusInfo, lastHeard }) => {
                const isSos = node.status === 'SOS';
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => onSelectNode(node)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition ${
                      isSos
                        ? 'border-rose-500/50 bg-rose-950/35 hover:bg-rose-950/55'
                        : 'border-amber-500/40 bg-amber-950/25 hover:bg-amber-950/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {node.callsign}{' '}
                        <span className="text-[11px] font-normal text-slate-400">
                          · {node.unit}
                        </span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusInfo.cls}`}
                      >
                        {statusInfo.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300 mt-1 flex items-center justify-between">
                      <span>
                        HR {node.heartRate} bpm · SpO2 {node.spo2}% · {node.tempC}°C
                      </span>
                      <span className="text-slate-400">{lastHeard}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Dedicated SOS Panel */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center">
              SOS Status
              <InfoTip text="Shows whether soldier SOS alerts were confirmed back to their radio and how fast they arrived." />
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-400 flex items-center">
                Gateway confirmation
                <InfoTip text="Downlink acknowledgment (ACK) signal confirming a gateway received the SOS." />
              </div>
              <div className={latestSos?.acked ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'}>
                {latestSos ? (latestSos.acked ? 'Confirmed' : 'Waiting') : 'Standby'}
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-400">Retry attempts</div>
              <div className="text-white font-bold font-mono">
                {latestSos ? `${latestSos.attempts} / 5` : '0 / 5'}
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-400 flex items-center">
                Avg alert delay
                <InfoTip text="Average time from SOS button press until the first gateway receives it." />
              </div>
              <div className="text-cyan-300 font-bold font-mono">
                {Number(metrics.avgSosLatencySec || 0).toFixed(2)}s
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-400 flex items-center">
                Avg confirm delay
                <InfoTip text="Average total time until the soldier radio receives gateway ACK confirmation." />
              </div>
              <div className="text-violet-300 font-bold font-mono">
                {Number(metrics.avgSosAckLatencySec || 0).toFixed(2)}s
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Soldier Roster */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            Soldier roster ({rosterRows.length})
          </h3>
          <span className="text-xs text-slate-400">Click a row or map dot for details</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-2.5">Callsign</th>
                <th className="p-2.5">Unit</th>
                <th className="p-2.5">Status</th>
                <th className="p-2.5">Last heard</th>
                <th className="p-2.5">Heart rate</th>
                <th className="p-2.5">
                  <span className="inline-flex items-center">
                    Link quality
                    <InfoTip text="Radio signal strength (RSSI): Good (>= -115 dBm), Fair (-125 to -115 dBm), or Weak (< -125 dBm)." />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rosterRows.map(({ node, pkt, statusInfo, lastHeard, quality }) => (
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
                  <td className="p-2.5 text-white font-semibold">{node.callsign}</td>
                  <td className="p-2.5 text-slate-300">{node.unit}</td>
                  <td className="p-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusInfo.cls}`}>
                        {statusInfo.label}
                      </span>
                      {node.bufferedCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px]">
                          {node.bufferedCount} queued
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-2.5 text-slate-300">{lastHeard}</td>
                  <td className="p-2.5 text-slate-200 font-mono">{node.heartRate} bpm</td>
                  <td className="p-2.5">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${quality.cls}`}>
                      {quality.label}
                    </span>
                  </td>
                </tr>
              ))}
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
            {simControlsOpen
              ? 'Click to collapse'
              : `Sim clock: ${simClockLabel} · Expand for gateways, mobility & Trigger SOS`}
          </span>
        </button>

        {simControlsOpen && (
          <div className="px-4 pb-4 pt-2 border-t border-slate-800 grid md:grid-cols-3 gap-4 text-xs">
            {/* Sim Clock & Trigger SOS */}
            <div className="space-y-3">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-1">
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  Sim clock
                </div>
                <div className="text-lg font-bold text-white font-mono">{simClockLabel}</div>
                <div className="text-[11px] text-slate-400">
                  {snapshot ? `${snapshot.timeScale}x speed` : 'Awaiting simulator'}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-2">
                <label className="block text-[11px] font-medium text-slate-300">
                  Test patrol &amp; emergency scenarios
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={effectiveSosTarget}
                    onChange={(e) => setSosTargetId(e.target.value)}
                    disabled={liveNodes.length === 0}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 disabled:opacity-40"
                  >
                    {liveNodes.length === 0 ? (
                      <option value="">No soldiers online</option>
                    ) : (
                      liveNodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.callsign} ({n.unit})
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    disabled={!effectiveSosTarget}
                    onClick={() => onTriggerSos(effectiveSosTarget || null)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 font-semibold text-white shrink-0"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    Trigger SOS
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  <button
                    type="button"
                    disabled={!effectiveSosTarget}
                    onClick={() => onTriggerAbnormal?.(effectiveSosTarget || null)}
                    className="px-2.5 py-1 rounded bg-amber-600/80 hover:bg-amber-500 disabled:opacity-40 text-white font-medium"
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
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-medium"
                      >
                        {silent ? 'Restore radio' : 'Cut radio'}
                      </button>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Gateway & Mobility Controls */}
            <div className="md:col-span-2 rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-3">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center">
                Gateway &amp; Mobility controls
                <InfoTip text="Adjust simulated drone path, speed, backup tower, and automatic emergency retry rules." />
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1 flex items-center">
                    Drone flight pattern
                    <InfoTip text="Path flown by the mobile UAV drone gateway across the 200m x 1000m patrol zone." />
                  </label>
                  <select
                    value={simCfg.uavModel || 'linear'}
                    onChange={(e) =>
                      onSendSimCmd({ type: 'set_options', uavModel: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                  >
                    <option value="linear">Corridor Patrol (Linear)</option>
                    <option value="gauss_markov">Smooth Random (Gauss-Markov)</option>
                    <option value="random_waypoint">Random Waypoint</option>
                    <option value="static">Hovering (Static Center)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">
                    Drone speed: {simCfg.uavSpeedMs ?? '—'} m/s
                  </label>
                  <input
                    type="range"
                    min="5"
                    max="30"
                    step="1"
                    disabled={!snapshot}
                    value={simCfg.uavSpeedMs ?? 10}
                    onChange={(e) =>
                      onSendSimCmd({ type: 'set_options', uavSpeedMs: Number(e.target.value) })
                    }
                    className="w-full accent-emerald-500 disabled:opacity-40"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">
                    Simulation speed: {snapshot?.timeScale ?? '—'}x
                  </label>
                  <input
                    type="range"
                    min="10"
                    max="240"
                    step="10"
                    disabled={!snapshot}
                    value={snapshot?.timeScale ?? 60}
                    onChange={(e) =>
                      onSendSimCmd({ type: 'set_options', timeScale: Number(e.target.value) })
                    }
                    className="w-full accent-cyan-400 disabled:opacity-40"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                {[
                  {
                    label: 'Backup tower',
                    active: simCfg.redundantGateway,
                    toggle: { redundantGateway: !simCfg.redundantGateway },
                    onClass: 'bg-violet-600/30 border-violet-400 text-violet-200',
                  },
                  {
                    label: simCfg.uavFailed ? 'Drone: Offline' : 'Drone: Online',
                    active: !simCfg.uavFailed,
                    toggle: { uavFailed: !simCfg.uavFailed },
                    onClass: 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200',
                    offClass: 'bg-rose-600/30 border-rose-400 text-rose-200',
                  },
                  {
                    label: simCfg.towerFailed ? 'Backup tower: Offline' : 'Backup tower: Online',
                    active: !simCfg.towerFailed,
                    toggle: { towerFailed: !simCfg.towerFailed },
                    onClass: 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200',
                    offClass: 'bg-rose-600/30 border-rose-400 text-rose-200',
                  },
                  {
                    label: 'Fast emergency updates (10s)',
                    active: simCfg.adaptiveInterval,
                    toggle: { adaptiveInterval: !simCfg.adaptiveInterval },
                    onClass: 'bg-amber-600/25 border-amber-400 text-amber-200',
                  },
                  {
                    label: 'SOS retry until confirmed',
                    active: simCfg.sosAckRetransmit,
                    toggle: { sosAckRetransmit: !simCfg.sosAckRetransmit },
                    onClass: 'bg-cyan-600/25 border-cyan-400 text-cyan-200',
                  },
                  {
                    label: 'Offline store-and-forward',
                    active: simCfg.storeAndForward ?? true,
                    toggle: { storeAndForward: !(simCfg.storeAndForward ?? true) },
                    onClass: 'bg-sky-600/25 border-sky-400 text-sky-200',
                  },
                ].map((btn) => (
                  <button
                    key={btn.label}
                    onClick={() => onSendSimCmd({ type: 'set_options', ...btn.toggle })}
                    className={`px-2 py-1 rounded border transition ${
                      btn.active
                        ? btn.onClass
                        : btn.offClass || 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
