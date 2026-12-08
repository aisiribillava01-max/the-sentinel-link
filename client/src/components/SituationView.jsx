import React, { useState } from 'react';
import { Zap, ChevronDown, ChevronRight, Users, AlertCircle, SlidersHorizontal } from 'lucide-react';
import FieldMap from './FieldMap.jsx';
import InfoTip from './InfoTip.jsx';

export default function SituationView({
  snapshot,
  packets,
  sosEvents,
  missingContacts = [],
  selectedNode,
  onSelectNode,
  onTriggerSos,
  onTriggerAbnormal,
  onToggleNodeSilence,
  onSendSimCmd,
}) {
  const [controlsOpen, setControlsOpen] = useState(false);

  const metrics = snapshot?.metrics || {};
  const simCfg = snapshot?.config || {};
  const nodes = snapshot?.nodes || [];
  const latestSos = sosEvents[0] || null;
  const activeAlerts = sosEvents.filter((s) => s.status === 'pending');
  const openMissing = missingContacts.filter((m) => m.status !== 'found');
  const missingNodeIds = openMissing.map((m) => m.node_id);

  const kpis = [
    {
      label: 'Simulation clock',
      tip: 'Simulated patrol elapsed time and simulation speed multiplier.',
      value: snapshot
        ? `${Math.floor(snapshot.simTimeSec / 60)}m ${Math.floor(snapshot.simTimeSec % 60)}s`
        : '--',
      sub: snapshot ? `${snapshot.timeScale}x speed` : 'Awaiting simulator',
    },
    {
      label: 'Delivery rate',
      tip: 'Data Extraction Rate (DER): percentage of sent LoRa packets received cleanly without loss or collision.',
      value: snapshot && metrics.der != null ? `${(metrics.der * 100).toFixed(1)}%` : '--',
      sub: snapshot
        ? `${metrics.deliveredPackets || 0} of ${metrics.generatedPackets || 0} messages`
        : '--',
    },
    {
      label: 'Signal strength',
      tip: 'Average RSSI (Received Signal Strength Indicator) in dBm across surviving gateway links, plus collision count.',
      value:
        metrics.avgRssiDbm != null ? `${Number(metrics.avgRssiDbm).toFixed(1)} dBm` : '--',
      sub: snapshot ? `Collisions: ${metrics.collisionCount || 0}` : '--',
    },
    {
      label: 'Dual-gateway links',
      tip: 'Messages heard by both the drone gateway and backup tower and deduplicated by the network server.',
      value: snapshot ? metrics.uniqueDeliveredWithMultiGw || 0 : '--',
      sub: 'Drone + Tower overlap',
    },
    {
      label: 'SOS confirmation rate',
      tip: 'Percentage of triggered SOS alerts confirmed back to the soldier with a gateway ACK.',
      value:
        snapshot && metrics.sosAckRate != null
          ? `${(metrics.sosAckRate * 100).toFixed(0)}%`
          : '--',
      sub: snapshot ? `${metrics.sosAcked || 0} of ${metrics.sosTriggered || 0} SOS` : '--',
    },
    {
      label: 'Avg battery used',
      tip: 'Mean radio energy consumed per soldier node (E = Ptx*ttx + Prx*trx in Joules) and active UAV path model.',
      value:
        snapshot && metrics.energyPerNodeJ != null
          ? `${metrics.energyPerNodeJ.toFixed(3)} J`
          : '--',
      sub: `Drone path: ${simCfg.uavModel || '--'}`,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Plain-Language KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5"
          >
            <div className="text-[11px] font-medium text-slate-400 flex items-center">
              <span>{kpi.label}</span>
              <InfoTip text={kpi.tip} />
            </div>
            <div className="text-lg font-bold text-white font-mono mt-0.5">{kpi.value}</div>
            <div className="text-[11px] text-slate-400">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Live Field Map */}
      <FieldMap
        snapshot={snapshot}
        packets={packets}
        missingNodeIds={missingNodeIds}
        selectedNodeId={selectedNode?.id}
        onSelectNode={onSelectNode}
      />

      {/* Soldier List + Alerts / SOS Panel */}
      <div className="grid lg:grid-cols-3 gap-4">
        {/* Soldier List */}
        <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-400" />
              Soldier Status List ({nodes.length})
              <InfoTip text="Click a soldier row to highlight them on the map or send a test SOS from them." />
            </h3>
            <span className="text-xs text-slate-400">
              {selectedNode ? `Selected: ${selectedNode.id}` : 'Click a soldier to select'}
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto overflow-x-auto">
            {nodes.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Waiting for live soldier telemetry...
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 sticky top-0">
                  <tr>
                    <th className="p-2.5">Soldier</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Vitals</th>
                    <th className="p-2.5">
                      Update rate
                      <InfoTip text="Normal check-in is every 600s; abnormal vitals or SOS automatically switch to every 10s until confirmed." />
                    </th>
                    <th className="p-2.5">
                      Radio link
                      <InfoTip text="LoRa Spreading Factor (SF7–SF12) chosen automatically by Adaptive Data Rate (ADR) for link margin." />
                    </th>
                    <th className="p-2.5">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 font-mono">
                  {nodes.map((node) => {
                    const isSelected = selectedNode?.id === node.id;
                    const isMissing = missingNodeIds.includes(node.id) || node.radioSilent;
                    return (
                      <tr
                        key={node.id}
                        onClick={() => onSelectNode(node)}
                        className={`cursor-pointer hover:bg-slate-800/50 ${
                          isSelected ? 'bg-slate-800/70' : ''
                        }`}
                      >
                        <td className="p-2.5 text-white">
                          {node.id}{' '}
                          <span className="text-slate-400 font-sans text-[11px]">
                            ({node.unit})
                          </span>
                        </td>
                        <td className="p-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              node.status === 'SOS'
                                ? 'bg-rose-500/20 text-rose-300'
                                : isMissing
                                ? 'bg-slate-500/20 text-slate-300'
                                : node.status === 'ABNORMAL'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {node.status === 'SOS'
                              ? 'SOS'
                              : isMissing
                              ? 'NO CONTACT'
                              : node.status === 'ABNORMAL'
                              ? 'NEEDS CHECK'
                              : 'NORMAL'}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-300">
                          HR {node.heartRate} · SpO2 {node.spo2}% · {node.tempC}°C
                        </td>
                        <td className="p-2.5 text-amber-300">
                          {node.intervalSec}s
                          {node.bufferedCount > 0 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px]">
                              {node.bufferedCount} queued
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-cyan-300">SF{node.sf}</td>
                        <td className="p-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectNode(node);
                              onTriggerSos(node.id);
                            }}
                            className="px-2 py-0.5 rounded bg-rose-600/80 hover:bg-rose-500 text-white text-[10px]"
                          >
                            SOS
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Alerts & SOS Reliability Panel */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-rose-400" />
              Alerts &amp; SOS Status
              <InfoTip text="Tracks emergency SOS alerts, gateway confirmation (ACK), automatic retries (up to 5), and response delay." />
            </h3>
            <button
              type="button"
              onClick={() => onTriggerSos(selectedNode?.id || null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white shrink-0"
            >
              <Zap className="w-3.5 h-3.5" />
              {selectedNode ? `SOS ${selectedNode.id}` : 'Trigger SOS'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 font-mono">
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-400 flex items-center">
                CONFIRMATION (ACK)
                <InfoTip text="Whether the drone or backup tower sent a downlink acknowledgment back to the soldier." />
              </div>
              <div
                className={
                  latestSos?.acked ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'
                }
              >
                {latestSos ? (latestSos.acked ? 'CONFIRMED' : 'AWAITING') : 'STANDBY'}
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-400">RETRIES (MAX 5)</div>
              <div className="text-white font-bold">
                {latestSos ? `${latestSos.attempts} / 5` : '0 / 5'}
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-400">AVG ALERT DELAY</div>
              <div className="text-cyan-300 font-bold">
                {Number(metrics.avgSosLatencySec || 0).toFixed(2)}s
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-400">PENDING SOS / MISSING</div>
              <div className="text-rose-300 font-bold">
                {activeAlerts.length} SOS · {openMissing.length} missing
              </div>
            </div>
          </div>

          <div className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
            {sosEvents.length === 0 ? (
              <p className="text-slate-500">No SOS alerts recorded yet.</p>
            ) : (
              sosEvents.slice(0, 6).map((s) => (
                <div
                  key={s.id}
                  className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800 flex items-center justify-between font-mono"
                >
                  <span className="text-white">
                    {s.incident_id} · {s.node_id}
                  </span>
                  <span
                    className={`uppercase text-[10px] font-bold ${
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
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Training / Simulation Controls (collapsed by default) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70">
        <button
          type="button"
          onClick={() => setControlsOpen((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between text-left text-sm font-semibold text-white hover:bg-slate-800/40 rounded-xl transition"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
            Training / simulation controls
            <InfoTip text="Adjust simulated drone path, speed, time scale, gateway outages, and protocol toggles for live training drills." />
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-normal text-slate-400">
            {controlsOpen ? 'Hide' : 'Show'}
            {controlsOpen ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </span>
        </button>

        {controlsOpen && (
          <div className="px-4 pb-4 pt-2 border-t border-slate-800 space-y-3">
            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-mono text-slate-400 mb-1">
                  DRONE PATH MODEL
                  <InfoTip text="UAV flight pattern from Alghamdi et al. (2025): Linear corridor patrol, Gauss-Markov, Random Waypoint, or Static." />
                </label>
                <select
                  value={simCfg.uavModel || 'linear'}
                  onChange={(e) => onSendSimCmd({ type: 'set_options', uavModel: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100"
                >
                  <option value="linear">Linear (Corridor Patrol)</option>
                  <option value="gauss_markov">Gauss-Markov (alpha=0.75)</option>
                  <option value="random_waypoint">Random Waypoint</option>
                  <option value="static">Static (Center)</option>
                </select>
              </div>

              <div>
                <label className="block font-mono text-slate-400 mb-1">
                  DRONE SPEED: {simCfg.uavSpeedMs ?? '--'} m/s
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
                <label className="block font-mono text-slate-400 mb-1">
                  SIMULATION SPEED: {snapshot?.timeScale ?? '--'}x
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

            <div className="flex flex-wrap gap-2 text-xs">
              {[
                {
                  label: 'Backup tower',
                  active: simCfg.redundantGateway,
                  toggle: { redundantGateway: !simCfg.redundantGateway },
                  onClass: 'bg-violet-600/30 border-violet-400 text-violet-200',
                },
                {
                  label: simCfg.uavFailed ? 'Drone gateway: FAILED' : 'Drone gateway: ONLINE',
                  active: !simCfg.uavFailed,
                  toggle: { uavFailed: !simCfg.uavFailed },
                  onClass: 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200',
                  offClass: 'bg-rose-600/30 border-rose-400 text-rose-200',
                },
                {
                  label: simCfg.towerFailed ? 'Backup tower: FAILED' : 'Backup tower: ONLINE',
                  active: !simCfg.towerFailed,
                  toggle: { towerFailed: !simCfg.towerFailed },
                  onClass: 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200',
                  offClass: 'bg-rose-600/30 border-rose-400 text-rose-200',
                },
                {
                  label: 'Adaptive rate (600s / 10s)',
                  active: simCfg.adaptiveInterval,
                  toggle: { adaptiveInterval: !simCfg.adaptiveInterval },
                  onClass: 'bg-amber-600/25 border-amber-400 text-amber-200',
                },
                {
                  label: 'SOS confirmation retry',
                  active: simCfg.sosAckRetransmit,
                  toggle: { sosAckRetransmit: !simCfg.sosAckRetransmit },
                  onClass: 'bg-cyan-600/25 border-cyan-400 text-cyan-200',
                },
                {
                  label: `Store & forward (${metrics.bufferedQueueSize || 0} queued)`,
                  active: simCfg.storeAndForward,
                  toggle: { storeAndForward: !simCfg.storeAndForward },
                  onClass: 'bg-sky-600/25 border-sky-400 text-sky-200',
                },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => onSendSimCmd({ type: 'set_options', ...btn.toggle })}
                  className={`px-2.5 py-1 rounded border font-mono transition ${
                    btn.active
                      ? btn.onClass
                      : btn.offClass || 'bg-slate-950 border-slate-700 text-slate-400'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
              {selectedNode && onToggleNodeSilence && (
                <button
                  type="button"
                  onClick={() =>
                    onToggleNodeSilence(selectedNode.id, !selectedNode.radioSilent)
                  }
                  className={`px-2.5 py-1 rounded border font-mono transition ${
                    selectedNode.radioSilent
                      ? 'bg-emerald-600/20 border-emerald-400 text-emerald-200'
                      : 'bg-slate-950 border-amber-500/50 text-amber-200'
                  }`}
                >
                  {selectedNode.radioSilent
                    ? `Restore ${selectedNode.id} radio`
                    : `Silence ${selectedNode.id} radio (test missing)`}
                </button>
              )}
              {onTriggerAbnormal && (
                <button
                  type="button"
                  onClick={() => onTriggerAbnormal(selectedNode?.id || null)}
                  className="px-2.5 py-1 rounded border border-amber-500/50 bg-amber-950/30 text-amber-200 font-mono transition hover:bg-amber-900/40"
                >
                  {selectedNode
                    ? `Trigger abnormal vitals (${selectedNode.id})`
                    : 'Trigger abnormal vitals (random)'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
