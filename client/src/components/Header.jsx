import React from 'react';
import {
  Radio,
  ShieldAlert,
  Activity,
  LogOut,
} from 'lucide-react';

const ROLE_LABELS = {
  command: 'Command',
  officer: 'Officer',
  family: 'Family',
};

export default function Header({
  user,
  isConnected,
  isFamily,
  tab,
  onSelectTab,
  pendingCount,
  onLogout,
}) {
  const isOfficer = user?.role === 'officer';
  const canOpenResearch = user?.role === 'command' || isOfficer;

  const tacticalItem = { id: 'tactical', label: 'Situation', icon: Activity };
  const responseItem = {
    id: 'gate',
    label: `Response (${pendingCount})`,
    icon: ShieldAlert,
  };
  const navItems = isOfficer ? [responseItem, tacticalItem] : [tacticalItem, responseItem];

  return (
    <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur sticky top-0 z-20">
      <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Radio className="w-5 h-5 text-emerald-400" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-white">The Sentinel Link</h1>
              <span
                title={
                  isConnected
                    ? 'Connected — receiving live updates'
                    : 'Disconnected from server'
                }
                aria-label={isConnected ? 'Connected' : 'Disconnected'}
                className={`inline-block w-2.5 h-2.5 rounded-full ${
                  isConnected
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                    : 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.7)]'
                }`}
              />
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <span>{user.displayName}</span>
              <span>·</span>
              <span className="text-emerald-400 font-medium">
                {ROLE_LABELS[user.role] || user.role}
              </span>
            </div>
          </div>
        </div>

        {!isFamily && (
          <div className="flex flex-wrap items-center gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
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

        <div className="flex items-center gap-3">
          {canOpenResearch && (
            <button
              type="button"
              onClick={() => onSelectTab('research')}
              className={`text-[11px] underline underline-offset-4 transition ${
                tab === 'research'
                  ? 'text-emerald-400 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Research &amp; Admin
            </button>
          )}
          <button
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
          >
            <LogOut className="w-3.5 h-3.5" /> Logout
          </button>
        </div>
      </div>
    </header>
  );
}
