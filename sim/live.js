/**
 * LIVE mode runner for sim/core.js.
 * Streams real-time AES-256-GCM encrypted uplinks from each hearing gateway
 * to the Network Server (/api/ingest) at configurable time-scale (e.g. 60x).
 */

import dotenv from 'dotenv';
import { createSimulation, DEFAULT_CONFIG } from './core.js';
import { encryptPayload, getMasterKeyBuffer } from '../server/crypto.js';
import { deriveDefaultDevEui } from '../server/registry.js';

dotenv.config();

const SERVER_URL = (
  process.env.SERVER_URL ||
  process.env.SIM_SERVER_URL ||
  `http://127.0.0.1:${process.env.PORT || 3001}`
).replace(/\/+$/, '');
const SIM_KEY = process.env.SIM_INGEST_KEY || 'sentinel-sim-ingest-shared-key';
const keyBuf = getMasterKeyBuffer();

const liveCfg = DEFAULT_CONFIG.live;
let timeScale = liveCfg.timeScale;
let sim = null;

function initLiveSim() {
  sim = createSimulation({
    seed: DEFAULT_CONFIG.simulation.baseSeed + 7,
    numNodes: liveCfg.numNodes,
    durationSec: DEFAULT_CONFIG.simulation.durationSec,
    uavModel: liveCfg.uavModel,
    adaptiveInterval: liveCfg.adaptiveInterval,
    normalIntervalSec: liveCfg.normalIntervalSec,
    emergencyIntervalSec: liveCfg.emergencyIntervalSec,
    sosAckRetransmit: liveCfg.sosAckRetransmit,
    storeAndForward: liveCfg.storeAndForward ?? true,
    redundantGateway: liveCfg.redundantGateway,
    abnormalVitalProbPerHour: liveCfg.abnormalVitalProbPerHour,
    autoSosProbPerHour: liveCfg.autoSosProbPerHour,
    onPacketResolved: handleResolvedPacket,
  });
}

function handleResolvedPacket({ packet, acked, survivingReceptions, simTimeSec }) {
  if (survivingReceptions.length === 0) return;

  const plaintextPayload = {
    nodeId: packet.nodeId,
    callsign: packet.callsign,
    unit: packet.unit,
    mission: packet.mission,
    x: Number(packet.nodePos.x.toFixed(1)),
    y: Number(packet.nodePos.y.toFixed(1)),
    vitals: packet.vitals,
    isSos: packet.isSos,
    incidentId: packet.incidentId,
  };
  const encrypted = encryptPayload(plaintextPayload, keyBuf);

  // Each surviving gateway independently forwards the encrypted frame to the Network Server
  // so real server-side deduplication records every gateway reception.
  for (const rec of survivingReceptions) {
    fetch(`${SERVER_URL}/api/uplink`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-sim-key': SIM_KEY,
      },
      body: JSON.stringify({
        packetId: packet.packetId,
        nodeId: packet.nodeId,
        devEui: deriveDefaultDevEui(packet.nodeId),
        callsign: packet.callsign,
        unit: packet.unit,
        seq: packet.seq,
        sf: packet.sf,
        channel: packet.channel,
        toaMs: Number((packet.toaSec * 1000).toFixed(2)),
        intervalSec: packet.intervalSec,
        isSos: packet.isSos,
        isAbnormal: packet.abnormal,
        incidentId: packet.incidentId,
        acked,
        attempts: packet.sosAttempt || 1,
        buffered: Boolean(packet.forwardedFromBuffer),
        originSimTimeSec: packet.originSimTimeSec ?? null,
        forwardDelaySec: packet.forwardDelaySec ?? 0,
        simTimeSec: Number(simTimeSec.toFixed(2)),
        gatewayId: rec.gatewayId,
        gatewayType: rec.gatewayType,
        rssiDbm: Number(rec.rssiDbm.toFixed(2)),
        snrDb: Number(rec.snrDb.toFixed(2)),
        distM: Number(rec.distM.toFixed(1)),
        ...encrypted,
      }),
    }).catch(() => {});
  }
}

function applyCommand(cmd) {
  switch (cmd.type) {
    case 'trigger_sos': {
      const idx = cmd.nodeId
        ? sim.nodes.findIndex((n) => n.id === cmd.nodeId)
        : Math.floor(Math.random() * sim.nodes.length);
      if (idx >= 0) sim.triggerSosOnNode(idx);
      break;
    }
    case 'trigger_abnormal': {
      const idx = cmd.nodeId
        ? sim.nodes.findIndex((n) => n.id === cmd.nodeId)
        : Math.floor(Math.random() * sim.nodes.length);
      if (idx >= 0) sim.triggerAbnormalVitalsOnNode(idx);
      break;
    }
    case 'resolve_sos': {
      if (cmd.nodeId) sim.resolveSosOnNode(cmd.nodeId);
      break;
    }
    case 'set_node_silent': {
      if (cmd.nodeId) sim.setNodeRadioSilent(cmd.nodeId, Boolean(cmd.silent));
      break;
    }
    case 'set_options':
      sim.setRuntimeOptions(cmd);
      if (typeof cmd.timeScale === 'number' && cmd.timeScale >= 1 && cmd.timeScale <= 600) {
        timeScale = cmd.timeScale;
      }
      break;
    case 'reset':
      initLiveSim();
      break;
    default:
      break;
  }
}

async function waitForServer() {
  for (let i = 0; i < 30; i += 1) {
    try {
      const res = await fetch(`${SERVER_URL}/api/health`);
      if (res.ok) return true;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function runLive() {
  initLiveSim();
  const ready = await waitForServer();
  if (!ready) {
    console.error('[SIM] Server did not become ready in time.');
    process.exit(1);
  }
  console.log(
    `[SIM] Live simulation connected to ${SERVER_URL} (${liveCfg.numNodes} nodes, ${timeScale}x real-time)`
  );

  const tickMs = liveCfg.tickMs;
  setInterval(async () => {
    const dtSimSec = (tickMs / 1000) * timeScale;
    sim.step(dtSimSec);
    const snapshot = sim.getSnapshot();
    snapshot.timeScale = timeScale;

    if (snapshot.simTimeSec >= DEFAULT_CONFIG.simulation.durationSec) {
      initLiveSim();
      return;
    }

    try {
      const res = await fetch(`${SERVER_URL}/api/sim/snapshot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-sim-key': SIM_KEY,
        },
        body: JSON.stringify(snapshot),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.commands)) {
          data.commands.forEach(applyCommand);
        }
      }
    } catch {
      // Transient network error while server restarts
    }
  }, tickMs);
}

runLive();
