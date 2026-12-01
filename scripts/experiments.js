/**
 * Batch experiment runner using sim/core.js.
 * Reproduces Alghamdi et al. (2025) trend sweeps (10 seeded repetitions, 1 simulated day)
 * and evaluates Sentinel Link additions against the paper-faithful baseline.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBatchSimulation, DEFAULT_CONFIG } from '../sim/core.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const resultsDir = join(__dirname, '..', 'results');
mkdirSync(resultsDir, { recursive: true });

function mean(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function std(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / arr.length);
}

function runReps(baseOpts, reps = DEFAULT_CONFIG.simulation.repetitions) {
  const runs = [];
  for (let r = 0; r < reps; r += 1) {
    runs.push(
      runBatchSimulation({
        ...baseOpts,
        seed: DEFAULT_CONFIG.simulation.baseSeed + r * 101,
      })
    );
  }
  const rssiVals = runs.map((x) => x.avgRssiDbm).filter((v) => v !== null);
  return {
    reps,
    derMean: Number(mean(runs.map((x) => x.der)).toFixed(4)),
    derStd: Number(std(runs.map((x) => x.der)).toFixed(4)),
    avgRssiDbm: rssiVals.length ? Number(mean(rssiVals).toFixed(2)) : 0,
    energyPerNodeJ: Number(mean(runs.map((x) => x.energyPerNodeJ)).toFixed(3)),
    collisionCount: Number(mean(runs.map((x) => x.collisionCount)).toFixed(1)),
    collisionProb: Number(mean(runs.map((x) => x.collisionProb)).toFixed(5)),
    sosDeliveryRate: Number(mean(runs.map((x) => x.sosDeliveryRate)).toFixed(4)),
    sosAckRate: Number(mean(runs.map((x) => x.sosAckRate)).toFixed(4)),
    avgSosLatencySec: Number(mean(runs.map((x) => x.avgSosLatencySec)).toFixed(3)),
    uniqueMultiGw: Number(mean(runs.map((x) => x.uniqueDeliveredWithMultiGw)).toFixed(1)),
  };
}

function toCsv(rows) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => row[h]).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function writeCsv(filename, rows) {
  const path = join(resultsDir, filename);
  writeFileSync(path, toCsv(rows), 'utf8');
  console.log(`[EXP] Wrote ${path} (${rows.length} rows)`);
}

console.log('[EXP] Running batch sweeps (10 repetitions x 86400s per configuration)...');
const startMs = Date.now();

// 1. Mobility Model vs Node Count
const mobRows = [];
for (const uavModel of DEFAULT_CONFIG.simulation.mobilityModels) {
  for (const numNodes of DEFAULT_CONFIG.simulation.nodeCounts) {
    const agg = runReps({
      numNodes,
      uavModel,
      intervalSec: DEFAULT_CONFIG.simulation.defaultIntervalSec,
    });
    mobRows.push({ uavModel, numNodes, ...agg });
  }
}
writeCsv('sweep_mobility_nodes.csv', mobRows);

// 2. Reporting Interval Sweep (300, 600, 900, 1800 s)
const intRows = [];
for (const intervalSec of DEFAULT_CONFIG.simulation.intervalsSec) {
  const agg = runReps({
    numNodes: 300,
    uavModel: 'linear',
    intervalSec,
  });
  intRows.push({ intervalSec, numNodes: 300, uavModel: 'linear', ...agg });
}
writeCsv('sweep_intervals.csv', intRows);

// 3. UAV Speed (5-30 m/s) x Altitude (20, 40, 60, 80 m)
const speedAltRows = [];
for (const uavAltitudeM of DEFAULT_CONFIG.simulation.uavAltitudesM) {
  for (const uavSpeedMs of DEFAULT_CONFIG.simulation.uavSpeedsMs) {
    const agg = runReps({
      numNodes: 300,
      uavModel: 'linear',
      uavAltitudeM,
      uavSpeedMs,
      intervalSec: DEFAULT_CONFIG.simulation.defaultIntervalSec,
    });
    speedAltRows.push({ uavAltitudeM, uavSpeedMs, ...agg });
  }
}
writeCsv('sweep_uav_speed_alt.csv', speedAltRows);

// 4. Sentinel Link Additions vs Paper-Faithful Baseline
const additionScenarios = [
  {
    scenario: '1_fixed_1800s_uav_only',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      intervalSec: 1800,
      adaptiveInterval: false,
      sosAckRetransmit: false,
      redundantGateway: false,
      injectSosCount: 25,
    },
  },
  {
    scenario: '2_fixed_600s_uav_only',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      intervalSec: 600,
      adaptiveInterval: false,
      sosAckRetransmit: false,
      redundantGateway: false,
      injectSosCount: 25,
    },
  },
  {
    scenario: '3_fixed_60s_uav_only',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      intervalSec: 60,
      adaptiveInterval: false,
      sosAckRetransmit: false,
      redundantGateway: false,
      injectSosCount: 25,
    },
  },
  {
    scenario: '4_adaptive_600s_10s',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      adaptiveInterval: true,
      sosAckRetransmit: false,
      redundantGateway: false,
      injectSosCount: 25,
    },
  },
  {
    scenario: '5_acked_sos_max5',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      adaptiveInterval: true,
      sosAckRetransmit: true,
      redundantGateway: false,
      injectSosCount: 25,
    },
  },
  {
    scenario: '6_two_gateways_redundant',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      adaptiveInterval: true,
      sosAckRetransmit: true,
      redundantGateway: true,
      injectSosCount: 25,
    },
  },
  {
    scenario: '7_one_gw_failed_no_redundancy',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      adaptiveInterval: true,
      sosAckRetransmit: true,
      redundantGateway: false,
      uavFailed: true,
      injectSosCount: 25,
    },
  },
  {
    scenario: '8_uav_failed_tower_failover',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      adaptiveInterval: true,
      sosAckRetransmit: true,
      redundantGateway: true,
      uavFailed: true,
      injectSosCount: 25,
    },
  },
  {
    scenario: '9_tower_failed_uav_failover',
    opts: {
      numNodes: 300,
      uavModel: 'linear',
      adaptiveInterval: true,
      sosAckRetransmit: true,
      redundantGateway: true,
      towerFailed: true,
      injectSosCount: 25,
    },
  },
];

const addRows = additionScenarios.map((s) => ({
  scenario: s.scenario,
  ...runReps(s.opts),
}));
writeCsv('sweep_additions_comparison.csv', addRows);

const summary = {
  generatedAt: new Date().toISOString(),
  elapsedMs: Date.now() - startMs,
  mobilityNodes: mobRows,
  intervals: intRows,
  additions: addRows,
};
writeFileSync(join(resultsDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(`[EXP] Completed all sweeps in ${((Date.now() - startMs) / 1000).toFixed(2)}s`);
console.log('\n--- TREND SUMMARY ---');
for (const m of DEFAULT_CONFIG.simulation.mobilityModels) {
  const mRows = mobRows.filter((r) => r.uavModel === m);
  console.log(
    `Mobility ${m}: DER ${mRows[0].derMean} (100 nodes) -> ${mRows[mRows.length - 1].derMean} (500 nodes)`
  );
}
for (const r of intRows) {
  console.log(
    `Interval ${r.intervalSec}s: DER=${r.derMean}, Collisions=${r.collisionCount}, Energy/Node=${r.energyPerNodeJ}J`
  );
}
for (const r of addRows) {
  console.log(
    `Addition ${r.scenario}: DER=${r.derMean}, SOS_Deliv=${r.sosDeliveryRate}, SOS_ACK=${r.sosAckRate}, SOS_Lat=${r.avgSosLatencySec}s, Energy=${r.energyPerNodeJ}J`
  );
}
