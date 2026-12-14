import React from 'react';
import { Eye } from 'lucide-react';
import ExperimentsView from './ExperimentsView.jsx';
import PaperMappingView from './PaperMappingView.jsx';

export default function ResearchAdminView({
  wsFeed,
  inspectedPacket,
  experiments,
  auditLogs,
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-white">Research &amp; Admin</h2>
          <p className="text-xs text-slate-400">
            Live WebSocket Event Feed, Packet Inspector, Evaluation, Paper Mapping, and Audit Log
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
    </div>
  );
}
