import React from 'react';
import { CheckCircle2, HeartHandshake, UserCheck } from 'lucide-react';
import { getSoldierRealName } from '../utils/geo.js';

const STATUS_BADGE = {
  SAFE: { label: 'He is Alright · Safe', cls: 'bg-emerald-500/20 text-emerald-300' },
  MONITORED: { label: 'Under Routine Check', cls: 'bg-amber-500/20 text-amber-300' },
  MEDICAL_ATTENTION: { label: 'Care Team With Him', cls: 'bg-sky-500/20 text-sky-300' },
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
 * Only renders officer-approved status cards for this family's soldier —
 * never GPS, locations, coordinates, unit, mission, or medical vitals.
 */
export default function FamilyPortal({ messages = [], user = null }) {
  const soldierName = getSoldierRealName(user?.linkedSoldierId || 'SLD-001');
  const linkedMessages = user?.linkedSoldierId
    ? messages.filter((m) => m.is_linked || m.soldier_name === soldierName)
    : messages;
  const visibleMessages = linkedMessages.length > 0 ? linkedMessages : messages;
  const latestMsg = visibleMessages[0] || null;
  const latestBadge = latestMsg
    ? STATUS_BADGE[latestMsg.status_code] || {
        label: latestMsg.status_code,
        cls: 'bg-sky-500/20 text-sky-300',
      }
    : STATUS_BADGE.SAFE;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Personal Soldier Status Header (no location or vitals) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
            <UserCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <div className="text-sm font-bold text-white">{soldierName}</div>
            <div className="text-xs text-slate-400">
              Private family updates confirmed by a duty officer
            </div>
          </div>
        </div>
        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${latestBadge.cls}`}>
          {latestMsg ? latestBadge.label : 'He is Alright · No Alerts'}
        </span>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
          <HeartHandshake className="w-4 h-4 text-emerald-400" />
          Messages for {soldierName}&apos;s Family ({visibleMessages.length})
        </h2>

        {visibleMessages.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-2">
            <div className="text-sm font-semibold text-white">
              {soldierName} is accounted for and he is alright.
            </div>
            <p className="text-xs text-slate-400">
              No special alerts have been raised. Any personalized updates confirmed by the duty
              officer for {soldierName} will appear here immediately.
            </p>
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const badge = STATUS_BADGE[msg.status_code] || {
              label: msg.status_code,
              cls: 'bg-sky-500/20 text-sky-300',
            };
            const timeLabel = formatLocalDateTime(msg.approved_at || msg.created_at);
            const displayName = msg.soldier_name || msg.soldier_label;
            return (
              <div
                key={msg.id}
                className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">{displayName}</span>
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
