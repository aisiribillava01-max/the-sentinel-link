import React from 'react';
import { ShieldCheck, Lock, CheckCircle2, HeartHandshake } from 'lucide-react';

/**
 * Strictly sanitized family portal.
 * Only renders officer-approved status messages — never GPS, unit, mission, or vitals.
 */
export default function FamilyPortal({ messages, networkStatus }) {
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-4 flex items-start gap-3">
        <Lock className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
        <div className="text-xs text-sky-100 space-y-1">
          <div className="font-semibold text-sm">
            Privacy-Preserving Family Status Relay (RBAC Role: FAMILY)
          </div>
          <p className="text-sky-200/80">
            By operational security policy, GPS coordinates, tactical unit, mission details, and raw
            medical vitals are stripped server-side. Updates appear here only after explicit Duty
            Officer review and approval.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs font-mono bg-slate-900/70 border border-slate-800 rounded-lg px-4 py-2.5">
        <span className="text-slate-400">RELAY GATEWAY LINK</span>
        <span
          className={`inline-flex items-center gap-1.5 font-semibold ${
            networkStatus === 'ONLINE' ? 'text-emerald-400' : 'text-amber-400'
          }`}
        >
          <ShieldCheck className="w-4 h-4" /> {networkStatus || 'AWAITING HEARTBEAT'}
        </span>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
          <HeartHandshake className="w-4 h-4 text-emerald-400" />
          Officer-Approved Status Updates ({messages.length})
        </h2>

        {messages.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
            No officer-approved family status relays have been released yet.
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-white">{msg.soldier_label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold ${
                    msg.status_code === 'SAFE'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : msg.status_code === 'MONITORED'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-sky-500/20 text-sky-300'
                  }`}
                >
                  {msg.status_code}
                </span>
              </div>
              <p className="text-sm text-slate-200">{msg.message_text}</p>
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                Released by Duty Officer at {msg.approved_at || msg.created_at}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
