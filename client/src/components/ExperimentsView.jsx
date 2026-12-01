import React from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';

function groupBy(rows, keyField, seriesField, valueField) {
  const map = new Map();
  for (const r of rows) {
    const k = r[keyField];
    if (!map.has(k)) map.set(k, { [keyField]: k });
    map.get(k)[r[seriesField]] = Number(r[valueField]);
  }
  return Array.from(map.values()).sort((a, b) => a[keyField] - b[keyField]);
}

export default function ExperimentsView({ experiments }) {
  if (!experiments || !experiments.available) {
    return (
      <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-6 text-sm text-amber-100 space-y-2">
        <div className="font-semibold text-white">No CSV experiment results available</div>
        <p className="text-xs text-amber-200">
          Evaluation charts read exclusively from CSV files in <code>results/</code> via{' '}
          <code>GET /api/experiments</code>. Run{' '}
          <code className="px-1.5 py-0.5 rounded bg-slate-950 text-emerald-400 font-bold">
            Run npm run experiments
          </code>{' '}
          (command: <code className="text-emerald-300">npm run experiments</code>) to generate the
          CSVs.
        </p>
      </div>
    );
  }

  const mobRows = experiments.files['sweep_mobility_nodes.csv'] || [];
  const intRows = experiments.files['sweep_intervals.csv'] || [];
  const speedAltRows = experiments.files['sweep_uav_speed_alt.csv'] || [];
  const addRows = experiments.files['sweep_additions_comparison.csv'] || [];

  const derByNodes = groupBy(mobRows, 'numNodes', 'uavModel', 'derMean');
  const speedAltData = groupBy(speedAltRows, 'uavSpeedMs', 'uavAltitudeM', 'derMean');

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-amber-200">
        <strong>Trend Reproduction Note:</strong> These curves come directly from{' '}
        <code>sim/core.js</code> in BATCH mode (10 seeded repetitions per point, 1 simulated day,
        200m × 1000m, SF7–12 ADR, CR 4/8). Trends match Alghamdi et al. (2025), while absolute
        values differ from OMNeT++/FloRa due to our documented JS discrete-event PHY/mobility
        model.
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Chart 1: Mobility vs Node Count */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">
            1. DER vs Node Count by UAV Mobility Model (1800s, 10 reps)
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={derByNodes}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="numNodes" stroke="#94a3b8" fontSize={11} />
                <YAxis domain={[0, 1]} stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} />
                <Legend />
                <Line type="monotone" dataKey="linear" name="Linear" stroke="#10b981" strokeWidth={2.5} />
                <Line type="monotone" dataKey="gauss_markov" name="Gauss-Markov" stroke="#38bdf8" strokeWidth={2} />
                <Line type="monotone" dataKey="random_waypoint" name="Random Waypoint" stroke="#f59e0b" strokeWidth={2} />
                <Line type="monotone" dataKey="static" name="Static" stroke="#f43f5e" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Interval Sweep */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">
            2. Reporting Interval Sweep (DER vs Energy/Node, 300 nodes)
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={intRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="intervalSec" stroke="#94a3b8" fontSize={11} />
                <YAxis yAxisId="left" domain={[0, 1]} stroke="#10b981" fontSize={11} />
                <YAxis yAxisId="right" orientation="right" stroke="#f59e0b" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} />
                <Legend />
                <Bar yAxisId="left" dataKey="derMean" name="DER" fill="#10b981" />
                <Bar yAxisId="right" dataKey="energyPerNodeJ" name="Energy/Node (J)" fill="#f59e0b" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 3: UAV Speed x Altitude */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">
            3. UAV Speed (5–30 m/s) × Altitude (20–80 m) Sweep
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={speedAltData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="uavSpeedMs" stroke="#94a3b8" fontSize={11} />
                <YAxis domain={['auto', 'auto']} stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} />
                <Legend />
                <Line type="monotone" dataKey="20" name="Alt 20m" stroke="#a78bfa" strokeWidth={2} />
                <Line type="monotone" dataKey="40" name="Alt 40m" stroke="#38bdf8" strokeWidth={2} />
                <Line type="monotone" dataKey="60" name="Alt 60m" stroke="#10b981" strokeWidth={2.5} />
                <Line type="monotone" dataKey="80" name="Alt 80m" stroke="#f59e0b" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 4: Our Additions vs Baseline */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">
            4. Sentinel Link Additions vs Paper-Faithful Baseline
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={addRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="scenario" stroke="#94a3b8" fontSize={10} />
                <YAxis domain={[0, 1]} stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} />
                <Legend />
                <Bar dataKey="derMean" name="Telemetry DER" fill="#38bdf8" />
                <Bar dataKey="sosDeliveryRate" name="SOS Delivery Rate" fill="#10b981" />
                <Bar dataKey="sosAckRate" name="SOS ACK Rate" fill="#a78bfa" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Additions summary table */}
      {addRows.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-x-auto">
          <table className="w-full text-xs font-mono text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Scenario</th>
                <th className="p-3">DER</th>
                <th className="p-3">SOS Delivery</th>
                <th className="p-3">SOS ACK Rate</th>
                <th className="p-3">Avg SOS Latency (s)</th>
                <th className="p-3">Energy/Node (J)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {addRows.map((r) => (
                <tr key={r.scenario} className="hover:bg-slate-800/40">
                  <td className="p-3 text-white font-semibold">{r.scenario}</td>
                  <td className="p-3 text-emerald-300">{(r.derMean * 100).toFixed(1)}%</td>
                  <td className="p-3 text-sky-300">{(r.sosDeliveryRate * 100).toFixed(1)}%</td>
                  <td className="p-3 text-violet-300">{(r.sosAckRate * 100).toFixed(1)}%</td>
                  <td className="p-3 text-amber-300">{Number(r.avgSosLatencySec).toFixed(2)}s</td>
                  <td className="p-3 text-slate-300">{Number(r.energyPerNodeJ).toFixed(2)} J</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
