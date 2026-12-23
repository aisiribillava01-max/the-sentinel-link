import React, { useMemo, useState } from 'react';
import { CheckCircle2, HeartHandshake, Search, UserCheck, Users } from 'lucide-react';
import { SOLDIER_REAL_NAMES, getSoldierRealName } from '../utils/geo.js';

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

function personalizeDisplayMessage(msg, fallbackName = null) {
  const displayName =
    msg.soldier_name ||
    fallbackName ||
    (msg.soldier_label ? getSoldierRealName(msg.soldier_label) : 'Soldier');
  const rawText = String(msg.message_text || '').trim();
  const cleanText = rawText.replace(/Personnel\s*#\d+/gi, displayName);
  return { displayName, cleanText };
}

/**
 * Strictly sanitized family portal.
 * Named family logins (family_rohan, etc.) see only their own soldier.
 * The general family portal login shows the 30-soldier board so any family can
 * select their soldier by name and read only his personalized reassurance updates —
 * never GPS, locations, coordinates, unit, mission, or medical vitals.
 */
export default function FamilyPortal({ messages = [], user = null }) {
  const isNamedFamilyAccount = Boolean(
    user?.username && user.username !== 'family' && user?.linkedSoldierId
  );
  const [selectedSoldierName, setSelectedSoldierName] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const linkedSoldierName = isNamedFamilyAccount
    ? getSoldierRealName(user.linkedSoldierId)
    : selectedSoldierName;

  const latestBySoldierName = useMemo(() => {
    const map = new Map();
    for (const msg of messages) {
      const { displayName } = personalizeDisplayMessage(msg);
      if (displayName && !map.has(displayName)) {
        map.set(displayName, msg);
      }
    }
    return map;
  }, [messages]);

  const filteredDirectory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return SOLDIER_REAL_NAMES;
    return SOLDIER_REAL_NAMES.filter((name) => name.toLowerCase().includes(q));
  }, [searchTerm]);

  const visibleMessages = useMemo(() => {
    if (!linkedSoldierName) return [];
    return messages.filter((m) => {
      const { displayName } = personalizeDisplayMessage(m);
      return m.is_linked || displayName === linkedSoldierName;
    });
  }, [linkedSoldierName, messages]);

  const headerTitle = linkedSoldierName || `All ${SOLDIER_REAL_NAMES.length} Soldiers`;
  const latestMsg = visibleMessages[0] || null;
  const latestBadge = latestMsg
    ? STATUS_BADGE[latestMsg.status_code] || {
        label: latestMsg.status_code,
        cls: 'bg-sky-500/20 text-sky-300',
      }
    : STATUS_BADGE.SAFE;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Personal or Directory Status Header (no location or vitals) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
            {linkedSoldierName ? (
              <UserCheck className="w-4 h-4 text-emerald-400" />
            ) : (
              <Users className="w-4 h-4 text-emerald-400" />
            )}
          </div>
          <div>
            <div className="text-sm font-bold text-white">{headerTitle}</div>
            <div className="text-xs text-slate-400">
              {linkedSoldierName
                ? 'Private family updates confirmed by a duty officer'
                : 'Select a soldier below to view personalized updates for his family'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isNamedFamilyAccount && selectedSoldierName && (
            <button
              type="button"
              onClick={() => setSelectedSoldierName('')}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
            >
              All Soldiers
            </button>
          )}
          <span className={`px-3 py-1 rounded-full text-xs font-semibold ${latestBadge.cls}`}>
            {linkedSoldierName
              ? latestMsg
                ? latestBadge.label
                : 'He is Alright · No Alerts'
              : 'All Soldiers Accounted For · Safe'}
          </span>
        </div>
      </div>

      {/* All 30 Soldiers Directory for general family login */}
      {!isNamedFamilyAccount && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-200">
                Soldiers Family Board ({SOLDIER_REAL_NAMES.length} Soldiers)
              </h2>
              <p className="text-[11px] text-slate-400">
                Click any soldier&apos;s name to read updates written specifically for his family.
              </p>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Find soldier by name..."
                className="pl-8 pr-3 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            {filteredDirectory.map((name) => {
              const latest = latestBySoldierName.get(name);
              const badge = latest
                ? STATUS_BADGE[latest.status_code] || {
                    label: latest.status_code,
                    cls: 'bg-sky-500/20 text-sky-300',
                  }
                : { label: 'He is Alright', cls: 'bg-emerald-500/15 text-emerald-300' };
              const active = selectedSoldierName === name;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => setSelectedSoldierName(active ? '' : name)}
                  className={`text-left p-2.5 rounded-lg border transition ${
                    active
                      ? 'border-emerald-400 bg-emerald-950/30 ring-1 ring-emerald-400/50'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-white truncate">{name}</div>
                  <div className="mt-1">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected or Linked Soldier's Personalized Messages ONLY */}
      {linkedSoldierName && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-emerald-400" />
            Messages for {linkedSoldierName}&apos;s Family ({visibleMessages.length})
          </h2>

          {visibleMessages.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-2">
              <div className="text-sm font-semibold text-white">
                {linkedSoldierName} is accounted for and he is alright.
              </div>
              <p className="text-xs text-slate-400">
                No special alerts have been raised. Any personalized updates confirmed by the duty
                officer for {linkedSoldierName} will appear here immediately.
              </p>
            </div>
          ) : (
            visibleMessages.map((msg) => {
              const badge = STATUS_BADGE[msg.status_code] || {
                label: msg.status_code,
                cls: 'bg-sky-500/20 text-sky-300',
              };
              const timeLabel = formatLocalDateTime(msg.approved_at || msg.created_at);
              const { displayName, cleanText } = personalizeDisplayMessage(msg, linkedSoldierName);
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
                  <p className="text-sm text-slate-200">{cleanText}</p>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    Confirmed by Duty Officer{timeLabel ? ` · ${timeLabel}` : ''}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
