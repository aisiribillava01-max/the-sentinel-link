import React, { useState } from 'react';
import { FileSpreadsheet, BookOpen, Eye, Lock, ClipboardList, Radio, Cpu } from 'lucide-react';
import ExperimentsView from './ExperimentsView.jsx';
import PaperMappingView from './PaperMappingView.jsx';

export default function ResearchAdminView({
  experiments,
  packets,
  devices = [],
  onRegisterDevice,
  onSetDeviceStatus,
  selectedPacketId,
  onSelectPacketId,
  wsFeed,
  auditLogs,
}) {
  const [subTab, setSubTab] = useState('evaluation');
  const [newDev, setNewDev] = useState({
    nodeId: '',
    devEui: '',
    callsign: '',
    unit: '',
    soldierName: '',
    firmwareVersion: 'v1.0.0',
  });
  const inspectedPacket = packets.find((p) => p.packet_id === selectedPacketId) || packets[0] || null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-white">Research &amp; Admin</h2>
          <p className="text-xs text-slate-400">
            Experiment CSV evaluation, paper-to-code mapping, raw/encrypted packet inspector, live
            WebSocket feed, and audit log.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'evaluation', label: 'Evaluation', icon: FileSpreadsheet },
            { id: 'mapping', label: 'Paper Mapping', icon: BookOpen },
            { id: 'inspector', label: 'Packet Inspector & Live Feed', icon: Eye },
            { id: 'devices', label: `Device Registry (${devices.length})`, icon: Cpu },
            { id: 'audit', label: 'Audit Log', icon: ClipboardList },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  subTab === item.id
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {subTab === 'evaluation' && <ExperimentsView experiments={experiments} />}
      {subTab === 'mapping' && <PaperMappingView />}

      {subTab === 'inspector' && (
        <div className="space-y-5">
          {/* Live WebSocket Uplink & Alert Feed */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2 text-xs">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Radio className="w-4 h-4 text-cyan-400" />
              Live WebSocket Event Feed
            </h3>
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
                </h3>
                <span className="text-xs font-mono text-slate-400">
                  Click any row below to inspect
                </span>
              </div>
              <div className="grid md:grid-cols-3 gap-3 text-[11px] font-mono">
                <div className="rounded-lg border border-emerald-500/30 bg-slate-950 p-3 space-y-1">
                  <div className="text-emerald-400 font-bold">
                    1. RAW DECRYPTED (Command/Officer)
                  </div>
                  <pre className="text-slate-200 overflow-x-auto whitespace-pre-wrap">
                    {JSON.stringify(inspectedPacket.decrypted, null, 2)}
                  </pre>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-slate-950 p-3 space-y-1">
                  <div className="text-amber-400 font-bold">
                    2. ENCRYPTED IN DB (AES-256-GCM)
                  </div>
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
                      onClick={() => onSelectPacketId(p.packet_id)}
                      className={`cursor-pointer hover:bg-slate-800/50 ${
                        inspectedPacket?.packet_id === p.packet_id ? 'bg-slate-800/60' : ''
                      }`}
                    >
                      <td className="p-2.5 text-slate-300">
                        {p.packet_id}
                        {p.buffered ? (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px]">
                            BUFFERED +{Number(p.forward_delay_sec || 0).toFixed(0)}s
                          </span>
                        ) : null}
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

      {subTab === 'devices' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRegisterDevice?.(newDev);
              setNewDev({
                nodeId: '',
                devEui: '',
                callsign: '',
                unit: '',
                soldierName: '',
                firmwareVersion: 'v1.0.0',
              });
            }}
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs"
          >
            <h3 className="text-sm font-semibold text-white">Provision LoRaWAN Soldier Device</h3>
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
      )}

      {subTab === 'audit' && (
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
    </div>
  );
}
