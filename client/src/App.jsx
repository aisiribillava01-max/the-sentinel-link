import React, { useEffect, useState, useCallback } from 'react';
import {
  Radio,
  ShieldAlert,
  Activity,
  FileSpreadsheet,
  ClipboardList,
  LogOut,
  Zap,
  Check,
  X,
  Lock,
  BookOpen,
  Eye,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch, checkBackendHealth, connectWs } from './api.js';
import LoginView from './components/LoginView.jsx';
import FieldMap from './components/FieldMap.jsx';
import ExperimentsView from './components/ExperimentsView.jsx';
import PaperMappingView from './components/PaperMappingView.jsx';
import FamilyPortal from './components/FamilyPortal.jsx';

export default function App() {
  const [auth, setAuth] = useState(() => {
    try {
      const saved = localStorage.getItem('sentinel_auth');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [tab, setTab] = useState('tactical');
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [wsFeed, setWsFeed] = useState([]);
  const [snapshot, setSnapshot] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [selectedPacketId, setSelectedPacketId] = useState(null);
  const [packets, setPackets] = useState([]);
  const [sosEvents, setSosEvents] = useState([]);
  const [familyMessages, setFamilyMessages] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [experiments, setExperiments] = useState(null);
  const [familyNetStatus, setFamilyNetStatus] = useState(null);
  const [backendConnected, setBackendConnected] = useState(true);
  const [actionError, setActionError] = useState('');

  const token = auth?.token;
  const user = auth?.user;
  const isFamily = user?.role === 'family';
  const isOfficer = user?.role === 'officer';

  const clearLiveData = useCallback(() => {
    setSnapshot(null);
    setPackets([]);
    setSosEvents([]);
    setFamilyMessages([]);
    setAuditLogs([]);
    setExperiments(null);
    setWsFeed([]);
    setFamilyNetStatus(null);
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('sentinel_auth');
    setAuth(null);
    clearLiveData();
  }, [clearLiveData]);

  const refreshData = useCallback(async () => {
    if (!token || !user) return;
    try {
      const famRes = await apiFetch('/api/family/messages', { token });
      setBackendConnected(true);
      setFamilyMessages(famRes.messages || []);

      if (user.role !== 'family') {
        const [pktRes, sosRes, audRes, simRes] = await Promise.all([
          apiFetch('/api/packets?limit=30', { token }),
          apiFetch('/api/sos', { token }),
          apiFetch('/api/audit?limit=60', { token }),
          apiFetch('/api/sim/state', { token }),
        ]);
        setPackets(pktRes.packets || []);
        setSosEvents(sosRes.sosEvents || []);
        setAuditLogs(audRes.logs || []);
        setSnapshot(simRes.snapshot || null);
      }
    } catch (err) {
      if (err.status === 401 || err.message.includes('token')) {
        handleLogout();
        return;
      }
      if (err.isBackendDown) {
        setBackendConnected(false);
        clearLiveData();
      }
    }
  }, [token, user, clearLiveData, handleLogout]);

  useEffect(() => {
    if (!token || !user) return;
    refreshData();
    if (user.role !== 'family') {
      apiFetch('/api/experiments', { token })
        .then(setExperiments)
        .catch((err) => {
          if (err.isBackendDown) {
            setBackendConnected(false);
            clearLiveData();
          }
        });
    }

    const ws = connectWs(
      token,
      (msg) => {
        setBackendConnected(true);
        if (msg.type === 'SIM_SNAPSHOT') {
          setSnapshot(msg.data);
        } else if (msg.type === 'FAMILY_HEARTBEAT') {
          setFamilyNetStatus(msg.data?.networkStatus || null);
        } else if (msg.type === 'FAMILY_MESSAGE_RELEASED') {
          setFamilyMessages((prev) => [msg.data, ...prev.filter((m) => m.id !== msg.data.id)]);
        } else if (['UPLINK_RECEIVED', 'PACKET_INGESTED', 'SOS_CREATED', 'SOS_UPDATED'].includes(msg.type)) {
          setWsFeed((prev) => [
            { id: `${Date.now()}-${Math.random()}`, ts: new Date().toLocaleTimeString(), ...msg },
            ...prev.slice(0, 14),
          ]);
          refreshData();
        }
      },
      async (status) => {
        setWsStatus(status);
        if (status === 'disconnected' || status === 'error') {
          const ok = await checkBackendHealth();
          if (!ok) {
            setBackendConnected(false);
            clearLiveData();
          }
        } else if (status === 'connected') {
          setBackendConnected(true);
        }
      }
    );

    const poll = setInterval(refreshData, 4000);
    return () => {
      ws.close();
      clearInterval(poll);
    };
  }, [token, user, refreshData, clearLiveData]);

  function handleLogin(data) {
    localStorage.setItem('sentinel_auth', JSON.stringify(data));
    setBackendConnected(true);
    setAuth(data);
    setTab('tactical');
  }

  async function sendSimCmd(cmd) {
    setActionError('');
    try {
      await apiFetch('/api/sim/command', { token, method: 'POST', body: cmd });
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function triggerSosApi(nodeId) {
    setActionError('');
    try {
      await apiFetch('/api/sim/sos', { token, method: 'POST', body: { nodeId } });
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function decideSos(id, decision) {
    setActionError('');
    try {
      await apiFetch(`/api/sos/${id}/decision`, {
        token,
        method: 'POST',
        body: { decision },
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function decideFamily(id, decision) {
    setActionError('');
    try {
      await apiFetch(`/api/family/messages/${id}/decision`, {
        token,
        method: 'POST',
        body: { decision },
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  if (!auth) {
    return <LoginView onLogin={handleLogin} />;
  }

  const metrics = snapshot?.metrics || {};
  const simCfg = snapshot?.config || {};
  const pendingSosCount = sosEvents.filter((s) => s.status === 'pending').length;
  const pendingFamCount = familyMessages.filter((m) => m.approval_status === 'pending').length;
  const inspectedPacket = packets.find((p) => p.packet_id === selectedPacketId) || packets[0] || null;
  const latestSos = sosEvents[0] || null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Radio className="w-5 h-5 text-emerald-400" />
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">The Sentinel Link</h1>
              <div className="text-[11px] font-mono text-slate-400">
                {user.displayName} · ROLE:{' '}
                <span className="text-emerald-400 font-semibold uppercase">{user.role}</span> · WS:{' '}
                <span className={wsStatus === 'connected' ? 'text-emerald-400' : 'text-amber-400'}>
                  {wsStatus}
                </span>
              </div>
            </div>
          </div>

          {!isFamily && (
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'tactical', label: 'Live Tactical', icon: Activity },
                {
                  id: 'gate',
                  label: `SOS & Approval (${pendingSosCount + pendingFamCount})`,
                  icon: ShieldAlert,
                },
                { id: 'experiments', label: 'Evaluation', icon: FileSpreadsheet },
                { id: 'mapping', label: 'Paper Mapping', icon: BookOpen },
                { id: 'audit', label: 'Audit Log', icon: ClipboardList },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => setTab(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                      tab === item.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}

          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
          >
            <LogOut className="w-3.5 h-3.5" /> Logout
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-5 space-y-5">
        {!backendConnected ? (
          <div className="rounded-xl border border-rose-500/60 bg-rose-950/70 p-6 flex items-center gap-3 text-rose-100">
            <AlertTriangle className="w-6 h-6 text-rose-400 shrink-0" />
            <div className="space-y-1 text-sm">
              <div className="font-bold text-white">Backend disconnected</div>
              <p className="text-xs text-rose-200">
                Unable to reach the Express API or WebSocket server. No data is displayed until the
                backend reconnects. Start the full stack with <code>npm run dev</code>.
              </p>
            </div>
          </div>
        ) : (
          <>
            {actionError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-4 py-2 text-xs text-rose-200">
                {actionError}
              </div>
            )}

            {isFamily ? (
              <FamilyPortal messages={familyMessages} networkStatus={familyNetStatus} />
            ) : (
              <>
                {/* Live KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {[
                    {
                      label: 'SIM CLOCK',
                      value: snapshot
                        ? `${Math.floor(snapshot.simTimeSec / 60)}m ${Math.floor(
                            snapshot.simTimeSec % 60
                          )}s`
                        : '--',
                      sub: snapshot ? `${snapshot.timeScale}x speed` : 'Awaiting simulator',
                    },
                    {
                      label: 'LIVE DER',
                      value:
                        snapshot && metrics.der != null
                          ? `${(metrics.der * 100).toFixed(1)}%`
                          : '--',
                      sub: snapshot
                        ? `${metrics.deliveredPackets || 0}/${metrics.generatedPackets || 0} pkts`
                        : '--',
                    },
                    {
                      label: 'AVG RSSI',
                      value:
                        metrics.avgRssiDbm != null
                          ? `${Number(metrics.avgRssiDbm).toFixed(1)} dBm`
                          : '--',
                      sub: snapshot ? `Collisions: ${metrics.collisionCount || 0}` : '--',
                    },
                    {
                      label: 'MULTI-GW DEDUP',
                      value: snapshot ? metrics.uniqueDeliveredWithMultiGw || 0 : '--',
                      sub: 'Heard by UAV + Tower',
                    },
                    {
                      label: 'SOS ACK RATE',
                      value:
                        snapshot && metrics.sosAckRate != null
                          ? `${(metrics.sosAckRate * 100).toFixed(0)}%`
                          : '--',
                      sub: snapshot ? `${metrics.sosAcked || 0}/${metrics.sosTriggered || 0} SOS` : '--',
                    },
                    {
                      label: 'AVG NODE ENERGY',
                      value:
                        snapshot && metrics.energyPerNodeJ != null
                          ? `${metrics.energyPerNodeJ.toFixed(3)} J`
                          : '--',
                      sub: `Model: ${simCfg.uavModel || '--'}`,
                    },
                  ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5"
                >
                  <div className="text-[10px] font-mono text-slate-400">{kpi.label}</div>
                  <div className="text-lg font-bold text-white font-mono">{kpi.value}</div>
                  <div className="text-[11px] text-slate-400">{kpi.sub}</div>
                </div>
              ))}
            </div>

            {tab === 'tactical' && (
              <div className="space-y-5">
                <FieldMap
                  snapshot={snapshot}
                  packets={packets}
                  selectedNodeId={selectedNode?.id}
                  onSelectNode={setSelectedNode}
                />

                {/* Simulator Controls + SOS Panel + Node Inspector */}
                <div className="grid lg:grid-cols-3 gap-4">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-white">
                      Gateway &amp; Mobility Controls
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="col-span-2">
                        <label className="block font-mono text-slate-400 mb-1">
                          UAV MOBILITY MODEL
                        </label>
                        <select
                          value={simCfg.uavModel || 'linear'}
                          onChange={(e) =>
                            sendSimCmd({ type: 'set_options', uavModel: e.target.value })
                          }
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
                          SPEED: {simCfg.uavSpeedMs ?? '--'} m/s
                        </label>
                        <input
                          type="range"
                          min="5"
                          max="30"
                          step="1"
                          disabled={!snapshot}
                          value={simCfg.uavSpeedMs ?? 10}
                          onChange={(e) =>
                            sendSimCmd({ type: 'set_options', uavSpeedMs: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-500 disabled:opacity-40"
                        />
                      </div>

                      <div>
                        <label className="block font-mono text-slate-400 mb-1">
                          SCALE: {snapshot?.timeScale ?? '--'}x
                        </label>
                        <input
                          type="range"
                          min="10"
                          max="240"
                          step="10"
                          disabled={!snapshot}
                          value={snapshot?.timeScale ?? 60}
                          onChange={(e) =>
                            sendSimCmd({ type: 'set_options', timeScale: Number(e.target.value) })
                          }
                          className="w-full accent-cyan-400 disabled:opacity-40"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                      {[
                        {
                          label: 'Redundant Tower',
                          active: simCfg.redundantGateway,
                          toggle: { redundantGateway: !simCfg.redundantGateway },
                          onClass: 'bg-violet-600/30 border-violet-400 text-violet-200',
                        },
                        {
                          label: simCfg.uavFailed ? 'UAV: FAILED' : 'UAV: ONLINE',
                          active: !simCfg.uavFailed,
                          toggle: { uavFailed: !simCfg.uavFailed },
                          onClass: 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200',
                          offClass: 'bg-rose-600/30 border-rose-400 text-rose-200',
                        },
                        {
                          label: simCfg.towerFailed ? 'Tower: FAILED' : 'Tower: ONLINE',
                          active: !simCfg.towerFailed,
                          toggle: { towerFailed: !simCfg.towerFailed },
                          onClass: 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200',
                          offClass: 'bg-rose-600/30 border-rose-400 text-rose-200',
                        },
                        {
                          label: 'Adaptive (600s/10s)',
                          active: simCfg.adaptiveInterval,
                          toggle: { adaptiveInterval: !simCfg.adaptiveInterval },
                          onClass: 'bg-amber-600/25 border-amber-400 text-amber-200',
                        },
                        {
                          label: 'SOS ACK Retry',
                          active: simCfg.sosAckRetransmit,
                          toggle: { sosAckRetransmit: !simCfg.sosAckRetransmit },
                          onClass: 'bg-cyan-600/25 border-cyan-400 text-cyan-200',
                        },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          onClick={() => sendSimCmd({ type: 'set_options', ...btn.toggle })}
                          className={`px-2 py-1 rounded border font-mono transition ${
                            btn.active
                              ? btn.onClass
                              : btn.offClass || 'bg-slate-950 border-slate-700 text-slate-400'
                          }`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Dedicated SOS Panel */}
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">SOS Reliability Panel</h3>
                      <button
                        onClick={() => triggerSosApi(selectedNode?.id || null)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        {selectedNode ? `SOS ${selectedNode.id}` : 'Trigger SOS'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono">
                      <div className="p-2 rounded bg-slate-950 border border-slate-800">
                        <div className="text-[10px] text-slate-400">LATEST ACK STATUS</div>
                        <div className={latestSos?.acked ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'}>
                          {latestSos ? (latestSos.acked ? 'ACKED' : 'AWAITING ACK') : 'STANDBY'}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-slate-950 border border-slate-800">
                        <div className="text-[10px] text-slate-400">RETRIES (MAX 5)</div>
                        <div className="text-white font-bold">
                          {latestSos ? `${latestSos.attempts} / 5` : '0 / 5'}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-slate-950 border border-slate-800">
                        <div className="text-[10px] text-slate-400">AVG UPLINK LATENCY</div>
                        <div className="text-cyan-300 font-bold">
                          {Number(metrics.avgSosLatencySec || 0).toFixed(2)}s
                        </div>
                      </div>
                      <div className="p-2 rounded bg-slate-950 border border-slate-800">
                        <div className="text-[10px] text-slate-400">AVG ACK LATENCY</div>
                        <div className="text-violet-300 font-bold">
                          {Number(metrics.avgSosAckLatencySec || 0).toFixed(2)}s
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Live WebSocket Uplink & Alert Feed */}
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2 text-xs">
                    <h3 className="text-sm font-semibold text-white">Live WebSocket Event Feed</h3>
                    <div className="h-36 overflow-y-auto space-y-1.5 font-mono pr-1">
                      {wsFeed.length === 0 ? (
                        <p className="text-slate-500">Listening for UPLINK_RECEIVED &amp; SOS events...</p>
                      ) : (
                        wsFeed.map((ev) => (
                          <div
                            key={ev.id}
                            className="px-2 py-1 rounded bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                          >
                            <span
                              className={
                                ev.type.startsWith('SOS') || ev.data?.isSos
                                  ? 'text-rose-400 font-semibold'
                                  : 'text-cyan-300'
                              }
                            >
                              {ev.type}
                            </span>
                            <span className="text-slate-300 truncate">
                              {ev.data?.nodeId || ev.data?.node_id} · {ev.data?.gatewayId || ''}
                              {ev.data?.duplicate ? ' [DEDUP]' : ''}
                            </span>
                            <span className="text-slate-500 shrink-0">{ev.ts}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Packet Inspector: Raw vs Encrypted vs Sanitized */}
                {inspectedPacket && (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                        <Eye className="w-4 h-4 text-cyan-400" />
                        Packet Inspector: {inspectedPacket.packet_id} (Raw vs Encrypted vs Sanitized)
                      </h3>
                      <span className="text-xs font-mono text-slate-400">
                        Click any row below to inspect
                      </span>
                    </div>
                    <div className="grid md:grid-cols-3 gap-3 text-[11px] font-mono">
                      <div className="rounded-lg border border-emerald-500/30 bg-slate-950 p-3 space-y-1">
                        <div className="text-emerald-400 font-bold">1. RAW DECRYPTED (Command/Officer)</div>
                        <pre className="text-slate-200 overflow-x-auto whitespace-pre-wrap">
                          {JSON.stringify(inspectedPacket.decrypted, null, 2)}
                        </pre>
                      </div>
                      <div className="rounded-lg border border-amber-500/30 bg-slate-950 p-3 space-y-1">
                        <div className="text-amber-400 font-bold">2. ENCRYPTED IN DB (AES-256-GCM)</div>
                        <pre className="text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
                          {JSON.stringify(
                            {
                              ciphertext: inspectedPacket.ciphertext,
                              iv: inspectedPacket.iv,
                              authTag: inspectedPacket.auth_tag,
                            },
                            null,
                            2
                          )}
                        </pre>
                      </div>
                      <div className="rounded-lg border border-sky-500/30 bg-slate-950 p-3 space-y-1">
                        <div className="text-sky-400 font-bold">3. SANITIZED (Family Gate Output)</div>
                        <pre className="text-slate-200 overflow-x-auto whitespace-pre-wrap">
                          {JSON.stringify(inspectedPacket.sanitized, null, 2)}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}

                {/* Deduplicated Uplinks Table */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <Lock className="w-4 h-4 text-emerald-400" />
                      Deduplicated Uplinks &amp; Multi-Gateway Receptions ({packets.length})
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs font-mono text-left">
                      <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="p-2.5">Packet</th>
                          <th className="p-2.5">Node</th>
                          <th className="p-2.5">SF / ToA</th>
                          <th className="p-2.5">Gateway Receptions (Dedup)</th>
                          <th className="p-2.5">Vitals &amp; Coords</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {packets.map((p) => (
                          <tr
                            key={p.packet_id}
                            onClick={() => setSelectedPacketId(p.packet_id)}
                            className={`cursor-pointer hover:bg-slate-800/50 ${
                              inspectedPacket?.packet_id === p.packet_id ? 'bg-slate-800/60' : ''
                            }`}
                          >
                            <td className="p-2.5 text-slate-300">
                              {p.packet_id}
                              {p.is_sos ? (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">
                                  SOS {p.acked ? 'ACK' : 'NO-ACK'}
                                </span>
                              ) : null}
                            </td>
                            <td className="p-2.5 text-white">
                              {p.node_id} ({p.decrypted?.callsign || '--'})
                            </td>
                            <td className="p-2.5 text-amber-300">
                              SF{p.sf} · {p.toa_ms}ms
                            </td>
                            <td className="p-2.5 space-x-1">
                              {p.receptions?.map((r) => (
                                <span
                                  key={r.gateway_id}
                                  className="inline-block px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 text-[10px]"
                                >
                                  {r.gateway_id} ({r.rssi_dbm} dBm)
                                </span>
                              ))}
                            </td>
                            <td className="p-2.5 text-emerald-300">
                              {p.decrypted?.vitals
                                ? `HR ${p.decrypted.vitals.heartRate} SpO2 ${p.decrypted.vitals.spo2}% (${p.decrypted.x}m, ${p.decrypted.y}m)`
                                : '--'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'gate' && (
              <div className="grid lg:grid-cols-2 gap-6">
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-white">
                    SOS Escalation Queue {!isOfficer && '(Officer Approval Required)'}
                  </h3>
                  {sosEvents.length === 0 ? (
                    <p className="text-xs text-slate-400">No SOS alerts recorded yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {sosEvents.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5 font-mono">
                            <div className="text-white font-semibold">
                              {s.incident_id} · {s.node_id}
                            </div>
                            <div className="text-slate-400">
                              Status: <span className="text-amber-300 uppercase">{s.status}</span> ·
                              Gateway ACK: {s.acked ? 'YES' : 'NO'} · Tries: {s.attempts}
                            </div>
                          </div>
                          {isOfficer && s.status === 'pending' && (
                            <div className="flex gap-2">
                              <button
                                onClick={() => decideSos(s.id, 'approved')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white"
                              >
                                <Check className="w-3.5 h-3.5" /> Approve
                              </button>
                              <button
                                onClick={() => decideSos(s.id, 'rejected')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white"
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

                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-white">
                    Officer Family Relay Queue {!isOfficer && '(Officer Approval Required)'}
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
                                onClick={() => decideFamily(m.id, 'approved')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white"
                              >
                                <Check className="w-3.5 h-3.5" /> Approve &amp; Release
                              </button>
                              <button
                                onClick={() => decideFamily(m.id, 'rejected')}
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
            )}

            {tab === 'experiments' && <ExperimentsView experiments={experiments} />}
            {tab === 'mapping' && <PaperMappingView />}

            {tab === 'audit' && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-x-auto">
                <table className="w-full text-xs font-mono text-left">
                  <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-2.5">Timestamp</th>
                      <th className="p-2.5">Actor</th>
                      <th className="p-2.5">Role</th>
                      <th className="p-2.5">Action</th>
                      <th className="p-2.5">Target</th>
                      <th className="p-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-800/40">
                        <td className="p-2.5 text-slate-400">{log.created_at}</td>
                        <td className="p-2.5 text-white">{log.actor_username}</td>
                        <td className="p-2.5 text-cyan-300">{log.actor_role}</td>
                        <td className="p-2.5 text-emerald-300">{log.action}</td>
                        <td className="p-2.5 text-slate-300">
                          {log.target_type}:{log.target_id}
                        </td>
                        <td className="p-2.5 text-slate-500 max-w-xs truncate">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
          </>
        )}
      </main>

      {/* Mandatory Honesty Footer on Every Page */}
      <footer className="border-t border-slate-900 bg-slate-950 py-3 px-4 text-center text-[11px] text-slate-500">
        <strong>Radio layer simulated; backend real.</strong> LoRaWAN RF propagation, collisions,
        energy, and mobility are simulated mathematically; Express API, SQLite, AES-256-GCM,
        deduplication, ACK state machine, JWT RBAC, and dashboard are real running software.
      </footer>
    </div>
  );
}
