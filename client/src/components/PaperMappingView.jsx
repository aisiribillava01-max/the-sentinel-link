import React from 'react';
import { BookOpen, Cpu, Server } from 'lucide-react';

const MAPPINGS = [
  {
    element: 'Simulation Area (200 m × 1000 m) & Central UAV Deployment (60 m alt, 5–15 m/s)',
    source: 'Alghamdi et al. (2025) Sec. 3',
    file: 'sim/config.json, sim/core.js',
    status: 'SIMULATED',
  },
  {
    element: 'UAV Mobility Models: Static, Random Waypoint, Linear, Gauss-Markov (alpha 0..1)',
    source: 'Alghamdi et al. (2025) Sec. 3.2',
    file: 'sim/mobility.js (createUavMover)',
    status: 'SIMULATED',
  },
  {
    element: 'Soldier Mobility: Random Waypoint (0.97–1.81 m/s)',
    source: 'Alghamdi et al. (2025) Sec. 3.1',
    file: 'sim/mobility.js (createRwpMover)',
    status: 'SIMULATED',
  },
  {
    element: 'LoRa PHY: 868 MHz, BW 125 kHz, CR 4/8, 20 B payload, +14 dBm, Semtech ToA, SF7–12 sensitivities',
    source: 'Alghamdi et al. (2025) / Semtech AN1200.13',
    file: 'sim/lora.js (computeTimeOnAirSec, getSensitivityDbm)',
    status: 'SIMULATED',
  },
  {
    element: '3D Log-Distance Path Loss + Shadowing, Same-Channel/SF Collisions & ADR',
    source: 'Alghamdi et al. (2025) / FloRa',
    file: 'sim/lora.js (evaluateLink, selectAdrSf, resolveCollisions)',
    status: 'SIMULATED',
  },
  {
    element: 'Energy Model (E = Ptx·ttx + Prx·trx) & DER / RSSI / Collision Metrics',
    source: 'Alghamdi et al. (2025) Sec. 4',
    file: 'sim/lora.js, sim/core.js',
    status: 'SIMULATED',
  },
  {
    element: 'Paper Sweeps (100–500 nodes, 10 reps, 1 day, intervals, UAV speed × alt)',
    source: 'Alghamdi et al. (2025) Figs. 4–10',
    file: 'scripts/experiments.js -> results/*.csv',
    status: 'SIMULATED',
  },
  {
    element: 'Addition 1: Adaptive Reporting Interval (600 s normal → 10 s on abnormal/SOS until ACK)',
    source: 'Sentinel Link Extension',
    file: 'sim/core.js (triggerSosOnNode, triggerAbnormalVitalsOnNode)',
    status: 'SIMULATED PHY + REAL LOGIC',
  },
  {
    element: 'Addition 2: Acknowledged SOS Retransmission (random backoff, max 5 tries)',
    source: 'Sentinel Link Extension',
    file: 'sim/core.js (handleResolveTx), sim/lora.js (downlink ACK)',
    status: 'SIMULATED RF + REAL ACK FSM',
  },
  {
    element: 'Addition 3: Redundant Fixed Tower + Network Server Deduplication',
    source: 'Sentinel Link Extension',
    file: 'sim/core.js (GW-TOWER-01) + server/ingest.js (uplinks & gateway_receptions)',
    status: 'REAL SERVER DEDUP',
  },
  {
    element: 'Addition 4a: End-to-End AES-256-GCM Payload Encryption & Ciphertext Persistence',
    source: 'Sentinel Link Security',
    file: 'server/crypto.js, sim/live.js, server/db.js',
    status: 'REAL',
  },
  {
    element: 'Addition 4b: JWT RBAC (command/officer/family), Officer SOS/Family Gate & Audit Log',
    source: 'Sentinel Link Privacy & Security',
    file: 'server/auth.js, server/relay.js, server/routes.js, server/ws.js',
    status: 'REAL',
  },
];

export default function PaperMappingView() {
  return (
    <div className="space-y-5">
      <div className="grid md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 flex gap-3">
          <Cpu className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-100 space-y-1">
            <div className="font-semibold text-sm">What is SIMULATED</div>
            <p className="text-amber-200/80">
              RF propagation, 3D path loss, log-normal shadowing, Semtech Time-on-Air, collisions,
              downlink ACK channel link quality, energy accounting, and soldier/UAV trajectories are
              computed mathematically in <code>sim/</code> — not physical LoRa radios or OMNeT++/FloRa.
            </p>
          </div>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 flex gap-3">
          <Server className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-xs text-emerald-100 space-y-1">
            <div className="font-semibold text-sm">What is REAL Running Software</div>
            <p className="text-emerald-200/80">
              Express REST API, SQLite persistence (7 tables), multi-gateway packet deduplication,
              AES-256-GCM encryption/decryption, JWT + bcryptjs RBAC, officer approval gate,
              privacy sanitizer, audit logging, WebSocket streaming, and this React UI.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-white">
            Alghamdi, Alotaibi &amp; Tahir (2025) + Sentinel Link Implementation Mapping
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Paper / System Element</th>
                <th className="p-3">Origin</th>
                <th className="p-3">Implementing File(s)</th>
                <th className="p-3">Layer Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {MAPPINGS.map((row) => (
                <tr key={row.element} className="hover:bg-slate-800/40">
                  <td className="p-3 text-slate-200 font-sans">{row.element}</td>
                  <td className="p-3 text-slate-400">{row.source}</td>
                  <td className="p-3 text-cyan-300">{row.file}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        row.status === 'REAL' || row.status === 'REAL SERVER DEDUP'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : row.status === 'SIMULATED'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
