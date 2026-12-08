import React from 'react';
import { Radio, Activity, ShieldAlert, FlaskConical, LogOut } from 'lucide-react';

export default function Header({
  user,
  wsStatus,
  backendConnected,
  view,
  onSelectView,
  pendingCount,
  onLogout,
}) {
  const isFamily = user?.role === 'family';

  return (
    <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur sticky top-0 z-20">
      <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Radio className="w-5 h-5 text-emerald-400" />
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">The Sentinel Link</h1>
            <div className="text-[11px] font-mono text-slate-400">
              {user.displayName} · ROLE:{' '}
              <span className="text-emerald-400 font-semibold uppercase">{user.role}</span> ·{' '}
              <span
                title="Real-time WebSocket link to the backend server"
                className={wsStatus === 'connected' ? 'text-emerald-400' : 'text-amber-400'}
              >
                Live link: {wsStatus === 'connected' ? 'Connected' : 'Disconnected'}
              </span>
            </div>
          </div>
        </div>

        {!isFamily && backendConnected && (
          <div className="flex items-center gap-2">
            <nav className="flex items-center gap-1.5" aria-label="Main navigation">
              <button
                type="button"
                onClick={() => onSelectView('situation')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  view === 'situation'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                Situation
              </button>
              <button
                type="button"
                onClick={() => onSelectView('response')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  view === 'response'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Response{pendingCount > 0 ? ` (${pendingCount})` : ''}
              </button>
            </nav>

            <button
              type="button"
              onClick={() => onSelectView('research')}
              title="Open evaluation charts, paper mapping, packet inspector, live WebSocket feed, and audit log"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition ${
                view === 'research'
                  ? 'border-cyan-400 bg-cyan-950/60 text-cyan-200'
                  : 'border-slate-700/80 text-slate-400 hover:text-slate-200 hover:border-slate-600'
              }`}
            >
              <FlaskConical className="w-3 h-3" />
              Research &amp; Admin
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
        >
          <LogOut className="w-3.5 h-3.5" /> Logout
        </button>
      </div>
    </header>
  );
}
