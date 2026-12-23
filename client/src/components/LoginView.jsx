import React, { useState, useEffect } from 'react';
import { Shield, Radio, Lock, AlertTriangle } from 'lucide-react';
import { apiFetch, checkBackendHealth } from '../api.js';
import { SOLDIER_REAL_NAMES } from '../utils/geo.js';

const FAMILY_ACCOUNTS = SOLDIER_REAL_NAMES.map((name) => ({
  name,
  username: `family_${name.split(' ')[0].toLowerCase()}`,
}));

const ROLES_INFO = [
  {
    username: 'command',
    role: 'Commander',
    desc: 'View the live patrol map, soldier roster, health alerts, and system settings.',
    color: 'border-emerald-500/30 bg-emerald-950/20 hover:border-emerald-400/60',
  },
  {
    username: 'officer',
    role: 'Medical Officer',
    desc: 'Handle SOS emergencies, check vital-sign warnings, and approve family updates.',
    color: 'border-amber-500/30 bg-amber-950/20 hover:border-amber-400/60',
  },
  {
    username: 'family',
    role: 'Family Member',
    desc: 'Read officer-approved status updates with private field details protected.',
    color: 'border-sky-500/30 bg-sky-950/20 hover:border-sky-400/60',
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
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
            <Radio className="w-3.5 h-3.5" /> Field Health &amp; Emergency Response
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            The Sentinel Link
          </h1>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            Live soldier location and health monitoring, SOS emergency dispatch, and private family
            status updates.
          </p>
        </div>

        {!backendUp && (
          <div className="rounded-xl border border-rose-500/60 bg-rose-950/70 p-4 flex items-center gap-3 text-rose-100 text-sm">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
            <div>
              <strong>Server unavailable</strong> — Unable to reach the service right now. Retrying
              connection automatically...
            </div>
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6 bg-slate-900/80 border border-slate-800 rounded-xl p-6 shadow-2xl">
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-center gap-2 text-slate-200 font-semibold">
              <Lock className="w-4 h-4 text-emerald-400" />
              <span>Sign In</span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Username</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="command, officer, or family"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-emerald-500"
                autoComplete="username"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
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
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-slate-200 font-semibold text-sm">Access Roles</div>
              <span className="text-[11px] text-slate-400">Click a role to select</span>
            </div>
            {ROLES_INFO.map((item) => (
              <button
                key={item.role}
                type="button"
                onClick={() => setUsername(item.username)}
                className={`w-full text-left p-3 rounded-lg border transition ${item.color} ${
                  username === item.username ? 'ring-1 ring-emerald-400/70' : ''
                }`}
              >
                <div className="text-xs font-bold text-white flex items-center justify-between">
                  <span>{item.role}</span>
                  <span className="text-[11px] font-mono text-slate-400">{item.username}</span>
                </div>
                <p className="text-xs text-slate-300 mt-1">{item.desc}</p>
              </button>
            ))}

            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <label className="block text-[11px] font-medium text-sky-300">
                Or pick a specific soldier&apos;s family login (all {FAMILY_ACCOUNTS.length} soldiers)
              </label>
              <select
                value={username.startsWith('family_') ? username : ''}
                onChange={(e) => {
                  if (e.target.value) setUsername(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 text-xs focus:outline-none focus:border-sky-500"
              >
                <option value="">Select soldier for private family login...</option>
                {FAMILY_ACCOUNTS.map((acc) => (
                  <option key={acc.username} value={acc.username}>
                    {acc.name} ({acc.username})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      <footer className="text-center text-xs text-slate-500 max-w-3xl mx-auto pt-4 border-t border-slate-900">
        <Shield className="w-3.5 h-3.5 inline mr-1 text-amber-400" />
        Radio network simulated; server, database and security are real.
      </footer>
    </div>
  );
}
