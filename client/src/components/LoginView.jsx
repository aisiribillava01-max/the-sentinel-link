import React, { useState, useEffect } from 'react';
import { Shield, Radio, Lock, AlertTriangle } from 'lucide-react';
import { apiFetch, checkBackendHealth } from '../api.js';

const ROLES_INFO = [
  {
    role: 'COMMAND',
    desc: 'Full tactical map, decrypted vitals, gateway controls, evaluation charts & audit log',
    color: 'border-emerald-500/30 bg-emerald-950/20',
  },
  {
    role: 'OFFICER',
    desc: 'Tactical telemetry + approve/reject SOS escalations & release sanitized family relays',
    color: 'border-amber-500/30 bg-amber-950/20',
  },
  {
    role: 'FAMILY',
    desc: 'Sanitized status portal only — zero GPS, unit, mission, or medical vitals',
    color: 'border-sky-500/30 bg-sky-950/20',
  },
];

export default function LoginView({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [backendUp, setBackendUp] = useState(true);

  useEffect(() => {
    let active = true;
    const probe = async () => {
      const ok = await checkBackendHealth();
      if (active) setBackendUp(ok);
    };
    probe();
    const timer = setInterval(probe, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/login', {
        method: 'POST',
        body: { username, password },
      });
      setBackendUp(true);
      onLogin(data);
    } catch (err) {
      if (err.isBackendDown) setBackendUp(false);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-between bg-slate-950 px-4 py-8">
      <div className="max-w-3xl w-full mx-auto my-auto space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono uppercase tracking-wider">
            <Radio className="w-3.5 h-3.5" /> LoRaWAN UAV Telemetry &amp; SOS System
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            The Sentinel Link
          </h1>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            AES-256-GCM encrypted telemetry, redundant UAV + tower deduplication, acknowledged SOS
            retransmission, and strict JWT RBAC.
          </p>
        </div>

        {!backendUp && (
          <div className="rounded-xl border border-rose-500/60 bg-rose-950/70 p-4 flex items-center gap-3 text-rose-100 text-sm">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
            <div>
              <strong>Backend disconnected</strong> — Unable to reach the Express server at{' '}
              <code>/api/health</code>. Start the stack with <code>npm run dev</code>.
            </div>
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6 bg-slate-900/80 border border-slate-800 rounded-xl p-6 shadow-2xl">
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-center gap-2 text-slate-200 font-semibold">
              <Lock className="w-4 h-4 text-emerald-400" />
              <span>Command Authentication</span>
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-400 mb-1">USERNAME</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="command / officer / family"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-emerald-500"
                autoComplete="username"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-mono text-slate-400 mb-1">PASSWORD</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="See server terminal startup output"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-emerald-500"
                autoComplete="current-password"
                required
              />
            </div>

            {error && (
              <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !backendUp}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition"
            >
              {loading ? 'Authenticating...' : 'Sign In'}
            </button>
          </form>

          <div className="space-y-3">
            <div className="text-slate-200 font-semibold text-sm">RBAC Roles</div>
            {ROLES_INFO.map((item) => (
              <div key={item.role} className={`p-3 rounded-lg border ${item.color}`}>
                <div className="font-mono text-xs font-bold text-white">{item.role}</div>
                <p className="text-xs text-slate-300 mt-1">{item.desc}</p>
              </div>
            ))}
            <p className="text-[11px] font-mono text-slate-400">
              Seeded login credentials are printed in the server terminal when running{' '}
              <code className="text-emerald-400">npm run dev</code>.
            </p>
          </div>
        </div>
      </div>

      <footer className="text-center text-xs text-slate-500 max-w-3xl mx-auto pt-4 border-t border-slate-900">
        <Shield className="w-3.5 h-3.5 inline mr-1 text-amber-400" />
        Radio layer simulated; backend real. (Simulated LoRaWAN PHY/mobility; real Express API,
        SQLite DB, AES-256-GCM crypto, deduplication, ACK logic, and JWT RBAC.)
      </footer>
    </div>
  );
}
