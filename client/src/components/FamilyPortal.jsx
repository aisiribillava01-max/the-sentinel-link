import React from 'react';
import { CheckCircle2, HeartHandshake } from 'lucide-react';

/**
 * Strictly sanitized family portal.
 * Only renders officer-approved status messages — never GPS, unit, mission, or vitals.
 */
export default function FamilyPortal({ messages }) {
  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <p className="text-sm text-slate-300">
        Updates approved by an officer appear below with private location and medical details
        removed.
      </p>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
          <HeartHandshake className="w-4 h-4 text-emerald-400" />
          Status Updates ({messages.length})
        </h2>

        {messages.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
            No approved status updates yet.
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
