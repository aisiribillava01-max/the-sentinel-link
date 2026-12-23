import React, { useState, useEffect } from 'react';
import { Archive, Cpu, Eye, HeartPulse } from 'lucide-react';
import ExperimentsView from './ExperimentsView.jsx';
import PaperMappingView from './PaperMappingView.jsx';

export default function ResearchAdminView({
  wsFeed,
  inspectedPacket,
  experiments,
  auditLogs,
  devices = [],
  vitalsRules = null,
  storeForward = null,
  onRegisterDevice,
  onSetDeviceStatus,
  onSaveVitalsRules,
}) {
  const [newDev, setNewDev] = useState({
    nodeId: '',
    devEui: '',
    callsign: '',
    unit: '',
    firmwareVersion: 'v1.0.0',
  });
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-white">Research &amp; Admin</h2>
          <p className="text-xs text-slate-400">
            Live WebSocket Event Feed, Packet Inspector, Evaluation, Paper Mapping, Audit Log,
            Device Registry, Vitals Rules, and Store-and-Forward Logs
          </p>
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

      {/* Packet Inspector: Raw vs Encrypted vs Sanitized */}
      {inspectedPacket && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Eye className="w-4 h-4 text-cyan-400" />
              Packet Inspector: {inspectedPacket.packet_id} (Raw vs Encrypted vs Sanitized)
              {inspectedPacket.buffered ? (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-mono">
                  BUFFERED +{Number(inspectedPacket.forward_delay_sec || 0).toFixed(0)}s
                </span>
              ) : null}
            </h3>
            <span className="text-xs font-mono text-slate-400">
              Click any row in Soldier roster to switch node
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

      {/* Evaluation */}
      <ExperimentsView experiments={experiments} />

      {/* Paper Mapping */}
      <PaperMappingView />

      {/* Audit Log */}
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

      {/* Vitals Threshold Rules & Store-and-Forward Log */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-rose-400" />
            Vitals Threshold Rules (vitals_rules)
          </h3>
          {!ruleForm ? (
            <p className="text-xs text-slate-400">Loading clinical threshold rules...</p>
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

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Archive className="w-4 h-4 text-sky-400" />
              Store-and-Forward Delivery Log
            </h3>
            <span className="font-mono text-[11px] text-slate-400">
              Forwarded: {storeForward?.totalForwarded || 0} · Avg delay:{' '}
              {storeForward?.avgDelaySec ?? 0}s · Live queued:{' '}
              {storeForward?.liveBufferedQueueSize || 0}
            </span>
          </div>
          {!storeForward?.events?.length ? (
            <p className="text-slate-400">No buffered store-and-forward deliveries recorded yet.</p>
          ) : (
            <div className="max-h-48 overflow-y-auto overflow-x-auto">
              <table className="w-full font-mono text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-2">Packet</th>
                    <th className="p-2">Node</th>
                    <th className="p-2">Delay</th>
                    <th className="p-2">Delivered At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {storeForward.events.slice(0, 20).map((ev) => (
                    <tr key={ev.id}>
                      <td className="p-2 text-slate-300">{ev.packet_id}</td>
                      <td className="p-2 text-white">{ev.node_id}</td>
                      <td className="p-2 text-sky-300">+{Number(ev.delay_sec || 0).toFixed(1)}s</td>
                      <td className="p-2 text-slate-400">{ev.forwarded_at || ev.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Device Registry */}
      <div className="space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRegisterDevice?.(newDev);
            setNewDev({
              nodeId: '',
              devEui: '',
              callsign: '',
              unit: '',
              firmwareVersion: 'v1.0.0',
            });
          }}
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs"
        >
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-cyan-400" />
            Device Registry ({devices.length}) — Provision LoRaWAN Soldier Device
          </h3>
          <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono">
            <input
              value={newDev.nodeId}
              onChange={(e) => setNewDev((p) => ({ ...p, nodeId: e.target.value }))}
              placeholder="Node ID (e.g. SLD-031)"
              required
              className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100"
            />
            <input
              value={newDev.devEui}
              onChange={(e) => setNewDev((p) => ({ ...p, devEui: e.target.value }))}
              placeholder="DevEUI (16 hex, opt)"
              className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100"
            />
            <input
              value={newDev.callsign}
              onChange={(e) => setNewDev((p) => ({ ...p, callsign: e.target.value }))}
              placeholder="Callsign"
              className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100"
            />
            <input
              value={newDev.unit}
              onChange={(e) => setNewDev((p) => ({ ...p, unit: e.target.value }))}
              placeholder="Unit (e.g. SQUAD-1)"
              className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100"
            />
            <input
              value={newDev.firmwareVersion}
              onChange={(e) => setNewDev((p) => ({ ...p, firmwareVersion: e.target.value }))}
              placeholder="Firmware"
              className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-sans font-semibold"
            >
              Register Device
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-x-auto">
          <table className="w-full text-xs font-mono text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-2.5">Node ID</th>
                <th className="p-2.5">DevEUI</th>
                <th className="p-2.5">Unit / Callsign</th>
                <th className="p-2.5">Firmware</th>
                <th className="p-2.5">Status</th>
                <th className="p-2.5">Last SF / Contact</th>
                <th className="p-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {devices.map((d) => (
                <tr key={d.node_id} className="hover:bg-slate-800/40">
                  <td className="p-2.5 text-white font-semibold">{d.node_id}</td>
                  <td className="p-2.5 text-cyan-300">{d.dev_eui}</td>
                  <td className="p-2.5 text-slate-300">
                    {d.unit || '--'} / {d.callsign || '--'}
                  </td>
                  <td className="p-2.5 text-slate-400">{d.firmware_version}</td>
                  <td className="p-2.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        d.status === 'revoked'
                          ? 'bg-rose-500/20 text-rose-300'
                          : d.status === 'active'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {d.status}
                    </span>
                  </td>
                  <td className="p-2.5 text-slate-400">
                    {d.last_sf ? `SF${d.last_sf}` : '--'} · {d.contact_status || '--'}
                  </td>
                  <td className="p-2.5">
                    {d.status === 'revoked' ? (
                      <button
                        type="button"
                        onClick={() => onSetDeviceStatus?.(d.node_id, 'active')}
                        className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px]"
                      >
                        Reactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSetDeviceStatus?.(d.node_id, 'revoked')}
                        className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px]"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
