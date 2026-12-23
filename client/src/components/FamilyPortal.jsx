import React from 'react';
import { CheckCircle2, HeartHandshake } from 'lucide-react';
import TerrainMap from './TerrainMap.jsx';

const STATUS_BADGE = {
  SAFE: { label: 'All Clear', cls: 'bg-emerald-500/20 text-emerald-300' },
  MONITORED: { label: 'Under Routine Check', cls: 'bg-amber-500/20 text-amber-300' },
  MEDICAL_ATTENTION: { label: 'Care Team Assisting', cls: 'bg-sky-500/20 text-sky-300' },
};

function formatLocalDateTime(utcTimestamp) {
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

/**
 * Strictly sanitized family portal.
 * Renders a zoomable regional terrain map (never field patrol GPS) and
 * officer-approved status cards — never unit, mission, or medical vitals.
 */
export default function FamilyPortal({ messages }) {
  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <p className="text-sm text-slate-300">
        Updates approved by an officer appear below with private field locations and medical details
        removed.
      </p>

      <TerrainMap mode="family" heightClass="h-[290px]" />

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
          <HeartHandshake className="w-4 h-4 text-emerald-400" />
          Status Updates ({messages.length})
        </h2>

        {messages.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
            No approved status updates yet. New updates appear here as soon as a duty officer
            confirms them.
          </div>
        ) : (
          messages.map((msg) => {
            const badge = STATUS_BADGE[msg.status_code] || {
              label: msg.status_code,
              cls: 'bg-sky-500/20 text-sky-300',
            };
            const timeLabel = formatLocalDateTime(msg.approved_at || msg.created_at);
            return (
              <div
                key={msg.id}
                className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">{msg.soldier_label}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>
                <p className="text-sm text-slate-200">{msg.message_text}</p>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  Confirmed by Duty Officer{timeLabel ? ` · ${timeLabel}` : ''}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
